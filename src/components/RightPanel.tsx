import React, { useEffect, useState } from 'react';
import {
  ArrowUp,
  Download,
  Eye,
  File as FileIcon,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  getAuthenticatedBlobUrl,
  getWorkspaceBlobUrl,
  getWorkspaceText,
  saveBytesToDisk,
} from '../api/fileCache';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  displayFileTitle,
  isHTMLFile,
  isImageFile,
  isSVGFile,
  type JSONValue,
  type PreviewTarget,
  type RightPanelTab,
  type WorkspaceFileItem,
} from '../types/xuyu';
import { formatBytes } from '../utils/format';
import { CloudBrowserPane } from './CloudBrowserPane';
import { LiveDocReader } from './LiveDocReader';
import { MarkdownRenderer } from './MarkdownRenderer';
import { MessageBubble } from './MessageBubble';
import { SDUIRenderer } from './SDUIRenderer';
import { hasRunningSubagent, SubagentsPane } from './SubagentsPane';
import { WebArtifactFrame } from './WebArtifactFrame';

const FOLDER_LABEL: Record<string, string> = {
  outbox: '输出产物',
  scratch: '工作区文件',
  inbox: '上传文件',
};

const PreviewPane: React.FC<{ target: PreviewTarget | null }> = ({ target }) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const syncArtifactState = useChatStore((s) => s.syncArtifactState);
  const submitArtifact = useChatStore((s) => s.submitArtifact);

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setBlobUrl(null);
    setTextContent(null);
    setError(null);
    if (!target) return;

    let alive = true;
    if (target.type === 'artifact-file') {
      const f = target.file;
      if (isHTMLFile(f) || isSVGFile(f)) return;
      getAuthenticatedBlobUrl(baseURL, token, f.id, f.content_rev ?? 1, f.mime)
        .then((u) => alive && setBlobUrl(u))
        .catch((e) => alive && setError((e as Error).message));
    } else if (target.type === 'workspace-file') {
      const it = target.item;
      if (it.kind === 'image' || it.kind === 'pdf') {
        getWorkspaceBlobUrl(baseURL, token, target.convId, it.path, it.modified_at, it.mime)
          .then((u) => alive && setBlobUrl(u))
          .catch((e) => alive && setError((e as Error).message));
      } else {
        getWorkspaceText(baseURL, token, target.convId, it.path, it.modified_at)
          .then((t) => alive && setTextContent(t))
          .catch((e) => alive && setError((e as Error).message));
      }
    }
    return () => {
      alive = false;
    };
  }, [target, baseURL, token]);

  if (!target) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
        <Eye className="mb-2 h-6 w-6 opacity-40" />
        <p>点击对话中的工件、活文档、SDUI 卡片或工作区文件即可在此并排预览</p>
      </div>
    );
  }

  if (target.type === 'artifact-file') {
    const f = target.file;
    if (isHTMLFile(f) || isSVGFile(f)) {
      return (
        <div className="h-full p-2">
          <WebArtifactFrame file={f} inlineMode={false} fullHeight />
        </div>
      );
    }
    if (error) {
      return <div className="p-6 text-[13px]" style={{ color: 'var(--destructive)' }}>{error}</div>;
    }
    if (!blobUrl) {
      return (
        <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
          <Loader2 className="h-4 w-4 animate-spin" />
          加载中…
        </div>
      );
    }
    if (isImageFile(f)) {
      return (
        <div className="flex h-full items-center justify-center overflow-auto p-4">
          <img src={blobUrl} alt={displayFileTitle(f)} className="max-h-full max-w-full rounded-lg object-contain" />
        </div>
      );
    }
    if (f.kind === 'pdf') {
      return <iframe title={displayFileTitle(f)} src={blobUrl} className="h-full w-full border-0" />;
    }
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <FileIcon className="h-10 w-10 opacity-40" />
        <div className="text-[13.5px] font-medium" style={{ color: 'var(--ink)' }}>
          {displayFileTitle(f)}
        </div>
        <button
          type="button"
          onClick={async () => {
            const { bytes, contentType } = await xuyuAPI.downloadFileBytes({ baseURL, token }, f.id);
            await saveBytesToDisk(bytes, f.name, contentType);
          }}
          className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          <Download className="h-3.5 w-3.5" />
          保存到本地
        </button>
      </div>
    );
  }

  if (target.type === 'artifact-card') {
    const card = target.card;
    if (card.type === 'doc') {
      return <LiveDocReader card={card} />;
    }
    if (card.type === 'sdui' && card.ui) {
      return (
        <div className="flex h-full flex-col">
          <div className="border-b px-4 py-2.5 text-[13.5px] font-semibold" style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}>
            {card.title}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <SDUIRenderer
              artifactId={card.id}
              root={card.ui}
              state={(card.state as Record<string, JSONValue>) || {}}
              disabled={card.status === 'submitted' && card.mode === 'prompt'}
              onStateChange={(next) => syncArtifactState(card.id, next)}
              onSubmit={(st, summary) => void submitArtifact(card.id, st, summary)}
            />
          </div>
        </div>
      );
    }
    return (
      <div className="p-4 text-[13px]" style={{ color: 'var(--secondary-ink)' }}>
        {card.title}
      </div>
    );
  }

  // Workspace file preview
  const item = target.item;
  if (error) {
    return <div className="p-6 text-[13px]" style={{ color: 'var(--destructive)' }}>{error}</div>;
  }
  if (item.kind === 'image' && blobUrl) {
    return (
      <div className="flex h-full items-center justify-center overflow-auto p-4">
        <img src={blobUrl} alt={item.name} className="max-h-full max-w-full rounded-lg object-contain" />
      </div>
    );
  }
  if (item.kind === 'pdf' && blobUrl) {
    return <iframe title={item.name} src={blobUrl} className="h-full w-full border-0" />;
  }
  if (textContent !== null) {
    return (
      <div className="flex h-full flex-col">
        <div
          className="flex items-center justify-between border-b px-4 py-2 text-[12px]"
          style={{ borderColor: 'var(--hairline)' }}
        >
          <span className="truncate font-mono-code font-medium" style={{ color: 'var(--ink)' }}>
            {item.name}
          </span>
          <button
            type="button"
            onClick={async () => {
              const { bytes, contentType } = await xuyuAPI.downloadWorkspaceFileBytes(
                { baseURL, token },
                target.convId,
                item.path,
              );
              await saveBytesToDisk(bytes, item.name, contentType);
            }}
            className="flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <Download className="h-3.5 w-3.5" />
            保存
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4">
          {item.name.endsWith('.md') ? (
            <MarkdownRenderer content={textContent} />
          ) : (
            <pre
              className="m-0 font-mono-code text-[12px] leading-[1.6] whitespace-pre-wrap break-all"
              style={{ color: 'var(--ink)' }}
            >
              {textContent}
            </pre>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
      <Loader2 className="h-4 w-4 animate-spin" />
      读取文件…
    </div>
  );
};

const WorkspacePane: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const workspaceFilesByConv = useChatStore((s) => s.workspaceFilesByConv);
  const loadingWorkspace = useChatStore((s) => s.loadingWorkspace);
  const refreshWorkspaceFiles = useChatStore((s) => s.refreshWorkspaceFiles);
  const openPreview = useChatStore((s) => s.openPreview);
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);

  useEffect(() => {
    if (activeConvId) void refreshWorkspaceFiles(activeConvId);
  }, [activeConvId, refreshWorkspaceFiles]);

  if (!activeConvId) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
        开始对话后，这里会显示该会话的工作区文件
      </div>
    );
  }

  const items = workspaceFilesByConv[activeConvId] || [];
  const grouped = new Map<string, WorkspaceFileItem[]>();
  for (const it of items) {
    const arr = grouped.get(it.folder) || [];
    arr.push(it);
    grouped.set(it.folder, arr);
  }

  const handleSave = async (e: React.MouseEvent, item: WorkspaceFileItem) => {
    e.stopPropagation();
    const { bytes, contentType } = await xuyuAPI.downloadWorkspaceFileBytes(
      { baseURL, token },
      activeConvId,
      item.path,
    );
    await saveBytesToDisk(bytes, item.name, contentType);
  };

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center justify-between border-b px-3.5 py-2"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <span className="text-[12px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
          共 {items.length} 个文件
        </span>
        <button
          type="button"
          onClick={() => void refreshWorkspaceFiles(activeConvId)}
          className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--tertiary-ink)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loadingWorkspace ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {items.length === 0 ? (
          <div className="py-12 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            {loadingWorkspace ? '正在读取工作区…' : '当前会话还没有工作区文件'}
          </div>
        ) : (
          Array.from(grouped.entries()).map(([folder, list]) => (
            <div key={folder} className="mb-4">
              <div
                className="mb-1.5 px-2 text-[11px] font-medium uppercase tracking-wide"
                style={{ color: 'var(--tertiary-ink)' }}
              >
                {FOLDER_LABEL[folder] || folder}
              </div>
              <div className="space-y-1">
                {list.map((it) => (
                  <div
                    key={it.path}
                    onClick={() =>
                      openPreview({ type: 'workspace-file', convId: activeConvId, item: it })
                    }
                    className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-[var(--surface-subtle)]"
                  >
                    <FileIcon className="h-4 w-4 shrink-0 opacity-65" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px]" style={{ color: 'var(--ink)' }}>
                        {it.name}
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                        {formatBytes(it.size)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => void handleSave(e, it)}
                      className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded hover:bg-[var(--surface)]"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};

const SideChatPane: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const sideMessagesByParent = useChatStore((s) => s.sideMessagesByParent);
  const sendSideMessage = useChatStore((s) => s.sendSideMessage);
  const clearSideChat = useChatStore((s) => s.clearSideChat);
  const setDraftQuote = useChatStore((s) => s.setDraftQuote);

  const [input, setInput] = useState('');
  const parentKey = activeConvId || '__new__';
  const msgs = sideMessagesByParent[parentKey] || [];

  const handleSend = () => {
    if (!input.trim()) return;
    const txt = input;
    setInput('');
    void sendSideMessage(txt);
  };

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center justify-between border-b px-3.5 py-2 text-[12px]"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <span style={{ color: 'var(--secondary-ink)' }}>不写入主对话历史</span>
        {msgs.length > 0 && (
          <button
            type="button"
            onClick={clearSideChat}
            title="清空临时对话"
            className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--tertiary-ink)' }}
          >
            <Trash2 className="h-3 w-3" />
            清空
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {msgs.length === 0 ? (
          <div className="py-12 text-center text-[12.5px] leading-relaxed" style={{ color: 'var(--tertiary-ink)' }}>
            在这里随手提问、查概念或起草想法，<br />满意后可一键引用到主对话。
          </div>
        ) : (
          <div className="space-y-4">
            {msgs.map((m) => (
              <MessageBubble
                key={m.clientID || m.id}
                message={m}
                compact
                onQuote={(txt) => setDraftQuote(txt)}
              />
            ))}
          </div>
        )}
      </div>
      <div className="border-t p-2.5" style={{ borderColor: 'var(--hairline)' }}>
        <div
          className="flex items-end gap-1.5 rounded-xl border p-2"
          style={{
            backgroundColor: 'var(--bg)',
            borderColor: 'var(--hairline)',
          }}
        >
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="临时问一句…"
            className="max-h-28 min-h-[28px] flex-1 resize-none bg-transparent px-1 text-[13px] outline-none placeholder:text-[var(--tertiary-ink)]"
            style={{ color: 'var(--ink)' }}
          />
          <button
            type="button"
            disabled={!input.trim()}
            onClick={handleSend}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full disabled:opacity-30"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

export const RightPanel: React.FC = () => {
  const rightPanelOpen = useChatStore((s) => s.rightPanelOpen);
  const rightPanelTab = useChatStore((s) => s.rightPanelTab);
  const setRightPanelTab = useChatStore((s) => s.setRightPanelTab);
  const setRightPanelOpen = useChatStore((s) => s.setRightPanelOpen);
  const previewTarget = useChatStore((s) => s.previewTarget);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const messagesByConv = useChatStore((s) => s.messagesByConv);

  const [width, setWidth] = useState(500);

  if (!rightPanelOpen) return null;

  const activeMsgs = activeConvId ? messagesByConv[activeConvId] || [] : [];
  const subRunning = hasRunningSubagent(activeMsgs);

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(820, Math.max(340, startW + (startX - ev.clientX)));
      setWidth(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const tabs: { id: RightPanelTab; label: string; icon: React.ReactNode; dot?: boolean }[] = [
    { id: 'preview', label: '画布', icon: <Eye className="h-3.5 w-3.5" /> },
    { id: 'workspace', label: '文件', icon: <FolderOpen className="h-3.5 w-3.5" /> },
    { id: 'sidechat', label: '临时', icon: <MessageSquare className="h-3.5 w-3.5" /> },
    { id: 'subagents', label: '子代理', icon: <Users className="h-3.5 w-3.5" />, dot: subRunning },
    { id: 'browser', label: '浏览器', icon: <Globe className="h-3.5 w-3.5" /> },
  ];

  return (
    <aside
      className="relative flex h-full shrink-0 flex-col border-l"
      style={{
        width: `${width}px`,
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--hairline)',
      }}
    >
      {/* Resize handle */}
      <div
        onMouseDown={startResize}
        className="absolute top-0 bottom-0 -left-1 z-20 w-2 cursor-col-resize hover:bg-[var(--border-focus)]/30"
      />

      {/* Tab Bar */}
      <div
        className="flex h-10 shrink-0 items-center justify-between border-b px-1.5"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--sidebar)' }}
      >
        <div className="flex items-center gap-0.5 overflow-x-auto">
          {tabs.map((t) => {
            const active = rightPanelTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setRightPanelTab(t.id)}
                className="relative flex h-7 shrink-0 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--ink)' : 'var(--secondary-ink)',
                  boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.dot && (
                  <span
                    className="ml-0.5 h-1.5 w-1.5 rounded-full animate-pulse"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => setRightPanelOpen(false)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--tertiary-ink)' }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Content */}
      <div className="min-h-0 flex-1 overflow-hidden">
        {rightPanelTab === 'preview' && <PreviewPane target={previewTarget} />}
        {rightPanelTab === 'workspace' && <WorkspacePane />}
        {rightPanelTab === 'sidechat' && <SideChatPane />}
        {rightPanelTab === 'subagents' && <SubagentsPane />}
        {rightPanelTab === 'browser' && <CloudBrowserPane />}
      </div>
    </aside>
  );
};
