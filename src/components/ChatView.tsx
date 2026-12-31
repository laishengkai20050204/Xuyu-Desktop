import React, { useEffect, useRef, useState } from 'react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { AlertCircle, ArrowDown, ChevronDown, Cloud, FolderOpen, Laptop, Loader2, Upload, X } from 'lucide-react';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { Composer } from './Composer';
import { Mascot } from './Mascot';
import { MediaMiniBar } from './MediaMiniBar';
import { MessageBubble } from './MessageBubble';
import { VoiceCallOverlay } from './VoiceCallOverlay';
import type { MediaCommand } from '../types/xuyu';

function dirBaseName(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, '');
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || p;
}

export const ChatView: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const messagesByConv = useChatStore((s) => s.messagesByConv);
  const loadingConvId = useChatStore((s) => s.loadingConvId);
  const errorBanner = useChatStore((s) => s.errorBanner);
  const clearError = useChatStore((s) => s.clearError);
  const jumpToMessageId = useChatStore((s) => s.jumpToMessageId);
  const setJumpToMessageId = useChatStore((s) => s.setJumpToMessageId);
  const model = useSettingsStore((s) => s.model);
  const models = useSettingsStore((s) => s.models);
  const user = useSettingsStore((s) => s.user);
  const draftExecutionMode = useChatStore((s) => s.draftExecutionMode);
  const setDraftExecutionMode = useChatStore((s) => s.setDraftExecutionMode);
  const draftLocalCwd = useChatStore((s) => s.draftLocalCwd);
  const setDraftLocalCwd = useChatStore((s) => s.setDraftLocalCwd);
  const recentLocalDirs = useChatStore((s) => s.recentLocalDirs);
  const localBridgeConnected = useChatStore((s) => s.localBridgeConnected);
  const localHomeDir = useChatStore((s) => s.localHomeDir);
  const addPendingPaths = useChatStore((s) => s.addPendingPaths);
  const conversations = useChatStore((s) => s.conversations);
  const activeConv = activeConvId ? conversations.find((c) => c.id === activeConvId) : undefined;
  const isLocalMode = activeConv
    ? activeConv.execution_mode === 'local'
    : draftExecutionMode === 'local';

  const [recalledDraft, setRecalledDraft] = useState<string | null>(null);
  const [appendDraft, setAppendDraft] = useState<string | null>(null);
  const [nativeDragging, setNativeDragging] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [dirMenuOpen, setDirMenuOpen] = useState(false);
  const [voiceCallOpen, setVoiceCallOpen] = useState(false);
  const [incomingMediaCmds, setIncomingMediaCmds] = useState<MediaCommand[]>([]);
  const dirMenuRef = useRef<HTMLDivElement | null>(null);

  // Native Tauri drag-and-drop (WebView2 swallows HTML5 drop events when dragDropEnabled is true)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let alive = true;
    let unlisten: (() => void) | undefined;

    getCurrentWindow()
      .onDragDropEvent((event) => {
        if (!alive) return;
        const p = event.payload;
        if (p.type === 'enter' || p.type === 'over') {
          setNativeDragging(true);
        } else if (p.type === 'leave') {
          setNativeDragging(false);
        } else if (p.type === 'drop') {
          setNativeDragging(false);
          if (p.paths && p.paths.length > 0) {
            void addPendingPaths(p.paths).then((inserted) => {
              if (inserted.length > 0) {
                setAppendDraft(inserted.join('\n'));
              }
            });
          }
        }
      })
      .then((fn) => {
        if (!alive) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      alive = false;
      if (unlisten) unlisten();
    };
  }, [addPendingPaths]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (dirMenuRef.current && !dirMenuRef.current.contains(e.target as Node)) {
        setDirMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  const handlePickLocalDir = async () => {
    setDirMenuOpen(false);
    if (!isTauriRuntime()) return;
    try {
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: '选择本地默认工作目录（可选）',
        defaultPath: draftLocalCwd || localHomeDir || undefined,
      });
      if (typeof picked === 'string' && picked.trim()) {
        setDraftLocalCwd(picked.trim());
      }
    } catch {
      // cancelled or unsupported
    }
  };

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldStickRef = useRef(true);

  const messages = activeConvId ? messagesByConv[activeConvId] || [] : [];
  const activeRunMsg = [...messages]
    .reverse()
    .find((m) => (m.status === 'running' || m.status === 'queued') && m.run_id);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickRef.current = dist < 140;
    setShowScrollBottom(dist > 260);
  };

  useEffect(() => {
    shouldStickRef.current = true;
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [activeConvId]);

  useEffect(() => {
    if (shouldStickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeRunMsg?.progress?.label, activeRunMsg?.trace.length]);

  useEffect(() => {
    if (!jumpToMessageId) return;
    const el = document.getElementById(`msg-${jumpToMessageId}`);
    if (el) {
      shouldStickRef.current = false;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.animate(
        [
          { outline: '2px solid transparent' },
          { outline: '2px solid var(--border-focus)' },
          { outline: '2px solid transparent' },
        ],
        { duration: 1400 },
      );
    }
    setJumpToMessageId(null);
  }, [jumpToMessageId, setJumpToMessageId]);

  const activeModelName = models.find((m) => m.id === model)?.label || model;

  return (
    <main className="relative flex min-w-0 flex-1 flex-col" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Built-in Streaming Media Player */}
      <MediaMiniBar
        incomingCommands={incomingMediaCmds}
        onCommandsConsumed={() => setIncomingMediaCmds([])}
      />

      {/* Error Banner */}
      {errorBanner && (
        <div className="mx-auto mt-3 w-full max-w-[820px] px-5">
          <div
            className="flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px]"
            style={{
              backgroundColor: 'var(--destructive-soft)',
              color: 'var(--destructive)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{errorBanner}</span>
            <button type="button" onClick={clearError} className="p-0.5 opacity-75 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Messages Viewport */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-5"
      >
        {loadingConvId && activeConvId === loadingConvId && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载对话…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center pb-12 text-center animate-fade-up">
            <Mascot size={52} className="mb-5" />
            <h2 className="font-serif-brand text-[32px] font-normal" style={{ color: 'var(--ink)' }}>
              絮语
            </h2>
            <p className="mt-2 max-w-[360px] text-[13.5px] leading-relaxed" style={{ color: 'var(--secondary-ink)' }}>
              极简多引擎 AI 智能体工作台 · 与你的 iOS 端实时云同步
            </p>
            {activeModelName && (
              <div
                className="mt-5 rounded-full border px-3 py-1 text-[11.5px]"
                style={{
                  borderColor: 'var(--hairline)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--secondary-ink)',
                }}
              >
                当前引擎：{activeModelName}
              </div>
            )}

            {/* Pre-conversation Cloud / Local Mode Switcher */}
            {!activeConvId && user?.tools_mode === 'full' && (
              <div className="mt-5 flex flex-col items-center gap-2.5">
                <div
                  className="inline-flex items-center rounded-full border p-1"
                  style={{
                    borderColor: 'var(--hairline)',
                    backgroundColor: 'var(--surface-subtle)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setDraftExecutionMode('cloud')}
                    className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-all"
                    style={{
                      backgroundColor: draftExecutionMode === 'cloud' ? 'var(--surface)' : 'transparent',
                      color: draftExecutionMode === 'cloud' ? 'var(--ink)' : 'var(--secondary-ink)',
                      boxShadow: draftExecutionMode === 'cloud' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                    }}
                  >
                    <Cloud className="h-3.5 w-3.5" />
                    <span>云端工作</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDraftExecutionMode('local')}
                    className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-all"
                    style={{
                      backgroundColor: draftExecutionMode === 'local' ? 'var(--surface)' : 'transparent',
                      color: draftExecutionMode === 'local' ? 'var(--ink)' : 'var(--secondary-ink)',
                      boxShadow: draftExecutionMode === 'local' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                    }}
                    title={localBridgeConnected ? '本机已在线，将直接在当前 Windows 电脑执行' : '正在连接本机桥接服务…'}
                  >
                    <Laptop className="h-3.5 w-3.5" />
                    <span>本地电脑</span>
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: localBridgeConnected ? 'var(--success)' : 'var(--tertiary-ink)',
                      }}
                    />
                  </button>
                </div>

                {draftExecutionMode === 'local' && (
                  <div className="relative flex items-center gap-1.5" ref={dirMenuRef}>
                    <button
                      type="button"
                      onClick={() => void handlePickLocalDir()}
                      className="flex h-7.5 items-center gap-1.5 rounded-full border px-3 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                      style={{
                        borderColor: 'var(--hairline)',
                        backgroundColor: 'var(--surface)',
                        color: draftLocalCwd ? 'var(--ink)' : 'var(--secondary-ink)',
                      }}
                      title={draftLocalCwd || localHomeDir || '默认使用用户主目录'}
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-75" />
                      <span className="max-w-[220px] truncate">
                        {draftLocalCwd ? dirBaseName(draftLocalCwd) : '默认主目录（可选）'}
                      </span>
                    </button>

                    {recentLocalDirs.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setDirMenuOpen((v) => !v)}
                        title="最近使用的目录"
                        className="flex h-7.5 w-7.5 items-center justify-center rounded-full border transition-colors hover:bg-[var(--surface-subtle)]"
                        style={{
                          borderColor: 'var(--hairline)',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--secondary-ink)',
                        }}
                      >
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {draftLocalCwd && (
                      <button
                        type="button"
                        onClick={() => setDraftLocalCwd('')}
                        title="清除目录（回到默认主目录）"
                        className="flex h-7.5 w-7.5 items-center justify-center rounded-full border transition-colors hover:bg-[var(--surface-subtle)]"
                        style={{
                          borderColor: 'var(--hairline)',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--tertiary-ink)',
                        }}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {dirMenuOpen && recentLocalDirs.length > 0 && (
                      <div
                        className="animate-modal-in absolute top-9 left-1/2 z-40 w-[280px] -translate-x-1/2 rounded-xl border p-1.5 text-left"
                        style={{
                          backgroundColor: 'var(--surface)',
                          borderColor: 'var(--hairline)',
                          boxShadow: 'var(--shadow-lg)',
                        }}
                      >
                        <div className="px-2 py-1 text-[10.5px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                          最近目录
                        </div>
                        {recentLocalDirs.map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => {
                              setDraftLocalCwd(dir);
                              setDirMenuOpen(false);
                            }}
                            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-[var(--surface-subtle)]"
                            style={{ color: 'var(--ink)' }}
                            title={dir}
                          >
                            <FolderOpen className="h-3.5 w-3.5 shrink-0 opacity-60" />
                            <span className="truncate">{dir}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {draftExecutionMode === 'local' && (
                  <p className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                    {localBridgeConnected
                      ? '本机已连接 · AI 将直接在你的电脑上执行命令与读写文件'
                      : '本机连接中… 请确认网络正常并已登录完整权限账号'}
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[820px] flex-col gap-6 py-7">
            {messages.map((msg) => (
              <div key={msg.clientID || msg.id} id={`msg-${msg.id}`} className="rounded-xl">
                <MessageBubble
                  message={msg}
                  onRecallToInput={(txt) => setRecalledDraft(txt)}
                />
              </div>
            ))}
            <div ref={bottomRef} className="h-2" />
          </div>
        )}
      </div>

      {/* Scroll to Bottom Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => {
            shouldStickRef.current = true;
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
          className="absolute bottom-[128px] left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border transition-all hover:scale-105"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--hairline)',
            color: 'var(--ink)',
            boxShadow: 'var(--shadow)',
          }}
          title="回到底部"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      {/* Native Tauri Drag-and-Drop Overlay */}
      {nativeDragging && (
        <div
          className="pointer-events-none absolute inset-3 z-50 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed backdrop-blur-[2px]"
          style={{
            backgroundColor: 'var(--card-glass)',
            borderColor: 'var(--accent)',
            color: 'var(--ink)',
          }}
        >
          <Upload className="h-7 w-7 opacity-85" />
          <div className="text-[14.5px] font-medium">
            {isLocalMode ? '松开以引用本机文件或文件夹' : '松开以添加文件到对话'}
          </div>
          <div className="text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
            {isLocalMode
              ? '本地模式直接按路径引用，无需上传（小图片将同步供视觉识别）'
              : '支持单文件最大 500 MB'}
          </div>
        </div>
      )}

      {/* Bottom Floating Composer */}
      <Composer
        externalDraft={recalledDraft}
        onExternalDraftConsumed={() => setRecalledDraft(null)}
        externalAppend={appendDraft}
        onExternalAppendConsumed={() => setAppendDraft(null)}
        activeRunId={activeRunMsg?.run_id || null}
        onOpenVoiceCall={() => setVoiceCallOpen(true)}
      />

      {voiceCallOpen && (
        <VoiceCallOverlay
          onClose={() => setVoiceCallOpen(false)}
          onMediaCommands={(cmds) => setIncomingMediaCmds(cmds)}
        />
      )}
    </main>
  );
};
