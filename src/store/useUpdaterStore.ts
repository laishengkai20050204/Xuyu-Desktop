import { getVersion } from '@tauri-apps/api/app';
import { relaunch } from '@tauri-apps/plugin-process';
import { check, type Update } from '@tauri-apps/plugin-updater';
import { create } from 'zustand';
import { formatError, isTauriRuntime } from '../api/transport';

export type UpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'up-to-date'
  | 'error';

interface UpdaterState {
  currentVersion: string;
  status: UpdaterStatus;
  latestVersion: string | null;
  releaseNotes: string | null;
  downloadedBytes: number;
  totalBytes: number;
  progressPct: number;
  error: string | null;
  pendingUpdate: Update | null;

  initVersion: () => Promise<void>;
  checkForUpdates: (silent?: boolean) => Promise<void>;
  downloadAndInstall: () => Promise<void>;
}

export const useUpdaterStore = create<UpdaterState>((set, get) => ({
  currentVersion: '0.1.0',
  status: 'idle',
  latestVersion: null,
  releaseNotes: null,
  downloadedBytes: 0,
  totalBytes: 0,
  progressPct: 0,
  error: null,
  pendingUpdate: null,

  initVersion: async () => {
    if (!isTauriRuntime()) {
      set({ currentVersion: 'dev' });
      return;
    }
    try {
      const v = await getVersion();
      set({ currentVersion: v });
    } catch {
      // keep default
    }
  },

  checkForUpdates: async (silent = false) => {
    if (!isTauriRuntime()) {
      if (!silent) set({ status: 'up-to-date', error: null });
      return;
    }
    if (get().status === 'checking' || get().status === 'downloading' || get().status === 'installing') {
      return;
    }
    set({ status: 'checking', error: null });
    try {
      const update = await check();
      if (update && update.available) {
        set({
          status: 'available',
          pendingUpdate: update,
          latestVersion: update.version,
          releaseNotes: update.body || null,
          downloadedBytes: 0,
          totalBytes: 0,
          progressPct: 0,
          error: null,
        });
      } else {
        set({
          status: silent ? 'idle' : 'up-to-date',
          pendingUpdate: null,
          latestVersion: null,
          releaseNotes: null,
          error: null,
        });
      }
    } catch (err) {
      if (silent) {
        set({ status: 'idle', error: null });
      } else {
        set({
          status: 'error',
          error: formatError(err, '检查更新失败，请稍后重试。'),
        });
      }
    }
  },

  downloadAndInstall: async () => {
    const update = get().pendingUpdate;
    if (!update || !isTauriRuntime()) return;

    set({
      status: 'downloading',
      downloadedBytes: 0,
      totalBytes: 0,
      progressPct: 0,
      error: null,
    });

    try {
      let total = 0;
      let downloaded = 0;
      await update.downloadAndInstall((event) => {
        if (event.event === 'Started') {
          total = event.data.contentLength || 0;
          downloaded = 0;
          set({ totalBytes: total, downloadedBytes: 0, progressPct: 0 });
        } else if (event.event === 'Progress') {
          downloaded += event.data.chunkLength || 0;
          const pct = total > 0 ? Math.min(100, Math.round((downloaded / total) * 100)) : 0;
          set({ downloadedBytes: downloaded, progressPct: pct });
        } else if (event.event === 'Finished') {
          set({ status: 'installing', progressPct: 100 });
        }
      });
      await relaunch();
    } catch (err) {
      set({
        status: 'error',
        error: formatError(err, '下载或安装更新失败。'),
      });
    }
  },
}));
