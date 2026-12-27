import React, { useEffect } from 'react';
import { getCurrent, onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { AlertCircle, CheckCircle2, Download, Info, X } from 'lucide-react';
import { isTauriRuntime } from './api/transport';
import { formatBytes } from './utils/format';
import { AuthScreen } from './components/AuthScreen';
import { ChatView } from './components/ChatView';
import { CloudBrowserPane } from './components/CloudBrowserPane';
import { CommandPalette } from './components/CommandPalette';
import { ProjectsModal } from './components/ProjectsModal';
import { RightPanel } from './components/RightPanel';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { startLocalBridge, stopLocalBridge } from './services/localBridge';
import { useChatStore } from './store/useChatStore';
import { useSettingsStore } from './store/useSettingsStore';
import { useUpdaterStore } from './store/useUpdaterStore';

const ToastBanner: React.FC = () => {
  const toast = useChatStore((s) => s.toast);
  const clearToast = useChatStore((s) => s.clearToast);
  if (!toast) return null;

  const isErr = toast.type === 'error';
  const isOk = toast.type === 'success';
  return (
    <div className="pointer-events-none fixed top-12 left-1/2 z-[100] -translate-x-1/2 px-4">
      <div
        className="pointer-events-auto animate-modal-in flex items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-medium"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: isErr ? 'var(--destructive)' : isOk ? 'var(--success)' : 'var(--hairline)',
          color: isErr ? 'var(--destructive)' : 'var(--ink)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        {isErr ? (
          <AlertCircle className="h-4 w-4 shrink-0" />
        ) : isOk ? (
          <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--success)' }} />
        ) : (
          <Info className="h-4 w-4 shrink-0" style={{ color: 'var(--secondary-ink)' }} />
        )}
        <span className="max-w-[380px] truncate">{toast.text}</span>
        <button type="button" onClick={clearToast} className="ml-1 opacity-50 hover:opacity-100">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

const TransferBanner: React.FC = () => {
  const activeDownloads = useChatStore((s) => s.activeDownloads);
  const list = Object.values(activeDownloads);
  if (list.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-[95] flex w-[280px] flex-col gap-2">
      {list.map((dl) => {
        const pct = Math.round(Math.min(1, Math.max(0, dl.progress)) * 100);
        const detail =
          dl.total > 0
            ? `${formatBytes(dl.loaded)} / ${formatBytes(dl.total)}`
            : dl.loaded > 0
              ? formatBytes(dl.loaded)
              : '正在连接…';
        const speed = dl.speedBps > 0 ? ` · ${formatBytes(dl.speedBps)}/s` : '';
        return (
          <div
            key={dl.id}
            className="pointer-events-auto animate-modal-in overflow-hidden rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--hairline)',
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <div className="flex items-center gap-2 text-[12px]">
              <Download className="h-3.5 w-3.5 shrink-0 opacity-75" style={{ color: 'var(--ink)' }} />
              <span className="min-w-0 flex-1 truncate font-medium" style={{ color: 'var(--ink)' }}>
                {dl.filename}
              </span>
              <span className="shrink-0 font-mono text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
                {dl.total > 0 ? `${pct}%` : ''}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
              {detail}
              {speed}
            </div>
            <div
              className="mt-2 h-[3px] w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-150"
                style={{
                  width: dl.total > 0 ? `${Math.max(3, pct)}%` : '35%',
                  backgroundColor: 'var(--accent)',
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

function handleDeepLinks(urls: string[]): void {
  const { showToast, bumpMcpRefresh, openSettings } = useChatStore.getState();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (u.protocol === 'xuyu:' && (u.hostname === 'mcp-oauth' || u.pathname.includes('mcp-oauth'))) {
        const status = u.searchParams.get('status');
        const message = u.searchParams.get('message');
        if (status === 'ok') {
          showToast('MCP OAuth 授权成功', 'success');
          bumpMcpRefresh();
          openSettings('mcp');
        } else {
          showToast(message || 'MCP OAuth 授权未完成', 'error');
        }
      }
    } catch {
      // ignore malformed URL
    }
  }
}

export const App: React.FC = () => {
  const token = useSettingsStore((s) => s.token);
  const userToolsMode = useSettingsStore((s) => s.user?.tools_mode);
  const syncResolvedTheme = useSettingsStore((s) => s.syncResolvedTheme);
  const connect = useChatStore((s) => s.connect);
  const mainView = useChatStore((s) => s.mainView);
  const setCommandPaletteOpen = useChatStore((s) => s.setCommandPaletteOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const startNewConversation = useChatStore((s) => s.startNewConversation);
  const initVersion = useUpdaterStore((s) => s.initVersion);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);

  // Sync system theme preference
  useEffect(() => {
    syncResolvedTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => syncResolvedTheme();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [syncResolvedTheme]);

  // Initialize version & silent auto-update check on startup
  useEffect(() => {
    void initVersion();
    if (!isTauriRuntime()) return;
    const t = window.setTimeout(() => {
      void checkForUpdates(true);
    }, 4000);
    return () => window.clearTimeout(t);
  }, [initVersion, checkForUpdates]);

  // Connect backend when authenticated
  useEffect(() => {
    if (token) {
      void connect();
    }
  }, [token, connect]);

  // Run reverse long-poll bridge for Local PC Mode when authenticated with full permission
  useEffect(() => {
    if (isTauriRuntime() && token && userToolsMode === 'full') {
      startLocalBridge();
      return () => {
        stopLocalBridge();
      };
    }
    stopLocalBridge();
  }, [token, userToolsMode]);

  // Register deep-link handler (xuyu://mcp-oauth)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: (() => void) | undefined;
    getCurrent()
      .then((urls) => {
        if (urls && urls.length > 0) handleDeepLinks(urls);
      })
      .catch(() => {});
    onOpenUrl((urls) => {
      if (urls && urls.length > 0) handleDeepLinks(urls);
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+N, Ctrl+B)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!token) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useChatStore.getState().commandPaletteOpen);
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        startNewConversation();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen(!useChatStore.getState().sidebarOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [token, setCommandPaletteOpen, setSidebarOpen, startNewConversation]);

  if (!token) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
        <TitleBar minimal />
        <ToastBanner />
        <div className="min-h-0 flex-1">
          <AuthScreen />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
      <TitleBar />
      <ToastBanner />
      <TransferBanner />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        {mainView === 'browser' ? <CloudBrowserPane /> : <ChatView />}
        {mainView !== 'browser' && <RightPanel />}
      </div>
      <CommandPalette />
      <ProjectsModal />
      <SettingsModal />
    </div>
  );
};
