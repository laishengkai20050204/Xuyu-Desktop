import { invoke } from '@tauri-apps/api/core';
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from '@tauri-apps/plugin-notification';
import { create } from 'zustand';
import { clearFileCache, saveBytesToDisk } from '../api/fileCache';
import { formatError, isTauriRuntime } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { formatBytes } from '../utils/format';
import type {
  AccountArtifact,
  ActiveDownload,
  ArtifactCard,
  ChatMessage,
  Conversation,
  ExecutionMode,
  FileAttachment,
  JSONValue,
  MainView,
  PendingLocalRef,
  PendingUpload,
  PreviewTarget,
  ProjectItem,
  RightPanelTab,
  SettingsTab,
  WorkspaceFileItem,
} from '../types/xuyu';
import { useSettingsStore } from './useSettingsStore';

interface ActivePoll {
  timer: number;
  etag: string | null;
  convId: string;
  asstMsgId: string;
  cancelled: boolean;
}

export interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'error';
  text: string;
}

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
const MAX_LOCAL_VISION_IMAGE_BYTES = 10 * 1024 * 1024;

function pathToFileUrl(rawPath: string): string {
  const normalized = rawPath.replace(/\\/g, '/');
  const encoded = normalized
    .split('/')
    .map((seg, idx) => (idx === 0 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/');
  return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`;
}

interface LocalFileStatDTO {
  path: string;
  name: string;
  size: number;
  is_dir: boolean;
  mime: string;
}

const activePolls = new Map<string, ActivePoll>();
let toastTimer: number | null = null;
const RECENT_LOCAL_DIRS_KEY = 'xuyu_recent_local_dirs';

function loadRecentLocalDirs(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_LOCAL_DIRS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 6);
  } catch {
    return [];
  }
}

function saveRecentLocalDirs(dirs: string[]): void {
  try {
    localStorage.setItem(RECENT_LOCAL_DIRS_KEY, JSON.stringify(dirs.slice(0, 6)));
  } catch {
    // ignore storage errors
  }
}

async function maybeNotifyFinished(title: string, body: string): Promise<void> {
  if (typeof document === 'undefined' || !document.hidden) return;
  try {
    if (isTauriRuntime()) {
      let granted = await isPermissionGranted();
      if (!granted) {
        granted = (await requestPermission()) === 'granted';
      }
      if (granted) {
        sendNotification({ title, body: body.slice(0, 120) });
      }
    } else if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body: body.slice(0, 120) });
    }
  } catch {
    // ignore notification errors
  }
}

function makeUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function mergeArtifactList(existing: FileAttachment[], incoming: FileAttachment[]): FileAttachment[] {
  if (!incoming.length) return existing;
  const map = new Map<string, FileAttachment>();
  for (const a of existing) map.set(a.id, a);
  for (const a of incoming) map.set(a.id, a);
  return Array.from(map.values());
}

function mergeCardList(existing: ArtifactCard[], incoming: ArtifactCard[]): ArtifactCard[] {
  if (!incoming.length) return existing;
  const map = new Map<string, ArtifactCard>();
  for (const c of existing) map.set(c.id, c);
  for (const c of incoming) map.set(c.id, c);
  return Array.from(map.values());
}

interface ChatState {
  conversations: Conversation[];
  activeConvId: string | null;
  messagesByConv: Record<string, ChatMessage[]>;
  loadingList: boolean;
  loadingConvId: string | null;
  selectedProjectId: string | null;
  projects: ProjectItem[];
  accountArtifacts: AccountArtifact[];
  workspaceFilesByConv: Record<string, WorkspaceFileItem[]>;
  loadingWorkspace: boolean;
  pendingUploads: PendingUpload[];
  pendingLocalRefs: PendingLocalRef[];
  activeDownloads: Record<string, ActiveDownload>;
  referencedArtifactIds: string[];

  // Local PC mode
  draftExecutionMode: ExecutionMode;
  draftLocalCwd: string;
  recentLocalDirs: string[];
  localBridgeConnected: boolean;
  localHomeDir: string;
  activeLocalToolsCount: number;
  setDraftExecutionMode: (mode: ExecutionMode) => void;
  setDraftLocalCwd: (dir: string) => void;
  setLocalBridgeMeta: (meta: {
    localBridgeConnected?: boolean;
    localHomeDir?: string;
    activeLocalToolsCount?: number;
  }) => void;
  incActiveLocalTools: (delta: number) => void;

  // Draft quote from SideChat
  draftQuote: string;
  setDraftQuote: (q: string) => void;

  // UI panels & modals
  mainView: MainView;
  sidebarOpen: boolean;
  rightPanelOpen: boolean;
  rightPanelTab: RightPanelTab;
  previewTarget: PreviewTarget | null;
  commandPaletteOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  projectsOpen: boolean;
  errorBanner: string | null;
  toast: ToastMessage | null;
  jumpToMessageId: string | null;
  mcpRefreshTick: number;

  // SideChat (ephemeral conversation per parent)
  sideConvIdByParent: Record<string, string>;
  sideMessagesByParent: Record<string, ChatMessage[]>;

  // Actions
  openCloudBrowser: () => void;
  closeCloudBrowser: () => void;
  setSidebarOpen: (open: boolean) => void;
  setRightPanelOpen: (open: boolean) => void;
  setRightPanelTab: (tab: RightPanelTab) => void;
  openPreview: (target: PreviewTarget) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  openProjects: () => void;
  closeProjects: () => void;
  setSelectedProjectId: (id: string | null) => void;
  clearError: () => void;
  showToast: (text: string, type?: ToastMessage['type']) => void;
  clearToast: () => void;
  setJumpToMessageId: (id: string | null) => void;
  bumpMcpRefresh: () => void;

  toggleReferencedArtifact: (id: string) => void;
  removeReferencedArtifact: (id: string) => void;
  clearReferencedArtifacts: () => void;

  resetAll: () => void;
  connect: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  refreshAccountArtifacts: () => Promise<void>;
  refreshWorkspaceFiles: (convId: string) => Promise<void>;
  selectConversation: (convId: string) => Promise<void>;
  startNewConversation: (projectId?: string | null) => void;

  addPendingFiles: (files: File[]) => Promise<void>;
  addPendingPaths: (paths: string[]) => Promise<string[]>;
  removePendingUpload: (id: string) => void;
  clearPendingUploads: () => void;
  removePendingLocalRef: (id: string) => void;
  clearPendingLocalRefs: () => void;
  downloadAndSaveFile: (fileId: string, filename: string, mime?: string) => Promise<void>;
  downloadAndSaveWorkspaceFile: (convId: string, path: string, filename: string, mime?: string) => Promise<void>;

  sendMessage: (text: string) => Promise<boolean>;
  sendVoiceMessage: (text: string) => Promise<{ runId: string; convId: string } | null>;
  sendSideMessage: (text: string) => Promise<boolean>;
  clearSideChat: () => void;
  editAndResend: (msgId: string, text: string) => Promise<boolean>;
  stopActiveRun: (runId: string) => Promise<void>;
  recallRun: (runId: string) => Promise<string | null>;
  sendNowRun: (runId: string) => Promise<void>;

  renameConversation: (convId: string, title: string) => Promise<void>;
  togglePinConversation: (convId: string) => Promise<void>;
  assignConversationProject: (convId: string, projectId: string | null) => Promise<void>;
  deleteConversation: (convId: string) => Promise<void>;

  syncArtifactState: (artifactId: string, state: Record<string, JSONValue>) => void;
  submitArtifact: (artifactId: string, state: Record<string, JSONValue>, summary?: string | null) => Promise<void>;
  togglePinArtifact: (artifactId: string, pinned: boolean, meta?: { title?: string; description?: string }) => Promise<boolean>;
  updateAccountArtifact: (artifactId: string, patch: { title?: string; description?: string }) => Promise<boolean>;
  deleteAccountArtifact: (artifactId: string) => Promise<void>;

  stopAllPolls: () => void;
}

const syncTimers = new Map<string, number>();

export const useChatStore = create<ChatState>((set, get) => {
  const startPollingRun = (runId: string, convId: string, asstMsgId: string, isSide = false) => {
    if (!runId || activePolls.has(runId)) return;

    const entry: ActivePoll = { timer: 0, etag: null, convId, asstMsgId, cancelled: false };
    activePolls.set(runId, entry);

    const scheduleNext = (delayMs: number) => {
      if (entry.cancelled) return;
      entry.timer = window.setTimeout(tick, delayMs);
    };

    const tick = async () => {
      if (entry.cancelled) return;
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) {
        entry.cancelled = true;
        activePolls.delete(runId);
        return;
      }

      try {
        const res = await xuyuAPI.pollRun(ctx, runId, entry.etag);
        if (entry.cancelled) return;
        if (res.etag) entry.etag = res.etag;

        if (!res.notModified) {
          if (res.status === 'running' || res.status === 'queued') {
            const patchMsg = (list: ChatMessage[]): ChatMessage[] =>
              list.map((m) =>
                m.id === asstMsgId || m.run_id === runId
                  ? {
                      ...m,
                      status: res.status || m.status,
                      progress: res.progress ?? m.progress,
                      trace: res.trace ?? m.trace,
                      artifacts: mergeArtifactList(m.artifacts, res.artifacts || []),
                      cards: mergeCardList(m.cards, res.cards || []),
                    }
                  : m,
              );

            if (isSide) {
              set((s) => ({
                sideMessagesByParent: {
                  ...s.sideMessagesByParent,
                  [convId]: patchMsg(s.sideMessagesByParent[convId] || []),
                },
              }));
            } else {
              set((s) => ({
                messagesByConv: {
                  ...s.messagesByConv,
                  [convId]: patchMsg(s.messagesByConv[convId] || []),
                },
                conversations: s.conversations.map((c) =>
                  c.id === convId ? { ...c, running: true } : c,
                ),
              }));
            }
          } else {
            // Terminal status
            entry.cancelled = true;
            activePolls.delete(runId);

            const applyFinal = (list: ChatMessage[]): ChatMessage[] => {
              const target = res.message;
              const idx = list.findIndex((m) => m.id === asstMsgId || m.run_id === runId);
              if (target) {
                if (idx >= 0) {
                  const next = [...list];
                  next[idx] = { ...target, clientID: list[idx].clientID || target.id };
                  return next;
                }
                return [...list, target];
              }
              return list.map((m) =>
                m.id === asstMsgId || m.run_id === runId
                  ? { ...m, status: res.status || 'done', error: res.error ?? m.error }
                  : m,
              );
            };

            if (isSide) {
              set((s) => ({
                sideMessagesByParent: {
                  ...s.sideMessagesByParent,
                  [convId]: applyFinal(s.sideMessagesByParent[convId] || []),
                },
              }));
            } else {
              set((s) => {
                const updatedList = applyFinal(s.messagesByConv[convId] || []);
                const stillRunning = updatedList.some(
                  (m) => m.status === 'running' || m.status === 'queued',
                );
                return {
                  messagesByConv: {
                    ...s.messagesByConv,
                    [convId]: updatedList,
                  },
                  conversations: s.conversations.map((c) =>
                    c.id === convId ? { ...c, running: stillRunning, updated_at: Date.now() / 1000 } : c,
                  ),
                };
              });
              void get().refreshConversations();
              if (get().rightPanelOpen && get().rightPanelTab === 'workspace' && get().activeConvId === convId) {
                void get().refreshWorkspaceFiles(convId);
              }
              const conv = get().conversations.find((c) => c.id === convId);
              const contentPreview =
                res.status === 'error'
                  ? res.error || '执行出错'
                  : (res.message?.content || '回复已完成').replace(/\s+/g, ' ').trim();
              void maybeNotifyFinished(`絮语 · ${conv?.title || '回复完成'}`, contentPreview);
            }
            return;
          }
        }
        scheduleNext(700);
      } catch {
        scheduleNext(1500);
      }
    };

    scheduleNext(300);
  };

  const stopPoll = (runId: string) => {
    const p = activePolls.get(runId);
    if (p) {
      p.cancelled = true;
      window.clearTimeout(p.timer);
      activePolls.delete(runId);
    }
  };

  return {
    conversations: [],
    activeConvId: null,
    messagesByConv: {},
    loadingList: false,
    loadingConvId: null,
    selectedProjectId: null,
    projects: [],
    accountArtifacts: [],
    workspaceFilesByConv: {},
    loadingWorkspace: false,
    pendingUploads: [],
    pendingLocalRefs: [],
    activeDownloads: {},
    referencedArtifactIds: [],
    draftExecutionMode: 'cloud',
    draftLocalCwd: '',
    recentLocalDirs: loadRecentLocalDirs(),
    localBridgeConnected: false,
    localHomeDir: '',
    activeLocalToolsCount: 0,
    setDraftExecutionMode: (draftExecutionMode) => set({ draftExecutionMode }),
    setDraftLocalCwd: (rawDir) => {
      const clean = rawDir.trim();
      set((s) => {
        if (!clean) return { draftLocalCwd: '' };
        const next = [clean, ...s.recentLocalDirs.filter((d) => d !== clean)].slice(0, 6);
        saveRecentLocalDirs(next);
        return { draftLocalCwd: clean, recentLocalDirs: next };
      });
    },
    setLocalBridgeMeta: (meta) => set((s) => ({ ...s, ...meta })),
    incActiveLocalTools: (delta) =>
      set((s) => ({ activeLocalToolsCount: Math.max(0, s.activeLocalToolsCount + delta) })),
    draftQuote: '',
    setDraftQuote: (draftQuote) => set({ draftQuote }),

    mainView: 'chat',
    sidebarOpen: true,
    rightPanelOpen: false,
    rightPanelTab: 'preview',
    previewTarget: null,
    commandPaletteOpen: false,
    settingsOpen: false,
    settingsTab: 'account',
    projectsOpen: false,
    errorBanner: null,
    toast: null,
    jumpToMessageId: null,
    mcpRefreshTick: 0,

    sideConvIdByParent: {},
    sideMessagesByParent: {},

    openCloudBrowser: () => set({ mainView: 'browser' }),
    closeCloudBrowser: () => set({ mainView: 'chat' }),
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
    setRightPanelOpen: (rightPanelOpen) => set({ rightPanelOpen }),
    setRightPanelTab: (rightPanelTab) => set({ rightPanelTab, rightPanelOpen: true }),
    openPreview: (previewTarget) =>
      set({ previewTarget, rightPanelTab: 'preview', rightPanelOpen: true }),
    setCommandPaletteOpen: (commandPaletteOpen) => set({ commandPaletteOpen }),
    openSettings: (tab = 'account') => set({ settingsOpen: true, settingsTab: tab }),
    closeSettings: () => set({ settingsOpen: false }),
    openProjects: () => set({ projectsOpen: true }),
    closeProjects: () => set({ projectsOpen: false }),
    setSelectedProjectId: (selectedProjectId) => set({ selectedProjectId }),
    clearError: () => set({ errorBanner: null }),
    showToast: (text, type = 'info') => {
      if (toastTimer) window.clearTimeout(toastTimer);
      set({ toast: { id: Date.now(), type, text } });
      toastTimer = window.setTimeout(() => {
        set({ toast: null });
        toastTimer = null;
      }, 3200);
    },
    clearToast: () => {
      if (toastTimer) window.clearTimeout(toastTimer);
      set({ toast: null });
    },
    setJumpToMessageId: (jumpToMessageId) => set({ jumpToMessageId }),
    bumpMcpRefresh: () => set((s) => ({ mcpRefreshTick: s.mcpRefreshTick + 1 })),

    toggleReferencedArtifact: (id) =>
      set((s) => ({
        referencedArtifactIds: s.referencedArtifactIds.includes(id)
          ? s.referencedArtifactIds.filter((x) => x !== id)
          : [...s.referencedArtifactIds, id],
      })),
    removeReferencedArtifact: (id) =>
      set((s) => ({
        referencedArtifactIds: s.referencedArtifactIds.filter((x) => x !== id),
      })),
    clearReferencedArtifacts: () => set({ referencedArtifactIds: [] }),

    stopAllPolls: () => {
      for (const [, p] of activePolls) {
        p.cancelled = true;
        window.clearTimeout(p.timer);
      }
      activePolls.clear();
    },

    resetAll: () => {
      get().stopAllPolls();
      clearFileCache();
      for (const u of get().pendingUploads) {
        if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
      }
      set({
        conversations: [],
        activeConvId: null,
        messagesByConv: {},
        loadingList: false,
        loadingConvId: null,
        selectedProjectId: null,
        projects: [],
        accountArtifacts: [],
        workspaceFilesByConv: {},
        pendingUploads: [],
        pendingLocalRefs: [],
        activeDownloads: {},
        referencedArtifactIds: [],
        draftQuote: '',
        mainView: 'chat',
        rightPanelOpen: false,
        projectsOpen: false,
        previewTarget: null,
        sideConvIdByParent: {},
        sideMessagesByParent: {},
        errorBanner: null,
        jumpToMessageId: null,
      });
    },

    connect: async () => {
      const settings = useSettingsStore.getState();
      if (!settings.token) return;
      await Promise.allSettled([
        settings.refreshProfile(),
        settings.refreshModels(),
        get().refreshConversations(),
        get().refreshProjects(),
        get().refreshAccountArtifacts(),
      ]);
    },

    refreshConversations: async () => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) return;
      set({ loadingList: true });
      try {
        const list = await xuyuAPI.listConversations(ctx);
        set({ conversations: list, loadingList: false });
      } catch (e) {
        set({ loadingList: false, errorBanner: (e as Error).message });
      }
    },

    refreshProjects: async () => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) return;
      try {
        const projects = await xuyuAPI.listProjects(ctx);
        set({ projects });
      } catch {
        // non-fatal
      }
    },

    refreshAccountArtifacts: async () => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) return;
      try {
        const accountArtifacts = await xuyuAPI.listAccountArtifacts(ctx);
        set({ accountArtifacts });
      } catch {
        // non-fatal
      }
    },

    refreshWorkspaceFiles: async (convId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token || !convId) return;
      set({ loadingWorkspace: true });
      try {
        const items = await xuyuAPI.listWorkspaceFiles(ctx, convId);
        set((s) => ({
          workspaceFilesByConv: { ...s.workspaceFilesByConv, [convId]: items },
          loadingWorkspace: false,
        }));
      } catch {
        set({ loadingWorkspace: false });
      }
    },

    selectConversation: async (convId) => {
      set({ mainView: 'chat', activeConvId: convId, loadingConvId: convId, errorBanner: null });
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        const conv = await xuyuAPI.getConversation(ctx, convId);
        const msgs = conv.messages || [];
        set((s) => ({
          messagesByConv: { ...s.messagesByConv, [convId]: msgs },
          conversations: s.conversations.some((c) => c.id === convId)
            ? s.conversations.map((c) => (c.id === convId ? { ...c, ...conv, loaded: true } : c))
            : [conv, ...s.conversations],
          loadingConvId: s.loadingConvId === convId ? null : s.loadingConvId,
        }));
        for (const m of msgs) {
          if ((m.status === 'running' || m.status === 'queued') && m.run_id) {
            startPollingRun(m.run_id, convId, m.id, false);
          }
        }
        if (get().rightPanelOpen && get().rightPanelTab === 'workspace') {
          void get().refreshWorkspaceFiles(convId);
        }
      } catch (e) {
        set((s) => ({
          loadingConvId: s.loadingConvId === convId ? null : s.loadingConvId,
          errorBanner: (e as Error).message,
        }));
      }
    },

    startNewConversation: (projectId) => {
      set({
        mainView: 'chat',
        activeConvId: null,
        errorBanner: null,
        selectedProjectId: projectId !== undefined ? projectId : get().selectedProjectId,
      });
    },

    addPendingFiles: async (files) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      const convId = get().activeConvId;
      for (const file of files) {
        if (file.size > MAX_UPLOAD_BYTES) {
          get().showToast(
            `「${file.name}」超过 500 MB 上传限制（${formatBytes(file.size)}）`,
            'error',
          );
          continue;
        }
        const id = makeUUID();
        const isImage = file.type.startsWith('image/');
        const previewUrl = isImage ? URL.createObjectURL(file) : undefined;
        set((s) => ({
          pendingUploads: [
            ...s.pendingUploads,
            { id, filename: file.name, size: file.size, isImage, previewUrl, status: 'uploading' },
          ],
        }));
        try {
          const uploaded = await xuyuAPI.uploadFile(ctx, file, convId, (p) => {
            set((s) => ({
              pendingUploads: s.pendingUploads.map((u) =>
                u.id === id
                  ? { ...u, progress: p.progress, loadedBytes: p.loaded, speedBps: p.speedBps }
                  : u,
              ),
            }));
          });
          set((s) => ({
            pendingUploads: s.pendingUploads.map((u) =>
              u.id === id ? { ...u, status: 'ready', file: uploaded, progress: 1 } : u,
            ),
          }));
        } catch (e) {
          const errMsg = formatError(e, '上传失败');
          set((s) => ({
            pendingUploads: s.pendingUploads.map((u) =>
              u.id === id ? { ...u, status: 'failed', error: errMsg } : u,
            ),
          }));
          get().showToast(`上传「${file.name}」失败：${errMsg}`, 'error');
        }
      }
    },

    addPendingPaths: async (paths) => {
      if (!isTauriRuntime() || paths.length === 0) return [];
      const ctx = useSettingsStore.getState().getAPICtx();
      const activeConvId = get().activeConvId;
      const activeConv = activeConvId
        ? get().conversations.find((c) => c.id === activeConvId)
        : undefined;
      const isLocalMode = activeConv
        ? activeConv.execution_mode === 'local'
        : get().draftExecutionMode === 'local';
      const pathsToInsert: string[] = [];

      for (const rawPath of paths) {
        const clean = (rawPath || '').trim();
        if (!clean) continue;
        let stat: LocalFileStatDTO;
        try {
          stat = await invoke<LocalFileStatDTO>('stat_local_file', { path: clean });
        } catch (e) {
          get().showToast(formatError(e, `无法读取文件：${clean}`), 'error');
          continue;
        }

        if (isLocalMode) {
          const isSmallImage =
            !stat.is_dir &&
            stat.mime.startsWith('image/') &&
            stat.size <= MAX_LOCAL_VISION_IMAGE_BYTES;

          // Zero-upload local reference for all folders & non-image files (and large images)
          const existingRef = get().pendingLocalRefs.find((r) => r.path === stat.path);
          if (!existingRef) {
            set((s) => ({
              pendingLocalRefs: [
                ...s.pendingLocalRefs,
                {
                  id: makeUUID(),
                  path: stat.path,
                  name: stat.name,
                  size: stat.size,
                  isDir: stat.is_dir,
                  mime: stat.mime,
                },
              ],
            }));
          }

          if (!isSmallImage) {
            continue;
          }

          // For small images <= 10 MB, also upload so multimodal vision can see it directly
          const imgId = makeUUID();
          set((s) => ({
            pendingUploads: [
              ...s.pendingUploads,
              { id: imgId, filename: stat.name, size: stat.size, isImage: true, status: 'uploading' },
            ],
          }));
          try {
            const rawBytes = await invoke<ArrayBuffer>('read_local_file_bytes', { path: stat.path });
            const file = new File([rawBytes], stat.name, {
              type: stat.mime || 'image/png',
            });
            const previewUrl = URL.createObjectURL(file);
            set((s) => ({
              pendingUploads: s.pendingUploads.map((u) =>
                u.id === imgId ? { ...u, previewUrl } : u,
              ),
            }));
            const uploaded = await xuyuAPI.uploadFile(ctx, file, activeConvId, (p) => {
              set((s) => ({
                pendingUploads: s.pendingUploads.map((u) =>
                  u.id === imgId
                    ? { ...u, progress: p.progress, loadedBytes: p.loaded, speedBps: p.speedBps }
                    : u,
                ),
              }));
            });
            set((s) => ({
              pendingUploads: s.pendingUploads.map((u) =>
                u.id === imgId ? { ...u, status: 'ready', file: uploaded, progress: 1 } : u,
              ),
            }));
          } catch {
            // Even if cloud upload fails, keep the local reference silently
            get().removePendingUpload(imgId);
          }
          continue;
        }

        if (stat.is_dir) {
          get().showToast(`暂不支持直接上传文件夹「${stat.name}」`, 'info');
          continue;
        }

        if (stat.size > MAX_UPLOAD_BYTES) {
          get().showToast(
            `「${stat.name}」超过 500 MB 上传限制（${formatBytes(stat.size)}）`,
            'error',
          );
          continue;
        }

        const id = makeUUID();
        const isImage = stat.mime.startsWith('image/');
        set((s) => ({
          pendingUploads: [
            ...s.pendingUploads,
            { id, filename: stat.name, size: stat.size, isImage, status: 'uploading' },
          ],
        }));

        try {
          const rawBytes = await invoke<ArrayBuffer>('read_local_file_bytes', { path: stat.path });
          const file = new File([rawBytes], stat.name, {
            type: stat.mime || 'application/octet-stream',
          });
          if (isImage) {
            const previewUrl = URL.createObjectURL(file);
            set((s) => ({
              pendingUploads: s.pendingUploads.map((u) =>
                u.id === id ? { ...u, previewUrl } : u,
              ),
            }));
          }
          const uploaded = await xuyuAPI.uploadFile(ctx, file, activeConvId, (p) => {
            set((s) => ({
              pendingUploads: s.pendingUploads.map((u) =>
                u.id === id
                  ? { ...u, progress: p.progress, loadedBytes: p.loaded, speedBps: p.speedBps }
                  : u,
              ),
            }));
          });
          set((s) => ({
            pendingUploads: s.pendingUploads.map((u) =>
              u.id === id ? { ...u, status: 'ready', file: uploaded, progress: 1 } : u,
            ),
          }));
        } catch (e) {
          const errMsg = formatError(e, '上传失败');
          set((s) => ({
            pendingUploads: s.pendingUploads.map((u) =>
              u.id === id ? { ...u, status: 'failed', error: errMsg } : u,
            ),
          }));
          get().showToast(`上传「${stat.name}」失败：${errMsg}`, 'error');
        }
      }

      return pathsToInsert;
    },

    removePendingUpload: (id) =>
      set((s) => {
        const target = s.pendingUploads.find((u) => u.id === id);
        if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
        return { pendingUploads: s.pendingUploads.filter((u) => u.id !== id) };
      }),

    clearPendingUploads: () =>
      set((s) => {
        for (const u of s.pendingUploads) {
          if (u.previewUrl) URL.revokeObjectURL(u.previewUrl);
        }
        return { pendingUploads: [] };
      }),

    removePendingLocalRef: (id) =>
      set((s) => ({
        pendingLocalRefs: s.pendingLocalRefs.filter((r) => r.id !== id),
      })),

    clearPendingLocalRefs: () => set({ pendingLocalRefs: [] }),

    downloadAndSaveFile: async (fileId, filename, mime) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) return;
      set((s) => ({
        activeDownloads: {
          ...s.activeDownloads,
          [fileId]: { id: fileId, filename, loaded: 0, total: 0, progress: 0, speedBps: 0 },
        },
      }));
      try {
        const { bytes, contentType } = await xuyuAPI.downloadFileBytes(ctx, fileId, (p) => {
          set((s) => ({
            activeDownloads: {
              ...s.activeDownloads,
              [fileId]: {
                id: fileId,
                filename,
                loaded: p.loaded,
                total: p.total,
                progress: p.progress,
                speedBps: p.speedBps,
              },
            },
          }));
        });
        const saved = await saveBytesToDisk(bytes, filename, mime || contentType);
        if (saved) get().showToast(`已保存：${filename}`, 'success');
      } catch (e) {
        get().showToast(`下载「${filename}」失败：${formatError(e)}`, 'error');
      } finally {
        set((s) => {
          const next = { ...s.activeDownloads };
          delete next[fileId];
          return { activeDownloads: next };
        });
      }
    },

    downloadAndSaveWorkspaceFile: async (convId, path, filename, mime) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      if (!ctx.token) return;
      const dlId = `ws:${convId}:${path}`;
      set((s) => ({
        activeDownloads: {
          ...s.activeDownloads,
          [dlId]: { id: dlId, filename, loaded: 0, total: 0, progress: 0, speedBps: 0 },
        },
      }));
      try {
        const { bytes, contentType } = await xuyuAPI.downloadWorkspaceFileBytes(
          ctx,
          convId,
          path,
          (p) => {
            set((s) => ({
              activeDownloads: {
                ...s.activeDownloads,
                [dlId]: {
                  id: dlId,
                  filename,
                  loaded: p.loaded,
                  total: p.total,
                  progress: p.progress,
                  speedBps: p.speedBps,
                },
              },
            }));
          },
        );
        const saved = await saveBytesToDisk(bytes, filename, mime || contentType);
        if (saved) get().showToast(`已保存：${filename}`, 'success');
      } catch (e) {
        get().showToast(`下载「${filename}」失败：${formatError(e)}`, 'error');
      } finally {
        set((s) => {
          const next = { ...s.activeDownloads };
          delete next[dlId];
          return { activeDownloads: next };
        });
      }
    },

    sendMessage: async (rawText) => {
      const settings = useSettingsStore.getState();
      const ctx = settings.getAPICtx();
      if (!ctx.model) {
        set({ errorBanner: '尚未选择模型，请先在设置或输入框左下角选择一个模型。' });
        return false;
      }
      const readyFiles = get()
        .pendingUploads.filter((u) => u.status === 'ready' && u.file)
        .map((u) => u.file!);
      const localRefs = [...get().pendingLocalRefs];
      const refIds = [...get().referencedArtifactIds];
      const quote = get().draftQuote.trim();
      const baseText = rawText.trim();
      let finalText = quote ? `> ${quote.replace(/\n/g, '\n> ')}\n\n${baseText}` : baseText;
      if (localRefs.length > 0) {
        const refLines = localRefs.map((r) => {
          const url = pathToFileUrl(r.path);
          const meta = r.isDir ? '文件夹' : formatBytes(r.size);
          return `- [${r.name}](${url}) (\`${r.path}\`, ${meta})`;
        });
        const block = `[已引用本机文件]\n${refLines.join('\n')}`;
        finalText = finalText ? `${block}\n\n${finalText}` : block;
      }
      if (!finalText && readyFiles.length === 0) return false;

      const isNew = !get().activeConvId;
      const convId = get().activeConvId || makeUUID();
      const tempUserId = `tmp-u-${makeUUID()}`;
      const tempAsstId = `tmp-a-${makeUUID()}`;
      const now = Date.now() / 1000;

      const optimisticUser: ChatMessage = {
        id: tempUserId,
        clientID: tempUserId,
        role: 'user',
        content: finalText,
        status: 'done',
        created_at: now,
        attachments: readyFiles,
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
      };
      const optimisticAsst: ChatMessage = {
        id: tempAsstId,
        clientID: tempAsstId,
        role: 'assistant',
        content: '',
        status: 'running',
        model: ctx.model,
        created_at: now + 0.01,
        attachments: [],
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
        progress: { label: '正在启动…', step_count: 0, elapsed_ms: 0 },
      };

      const projectId = isNew ? get().selectedProjectId : null;
      const canLocal = settings.user?.tools_mode === 'full';
      const executionMode: ExecutionMode =
        isNew && canLocal ? get().draftExecutionMode : (get().conversations.find((c) => c.id === convId)?.execution_mode || 'cloud');
      const localCwd = executionMode === 'local'
        ? (isNew ? get().draftLocalCwd : get().conversations.find((c) => c.id === convId)?.local_cwd || '')
        : '';
      get().clearPendingUploads();
      get().clearPendingLocalRefs();
      set((s) => ({
        activeConvId: convId,
        draftQuote: '',
        referencedArtifactIds: [],
        errorBanner: null,
        messagesByConv: {
          ...s.messagesByConv,
          [convId]: [...(s.messagesByConv[convId] || []), optimisticUser, optimisticAsst],
        },
        conversations: s.conversations.some((c) => c.id === convId)
          ? s.conversations.map((c) =>
              c.id === convId ? { ...c, running: true, updated_at: now } : c,
            )
          : [
              {
                id: convId,
                title: finalText.slice(0, 28) || '新对话',
                model: ctx.model,
                updated_at: now,
                running: true,
                pinned: false,
                project_id: projectId,
                execution_mode: executionMode,
                local_cwd: localCwd,
                preview: finalText.slice(0, 60),
                loaded: true,
              },
              ...s.conversations,
            ],
      }));

      try {
        const res = await xuyuAPI.sendMessage(ctx, {
          convId,
          text: finalText,
          attachments: readyFiles.map((f) => f.id),
          referencedArtifactIds: refIds,
          projectId,
          executionMode: isNew ? executionMode : undefined,
          localCwd: isNew ? localCwd : undefined,
        });
        set((s) => {
          const list = s.messagesByConv[convId] || [];
          const next = list.map((m) => {
            if (m.id === tempUserId) return { ...res.user_message, clientID: tempUserId };
            if (m.id === tempAsstId) return { ...res.assistant_message, clientID: tempAsstId };
            return m;
          });
          return {
            messagesByConv: { ...s.messagesByConv, [convId]: next },
            conversations: s.conversations.map((c) =>
              c.id === convId ? { ...c, ...res.conversation, running: true } : c,
            ),
          };
        });
        if (res.assistant_message.run_id) {
          startPollingRun(res.assistant_message.run_id, convId, res.assistant_message.id, false);
        }
        return true;
      } catch (e) {
        const msg = (e as Error).message;
        set((s) => ({
          errorBanner: msg,
          messagesByConv: {
            ...s.messagesByConv,
            [convId]: (s.messagesByConv[convId] || []).map((m) =>
              m.id === tempAsstId ? { ...m, status: 'error', error: msg } : m,
            ),
          },
          conversations: s.conversations.map((c) =>
            c.id === convId ? { ...c, running: false } : c,
          ),
        }));
        return false;
      }
    },

    sendVoiceMessage: async (rawText) => {
      const settings = useSettingsStore.getState();
      const ctx = settings.getAPICtx();
      const finalText = rawText.trim();
      if (!finalText) return null;
      if (!ctx.model) {
        set({ errorBanner: '尚未选择模型，请先在设置或输入框左下角选择一个模型。' });
        return null;
      }

      const isNew = !get().activeConvId;
      const convId = get().activeConvId || makeUUID();
      const tempUserId = `tmp-u-${makeUUID()}`;
      const tempAsstId = `tmp-a-${makeUUID()}`;
      const now = Date.now() / 1000;

      const optimisticUser: ChatMessage = {
        id: tempUserId,
        clientID: tempUserId,
        role: 'user',
        content: finalText,
        status: 'done',
        created_at: now,
        attachments: [],
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
      };
      const optimisticAsst: ChatMessage = {
        id: tempAsstId,
        clientID: tempAsstId,
        role: 'assistant',
        content: '',
        status: 'running',
        model: ctx.model,
        created_at: now + 0.01,
        attachments: [],
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
        progress: { label: '正在思考…', step_count: 0, elapsed_ms: 0 },
      };

      const projectId = isNew ? get().selectedProjectId : null;
      const canLocal = settings.user?.tools_mode === 'full';
      const executionMode: ExecutionMode =
        isNew && canLocal ? get().draftExecutionMode : (get().conversations.find((c) => c.id === convId)?.execution_mode || 'cloud');
      const localCwd = executionMode === 'local'
        ? (isNew ? get().draftLocalCwd : get().conversations.find((c) => c.id === convId)?.local_cwd || '')
        : '';

      set((s) => ({
        activeConvId: convId,
        errorBanner: null,
        messagesByConv: {
          ...s.messagesByConv,
          [convId]: [...(s.messagesByConv[convId] || []), optimisticUser, optimisticAsst],
        },
        conversations: s.conversations.some((c) => c.id === convId)
          ? s.conversations.map((c) =>
              c.id === convId ? { ...c, running: true, updated_at: now } : c,
            )
          : [
              {
                id: convId,
                title: finalText.slice(0, 28) || '语音对话',
                model: ctx.model,
                updated_at: now,
                running: true,
                pinned: false,
                project_id: projectId,
                execution_mode: executionMode,
                local_cwd: localCwd,
                preview: finalText.slice(0, 60),
                loaded: true,
              },
              ...s.conversations,
            ],
      }));

      try {
        const res = await xuyuAPI.sendMessage(ctx, {
          convId,
          text: finalText,
          attachments: [],
          projectId,
          executionMode: isNew ? executionMode : undefined,
          localCwd: isNew ? localCwd : undefined,
          voiceMode: true,
        });
        set((s) => {
          const list = s.messagesByConv[convId] || [];
          const next = list.map((m) => {
            if (m.id === tempUserId) return { ...res.user_message, clientID: tempUserId };
            if (m.id === tempAsstId) return { ...res.assistant_message, clientID: tempAsstId };
            return m;
          });
          return {
            messagesByConv: { ...s.messagesByConv, [convId]: next },
            conversations: s.conversations.map((c) =>
              c.id === convId ? { ...c, ...res.conversation, running: true } : c,
            ),
          };
        });
        const runId = res.assistant_message.run_id || '';
        if (runId) {
          startPollingRun(runId, convId, res.assistant_message.id, false);
          return { runId, convId };
        }
        return null;
      } catch (e) {
        const msg = (e as Error).message;
        set((s) => ({
          errorBanner: msg,
          messagesByConv: {
            ...s.messagesByConv,
            [convId]: (s.messagesByConv[convId] || []).map((m) =>
              m.id === tempAsstId ? { ...m, status: 'error', error: msg } : m,
            ),
          },
          conversations: s.conversations.map((c) =>
            c.id === convId ? { ...c, running: false } : c,
          ),
        }));
        return null;
      }
    },

    sendSideMessage: async (rawText) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      const text = rawText.trim();
      if (!text || !ctx.model) return false;
      const parentKey = get().activeConvId || '__new__';
      const sideConvId = get().sideConvIdByParent[parentKey] || makeUUID();
      const tempUserId = `tmp-su-${makeUUID()}`;
      const tempAsstId = `tmp-sa-${makeUUID()}`;
      const now = Date.now() / 1000;

      const uMsg: ChatMessage = {
        id: tempUserId,
        clientID: tempUserId,
        role: 'user',
        content: text,
        status: 'done',
        created_at: now,
        attachments: [],
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
      };
      const aMsg: ChatMessage = {
        id: tempAsstId,
        clientID: tempAsstId,
        role: 'assistant',
        content: '',
        status: 'running',
        model: ctx.model,
        created_at: now + 0.01,
        attachments: [],
        artifacts: [],
        cards: [],
        steps: [],
        trace: [],
        thinking: '',
        progress: { label: '思考中…', step_count: 0, elapsed_ms: 0 },
      };

      set((s) => ({
        sideConvIdByParent: { ...s.sideConvIdByParent, [parentKey]: sideConvId },
        sideMessagesByParent: {
          ...s.sideMessagesByParent,
          [parentKey]: [...(s.sideMessagesByParent[parentKey] || []), uMsg, aMsg],
        },
      }));

      try {
        const res = await xuyuAPI.sendMessage(ctx, {
          convId: sideConvId,
          text,
          attachments: [],
          ephemeral: true,
          parentConvId: get().activeConvId,
        });
        set((s) => ({
          sideMessagesByParent: {
            ...s.sideMessagesByParent,
            [parentKey]: (s.sideMessagesByParent[parentKey] || []).map((m) => {
              if (m.id === tempUserId) return { ...res.user_message, clientID: tempUserId };
              if (m.id === tempAsstId) return { ...res.assistant_message, clientID: tempAsstId };
              return m;
            }),
          },
        }));
        if (res.assistant_message.run_id) {
          startPollingRun(res.assistant_message.run_id, parentKey, res.assistant_message.id, true);
        }
        return true;
      } catch (e) {
        const msg = (e as Error).message;
        set((s) => ({
          sideMessagesByParent: {
            ...s.sideMessagesByParent,
            [parentKey]: (s.sideMessagesByParent[parentKey] || []).map((m) =>
              m.id === tempAsstId ? { ...m, status: 'error', error: msg } : m,
            ),
          },
        }));
        return false;
      }
    },

    clearSideChat: () => {
      const parentKey = get().activeConvId || '__new__';
      set((s) => {
        const nextIds = { ...s.sideConvIdByParent };
        delete nextIds[parentKey];
        const nextMsgs = { ...s.sideMessagesByParent };
        delete nextMsgs[parentKey];
        return { sideConvIdByParent: nextIds, sideMessagesByParent: nextMsgs };
      });
    },

    editAndResend: async (msgId, text) => {
      const convId = get().activeConvId;
      if (!convId || !text.trim()) return false;
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        const res = await xuyuAPI.editAndResend(ctx, convId, msgId, text.trim());
        const existing = get().messagesByConv[convId] || [];
        const cutIdx = existing.findIndex((m) => m.id === msgId);
        const prefix = cutIdx >= 0 ? existing.slice(0, cutIdx) : existing;
        set((s) => ({
          messagesByConv: {
            ...s.messagesByConv,
            [convId]: [...prefix, res.user_message, res.assistant_message],
          },
          conversations: s.conversations.map((c) =>
            c.id === convId ? { ...c, ...res.conversation, running: true } : c,
          ),
        }));
        if (res.assistant_message.run_id) {
          startPollingRun(res.assistant_message.run_id, convId, res.assistant_message.id, false);
        }
        return true;
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        return false;
      }
    },

    stopActiveRun: async (runId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        await xuyuAPI.stopRun(ctx, runId);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
      }
    },

    recallRun: async (runId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        const res = await xuyuAPI.recallRun(ctx, runId);
        stopPoll(runId);
        const convId = get().activeConvId;
        if (convId) {
          set((s) => ({
            messagesByConv: {
              ...s.messagesByConv,
              [convId]: (s.messagesByConv[convId] || []).filter(
                (m) => m.id !== res.user_msg_id && m.id !== res.asst_msg_id && m.run_id !== runId,
              ),
            },
          }));
        }
        return res.text ?? null;
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        return null;
      }
    },

    sendNowRun: async (runId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        await xuyuAPI.sendNowRun(ctx, runId);
        const convId = get().activeConvId;
        if (convId) await get().selectConversation(convId);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
      }
    },

    renameConversation: async (convId, title) => {
      const clean = title.trim();
      if (!clean) return;
      const ctx = useSettingsStore.getState().getAPICtx();
      set((s) => ({
        conversations: s.conversations.map((c) => (c.id === convId ? { ...c, title: clean } : c)),
      }));
      try {
        await xuyuAPI.renameConversation(ctx, convId, clean);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        void get().refreshConversations();
      }
    },

    togglePinConversation: async (convId) => {
      const conv = get().conversations.find((c) => c.id === convId);
      if (!conv) return;
      const nextPin = !conv.pinned;
      const ctx = useSettingsStore.getState().getAPICtx();
      set((s) => ({
        conversations: s.conversations.map((c) => (c.id === convId ? { ...c, pinned: nextPin } : c)),
      }));
      try {
        await xuyuAPI.setPinned(ctx, convId, nextPin);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        void get().refreshConversations();
      }
    },

    assignConversationProject: async (convId, projectId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      set((s) => ({
        conversations: s.conversations.map((c) =>
          c.id === convId ? { ...c, project_id: projectId } : c,
        ),
      }));
      try {
        await xuyuAPI.setProject(ctx, convId, projectId);
        void get().refreshProjects();
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        void get().refreshConversations();
      }
    },

    deleteConversation: async (convId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      for (const [rid, p] of activePolls) {
        if (p.convId === convId) stopPoll(rid);
      }
      set((s) => {
        const nextMsgs = { ...s.messagesByConv };
        delete nextMsgs[convId];
        return {
          conversations: s.conversations.filter((c) => c.id !== convId),
          messagesByConv: nextMsgs,
          activeConvId: s.activeConvId === convId ? null : s.activeConvId,
        };
      });
      try {
        await xuyuAPI.deleteConversation(ctx, convId);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        void get().refreshConversations();
      }
    },

    syncArtifactState: (artifactId, state) => {
      const patch = (msgs: ChatMessage[]) =>
        msgs.map((m) => ({
          ...m,
          artifacts: m.artifacts.map((a) => (a.id === artifactId ? { ...a, state } : a)),
          cards: m.cards.map((c) => (c.id === artifactId ? { ...c, state } : c)),
        }));
      const convId = get().activeConvId;
      set((s) => ({
        messagesByConv: convId
          ? {
              ...s.messagesByConv,
              [convId]: patch(s.messagesByConv[convId] || []),
            }
          : s.messagesByConv,
        accountArtifacts: s.accountArtifacts.map((a) =>
          a.id === artifactId ? { ...a, state } : a,
        ),
        previewTarget:
          s.previewTarget?.type === 'artifact-card' && s.previewTarget.card.id === artifactId
            ? { type: 'artifact-card', card: { ...s.previewTarget.card, state } }
            : s.previewTarget,
      }));

      const prevTimer = syncTimers.get(artifactId);
      if (prevTimer) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        const ctx = useSettingsStore.getState().getAPICtx();
        if (!ctx.token) return;
        xuyuAPI.syncArtifactState(ctx, artifactId, state).catch(() => {});
        syncTimers.delete(artifactId);
      }, 280);
      syncTimers.set(artifactId, timer);
    },

    submitArtifact: async (artifactId, state, summary) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      const convId = get().activeConvId;
      try {
        const res = await xuyuAPI.submitArtifact(ctx, artifactId, state, summary, convId);
        const targetConvId = res.conversation.id;
        set((s) => {
          const list = s.messagesByConv[targetConvId] || [];
          const patched = list.map((m) => ({
            ...m,
            artifacts: m.artifacts.map((a) =>
              a.id === artifactId ? { ...a, state, status: 'submitted' } : a,
            ),
            cards: m.cards.map((c) =>
              c.id === artifactId ? { ...c, state, status: 'submitted' } : c,
            ),
          }));
          return {
            activeConvId: targetConvId,
            messagesByConv: {
              ...s.messagesByConv,
              [targetConvId]: [...patched, res.assistant_message],
            },
            conversations: s.conversations.some((c) => c.id === targetConvId)
              ? s.conversations.map((c) =>
                  c.id === targetConvId ? { ...c, ...res.conversation, running: true } : c,
                )
              : [{ ...res.conversation, running: true }, ...s.conversations],
          };
        });
        if (res.assistant_message.run_id) {
          startPollingRun(res.assistant_message.run_id, targetConvId, res.assistant_message.id, false);
        }
        get().showToast('已提交并唤醒智能体继续处理', 'success');
      } catch (e) {
        set({ errorBanner: (e as Error).message });
      }
    },

    togglePinArtifact: async (artifactId, pinned, meta) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        if (pinned) {
          await xuyuAPI.promoteArtifact(ctx, artifactId, meta);
          get().showToast('已固定到常驻工件', 'success');
        } else {
          await xuyuAPI.unpromoteArtifact(ctx, artifactId);
          get().showToast('已取消固定', 'info');
        }
        await get().refreshAccountArtifacts();
        return true;
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        return false;
      }
    },

    updateAccountArtifact: async (artifactId, patch) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      try {
        const updated = await xuyuAPI.updateAccountArtifact(ctx, artifactId, patch);
        set((s) => ({
          accountArtifacts: s.accountArtifacts.map((a) => (a.id === artifactId ? updated : a)),
        }));
        get().showToast('工件信息已更新', 'success');
        return true;
      } catch (e) {
        get().showToast((e as Error).message, 'error');
        return false;
      }
    },

    deleteAccountArtifact: async (artifactId) => {
      const ctx = useSettingsStore.getState().getAPICtx();
      set((s) => ({
        accountArtifacts: s.accountArtifacts.filter((a) => a.id !== artifactId),
      }));
      try {
        await xuyuAPI.deleteAccountArtifact(ctx, artifactId);
      } catch (e) {
        set({ errorBanner: (e as Error).message });
        void get().refreshAccountArtifacts();
      }
    },
  };
});
