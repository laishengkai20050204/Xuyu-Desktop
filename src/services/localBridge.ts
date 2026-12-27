import { invoke } from '@tauri-apps/api/core';
import { isTauriRuntime } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';

interface LocalEnvInfo {
  hostname: string;
  os: string;
  home_dir: string;
}

interface LocalToolExecResult {
  ok: boolean;
  output: string;
}

const BACKOFF_MS = 3000;
const POLL_WAIT_SEC = 25;

let running = false;
let runGen = 0;
let activeBridgeId: string | null = null;
let cachedEnv: LocalEnvInfo | null = null;

function sleep(ms: number, myGen: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      resolve();
    }, ms);
    const check = window.setInterval(() => {
      if (!running || myGen !== runGen) {
        window.clearTimeout(timer);
        window.clearInterval(check);
        resolve();
      }
    }, 250);
    window.setTimeout(() => window.clearInterval(check), ms + 50);
  });
}

async function getLocalEnvInfo(): Promise<LocalEnvInfo> {
  if (cachedEnv) return cachedEnv;
  const info = await invoke<LocalEnvInfo>('get_local_env');
  cachedEnv = info;
  useChatStore.getState().setLocalBridgeMeta({ localHomeDir: info.home_dir || '' });
  return info;
}

async function executeAndReport(
  bridgeId: string,
  call: { call_id: string; tool: string; args?: Record<string, unknown>; default_cwd?: string },
): Promise<void> {
  const store = useChatStore.getState();
  store.incActiveLocalTools(1);
  let ok = false;
  let output = '';
  try {
    const res = await invoke<LocalToolExecResult>('run_local_tool', {
      tool: call.tool,
      args: call.args || {},
      defaultCwd: call.default_cwd || '',
    });
    ok = Boolean(res?.ok);
    output = String(res?.output ?? '');
  } catch (err) {
    ok = false;
    output = `本地工具执行失败：${err instanceof Error ? err.message : String(err)}`;
  } finally {
    store.incActiveLocalTools(-1);
  }

  const ctx = useSettingsStore.getState().getAPICtx();
  if (!ctx.token) return;
  try {
    await xuyuAPI.localBridgeResult(ctx, {
      bridge_id: bridgeId,
      call_id: call.call_id,
      ok,
      output,
    });
  } catch {
    // Result submission failed (likely timeout or reconnect); ignore.
  }
}

async function bridgeLoop(myGen: number): Promise<void> {
  while (running && myGen === runGen) {
    const settings = useSettingsStore.getState();
    const ctx = settings.getAPICtx();
    const user = settings.user;

    if (!ctx.token || !user || user.tools_mode !== 'full') {
      useChatStore.getState().setLocalBridgeMeta({ localBridgeConnected: false });
      return;
    }

    try {
      const env = await getLocalEnvInfo();
      const reg = await xuyuAPI.localBridgeRegister(ctx, {
        bridge_id: activeBridgeId || undefined,
        device_name: env.hostname,
        os: env.os,
        home_dir: env.home_dir,
      });
      if (!running || myGen !== runGen) return;

      activeBridgeId = reg.bridge_id;
      useChatStore.getState().setLocalBridgeMeta({
        localBridgeConnected: true,
        localHomeDir: env.home_dir || '',
      });

      while (running && myGen === runGen) {
        const curSettings = useSettingsStore.getState();
        const curCtx = curSettings.getAPICtx();
        if (!curCtx.token || !curSettings.user || curSettings.user.tools_mode !== 'full') {
          useChatStore.getState().setLocalBridgeMeta({ localBridgeConnected: false });
          return;
        }

        const polled = await xuyuAPI.localBridgePoll(curCtx, activeBridgeId, POLL_WAIT_SEC);
        if (!running || myGen !== runGen) return;

        if (polled.notFound) {
          // Server lost session (e.g., restarted or pruned) — break to re-register immediately.
          activeBridgeId = null;
          break;
        }

        if (polled.calls && polled.calls.length > 0) {
          for (const call of polled.calls) {
            void executeAndReport(activeBridgeId, call);
          }
        }
      }
    } catch {
      if (!running || myGen !== runGen) return;
      useChatStore.getState().setLocalBridgeMeta({ localBridgeConnected: false });
      await sleep(BACKOFF_MS, myGen);
    }
  }
}

export function startLocalBridge(): void {
  if (!isTauriRuntime()) return;
  if (running) return;
  running = true;
  const myGen = ++runGen;
  void bridgeLoop(myGen);
}

export function stopLocalBridge(): void {
  running = false;
  runGen += 1;
  activeBridgeId = null;
  useChatStore.getState().setLocalBridgeMeta({
    localBridgeConnected: false,
    activeLocalToolsCount: 0,
  });
}
