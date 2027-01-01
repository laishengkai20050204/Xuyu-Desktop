import React, { useEffect, useMemo, useRef, useState } from 'react';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import {
  ArrowUp,
  AudioLines,
  Brain,
  ChevronDown,
  File as FileIcon,
  Folder,
  Laptop,
  Layers,
  Loader2,
  Mic,
  Paperclip,
  Sparkles,
  Square,
  X,
  Zap,
} from 'lucide-react';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { ThinkingEffort } from '../types/xuyu';
import { FullDuplexMicStreamer, VoiceWSClient } from '../utils/voiceEngine';
import { formatBytes } from '../utils/format';

interface ComposerProps {
  externalDraft?: string | null;
  onExternalDraftConsumed?: () => void;
  externalAppend?: string | null;
  onExternalAppendConsumed?: () => void;
  activeRunId?: string | null;
  onOpenVoiceCall?: () => void;
}

const EFFORTS: { id: ThinkingEffort; label: string; icon: React.ReactNode }[] = [
  { id: 'low', label: '快速', icon: <Zap className="h-3 w-3" /> },
  { id: 'medium', label: '标准', icon: <Sparkles className="h-3 w-3" /> },
  { id: 'high', label: '深度', icon: <Brain className="h-3 w-3" /> },
];

export const Composer: React.FC<ComposerProps> = ({
  externalDraft,
  onExternalDraftConsumed,
  externalAppend,
  onExternalAppendConsumed,
  activeRunId,
  onOpenVoiceCall,
}) => {
  const models = useSettingsStore((s) => s.models);
  const model = useSettingsStore((s) => s.model);
  const setModel = useSettingsStore((s) => s.setModel);
  const effort = useSettingsStore((s) => s.effort);
  const setEffort = useSettingsStore((s) => s.setEffort);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const pendingUploads = useChatStore((s) => s.pendingUploads);
  const pendingLocalRefs = useChatStore((s) => s.pendingLocalRefs);
  const addPendingFiles = useChatStore((s) => s.addPendingFiles);
  const addPendingPaths = useChatStore((s) => s.addPendingPaths);
  const removePendingUpload = useChatStore((s) => s.removePendingUpload);
  const removePendingLocalRef = useChatStore((s) => s.removePendingLocalRef);
  const openPreview = useChatStore((s) => s.openPreview);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const conversations = useChatStore((s) => s.conversations);
  const draftExecutionMode = useChatStore((s) => s.draftExecutionMode);
  const draftLocalCwd = useChatStore((s) => s.draftLocalCwd);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const stopActiveRun = useChatStore((s) => s.stopActiveRun);
  const draftQuote = useChatStore((s) => s.draftQuote);
  const setDraftQuote = useChatStore((s) => s.setDraftQuote);
  const accountArtifacts = useChatStore((s) => s.accountArtifacts);
  const referencedArtifactIds = useChatStore((s) => s.referencedArtifactIds);
  const toggleReferencedArtifact = useChatStore((s) => s.toggleReferencedArtifact);
  const removeReferencedArtifact = useChatStore((s) => s.removeReferencedArtifact);
  const showToast = useChatStore((s) => s.showToast);

  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [artifactOpen, setArtifactOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Unified WebSocket dictation state (mode: "dictate")
  const [recording, setRecording] = useState(false);
  const [recSec, setRecSec] = useState(0);
  const [transcribing, setTranscribing] = useState(false);
  const micRef = useRef<FullDuplexMicStreamer | null>(null);
  const dictateWSRef = useRef<VoiceWSClient | null>(null);
  const dictateBaseTextRef = useRef('');
  const dictatePartialRef = useRef('');
  const dictateTimerRef = useRef<number | null>(null);
  const recTimerRef = useRef<number | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const artMenuRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (externalDraft) {
      setText(externalDraft);
      onExternalDraftConsumed?.();
      textareaRef.current?.focus();
    }
  }, [externalDraft, onExternalDraftConsumed]);

  useEffect(() => {
    if (externalAppend) {
      setText((prev) => (prev.trim() ? `${prev}\n${externalAppend}` : externalAppend));
      onExternalAppendConsumed?.();
      textareaRef.current?.focus();
    }
  }, [externalAppend, onExternalAppendConsumed]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setModelOpen(false);
      }
      if (artMenuRef.current && !artMenuRef.current.contains(e.target as Node)) {
        setArtifactOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (dictateTimerRef.current) window.clearTimeout(dictateTimerRef.current);
      micRef.current?.destroy();
      dictateWSRef.current?.close();
    };
  }, []);

  const groupedModels = useMemo(() => {
    const map = new Map<string, typeof models>();
    for (const m of models) {
      const g = m.group || '模型';
      const arr = map.get(g) || [];
      arr.push(m);
      map.set(g, arr);
    }
    return Array.from(map.entries());
  }, [models]);

  const currentModelLabel = useMemo(() => {
    return models.find((m) => m.id === model)?.label || model || '选择模型';
  }, [models, model]);

  const referencedArtifacts = useMemo(
    () => accountArtifacts.filter((a) => referencedArtifactIds.includes(a.id)),
    [accountArtifacts, referencedArtifactIds],
  );

  const activeConv = activeConvId ? conversations.find((c) => c.id === activeConvId) : undefined;
  const isLocalMode = activeConv
    ? activeConv.execution_mode === 'local'
    : draftExecutionMode === 'local';
  const localCwdForPreview = activeConv ? activeConv.local_cwd || '' : draftLocalCwd || '';

  const hasUploading = pendingUploads.some((u) => u.status === 'uploading');
  const hasReadyFiles = pendingUploads.some((u) => u.status === 'ready');
  const hasLocalRefs = pendingLocalRefs.length > 0;
  const canSend =
    !sending &&
    !hasUploading &&
    !recording &&
    (text.trim().length > 0 || hasReadyFiles || hasLocalRefs || draftQuote.trim().length > 0);

  const handleSend = async () => {
    if (!canSend) return;
    const toSend = text;
    setText('');
    setSending(true);
    try {
      const ok = await sendMessage(toSend);
      if (!ok) setText(toSend);
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const cleanupDictation = () => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (dictateTimerRef.current) {
      window.clearTimeout(dictateTimerRef.current);
      dictateTimerRef.current = null;
    }
    micRef.current?.destroy();
    micRef.current = null;
    dictateWSRef.current?.close();
    dictateWSRef.current = null;
  };

  const finalizeDictationText = (raw: string) => {
    cleanupDictation();
    setRecording(false);
    setRecSec(0);
    setTranscribing(false);
    const base = dictateBaseTextRef.current;
    const cleaned = (raw || dictatePartialRef.current || '').trim();
    dictatePartialRef.current = '';
    if (cleaned) {
      setText(base ? `${base} ${cleaned}` : cleaned);
      textareaRef.current?.focus();
    } else {
      setText(base);
      showToast('未识别到有效语音内容', 'info');
    }
  };

  const handleToggleRecord = async () => {
    if (transcribing) return;
    if (recording) {
      if (recTimerRef.current) {
        window.clearInterval(recTimerRef.current);
        recTimerRef.current = null;
      }
      micRef.current?.destroy();
      micRef.current = null;
      setRecording(false);
      setRecSec(0);
      setTranscribing(true);
      dictateWSRef.current?.sendCommit();
      dictateTimerRef.current = window.setTimeout(() => {
        finalizeDictationText(dictatePartialRef.current);
      }, 6000);
      return;
    }

    const ctx = getAPICtx();
    dictateBaseTextRef.current = text.trim();
    dictatePartialRef.current = '';
    const ws = new VoiceWSClient((ev) => {
      if (ev.type === 'user_partial' && ev.text) {
        dictatePartialRef.current = ev.text;
        const base = dictateBaseTextRef.current;
        setText(base ? `${base} ${ev.text}` : ev.text);
      } else if (ev.type === 'dictate_final') {
        finalizeDictationText(ev.text);
      } else if (ev.type === 'error') {
        showToast(ev.message, 'error');
        finalizeDictationText(dictatePartialRef.current);
      } else if (ev.type === 'closed') {
        if (dictateTimerRef.current) {
          finalizeDictationText(dictatePartialRef.current);
        }
      }
    });
    ws.connect(ctx.baseURL, ctx.token);
    ws.sendConfig({ mode: 'dictate', client_device: 'Desktop' });

    const mic = new FullDuplexMicStreamer({
      onPCMFrame: (buf) => ws.sendPCM(buf),
    });
    try {
      await mic.start();
      dictateWSRef.current = ws;
      micRef.current = mic;
      setRecSec(0);
      setRecording(true);
      recTimerRef.current = window.setInterval(() => setRecSec((s) => s + 1), 1000);
    } catch (e) {
      ws.close();
      showToast(`无法开启麦克风：${(e as Error).message}`, 'error');
    }
  };

  const handleCancelRecord = () => {
    dictateWSRef.current?.sendCancel();
    cleanupDictation();
    setText(dictateBaseTextRef.current);
    dictatePartialRef.current = '';
    setRecording(false);
    setRecSec(0);
    setTranscribing(false);
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'file') {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) void addPendingFiles(files);
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) void addPendingFiles(files);
  };

  return (
    <div
      className="relative mx-auto w-full max-w-[820px] px-5 pb-4 pt-2"
      onDragEnter={handleDragEnter}
      onDragOver={(e) => {
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragging && (
        <div
          className="pointer-events-none absolute inset-x-5 inset-y-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed text-[13.5px] font-medium"
          style={{
            backgroundColor: 'var(--card-glass)',
            borderColor: 'var(--accent)',
            color: 'var(--ink)',
          }}
        >
          松开以上传文件或图片
        </div>
      )}

      {draftQuote && (
        <div
          className="mb-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-[12px]"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--hairline)',
            color: 'var(--secondary-ink)',
          }}
        >
          <span className="line-clamp-2 flex-1">引用：{draftQuote}</span>
          <button
            type="button"
            onClick={() => setDraftQuote('')}
            className="shrink-0 opacity-60 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div
        className="glass-card rounded-2xl transition-colors focus-within:border-[var(--border-focus)]"
        style={{ backgroundColor: 'var(--surface)' }}
      >
        {/* Referenced Artifacts + Local Refs + Pending Uploads */}
        {(pendingUploads.length > 0 || pendingLocalRefs.length > 0 || referencedArtifacts.length > 0) && (
          <div className="flex flex-wrap gap-2 px-3.5 pt-3">
            {pendingLocalRefs.map((ref) => (
              <div
                key={ref.id}
                onClick={() =>
                  openPreview({
                    type: 'local-file',
                    path: ref.path,
                    defaultCwd: localCwdForPreview,
                    title: ref.name,
                  })
                }
                title={`点击预览本机文件：${ref.path}`}
                className="flex cursor-pointer items-center gap-2 rounded-lg border px-2 py-1 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--hairline)',
                }}
              >
                {ref.isDir ? (
                  <Folder className="h-3.5 w-3.5 shrink-0 opacity-75" />
                ) : (
                  <Laptop className="h-3.5 w-3.5 shrink-0 opacity-75" />
                )}
                <div className="max-w-[160px]">
                  <div className="truncate font-medium" style={{ color: 'var(--ink)' }}>
                    {ref.name}
                  </div>
                  <div className="text-[10px]" style={{ color: 'var(--tertiary-ink)' }}>
                    {ref.isDir ? '本机文件夹' : `本机引用 · ${formatBytes(ref.size)}`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    removePendingLocalRef(ref.id);
                  }}
                  className="rounded p-0.5 hover:bg-[var(--surface)]"
                  style={{ color: 'var(--tertiary-ink)' }}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            {referencedArtifacts.map((art) => (
              <div
                key={art.id}
                className="flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--hairline)',
                  color: 'var(--ink)',
                }}
              >
                <Layers className="h-3 w-3 opacity-75" />
                <span className="max-w-[140px] truncate font-medium">{art.title}</span>
                <button
                  type="button"
                  onClick={() => removeReferencedArtifact(art.id)}
                  className="opacity-60 hover:opacity-100"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
            {pendingUploads.map((u) => {
              const pct = Math.round(Math.min(1, Math.max(0, u.progress ?? 0)) * 100);
              const speedLabel =
                u.speedBps && u.speedBps > 0 ? ` · ${formatBytes(u.speedBps)}/s` : '';
              return (
                <div
                  key={u.id}
                  title={u.status === 'failed' ? u.error || '上传失败' : u.filename}
                  className="relative flex items-center gap-2 overflow-hidden rounded-lg border px-2 py-1 text-[12px]"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    borderColor: u.status === 'failed' ? 'var(--destructive)' : 'var(--hairline)',
                  }}
                >
                  {u.isImage && u.previewUrl ? (
                    <img src={u.previewUrl} alt="" className="h-6 w-6 rounded object-cover" />
                  ) : (
                    <FileIcon className="h-3.5 w-3.5 opacity-60" />
                  )}
                  <div className="max-w-[160px]">
                    <div className="truncate font-medium" style={{ color: 'var(--ink)' }}>
                      {u.filename}
                    </div>
                    <div className="font-mono text-[10px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {u.status === 'uploading'
                        ? pct > 0
                          ? `上传中 ${pct}%${speedLabel}`
                          : '上传中…'
                        : u.status === 'failed'
                          ? u.error || '失败'
                          : formatBytes(u.size)}
                    </div>
                  </div>
                  {u.status === 'uploading' ? (
                    <Loader2 className="h-3 w-3 shrink-0 animate-spin opacity-60" />
                  ) : (
                    <button
                      type="button"
                      onClick={() => removePendingUpload(u.id)}
                      className="rounded p-0.5 hover:bg-[var(--surface)]"
                      style={{ color: 'var(--tertiary-ink)' }}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  {u.status === 'uploading' && (
                    <div
                      className="absolute inset-x-0 bottom-0 h-[2px]"
                      style={{ backgroundColor: 'var(--hairline)' }}
                    >
                      <div
                        className="h-full transition-[width] duration-150"
                        style={{
                          width: `${Math.max(4, pct)}%`,
                          backgroundColor: 'var(--accent)',
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Recording Indicator Bar OR Textarea */}
        {recording ? (
          <div className="flex h-[54px] items-center justify-between px-4">
            <div className="flex items-center gap-2.5 text-[13px]" style={{ color: 'var(--ink)' }}>
              <span className="h-2.5 w-2.5 rounded-full animate-pulse" style={{ backgroundColor: 'var(--destructive)' }} />
              <span>正在录音… {recSec}s</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCancelRecord}
                className="rounded-lg border px-2.5 py-1 text-[12px]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleToggleRecord()}
                className="rounded-lg px-3 py-1 text-[12px] font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                完成并转写
              </button>
            </div>
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              transcribing
                ? '正在识别语音…'
                : isLocalMode
                  ? '发消息给本地模式…（拖入或点曲别针直接引用本机文件，无需上传）'
                  : '给絮语发消息…（Enter 发送，Shift+Enter 换行，支持粘贴图片与拖拽文件）'
            }
            className="max-h-[220px] min-h-[46px] w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-[14.5px] leading-[1.6] outline-none placeholder:text-[var(--tertiary-ink)]"
            style={{ color: 'var(--ink)' }}
          />
        )}

        {/* Bottom Toolbar */}
        <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5 pt-0.5">
          <div className="flex min-w-0 items-center gap-1">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length > 0) void addPendingFiles(files);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              onClick={async () => {
                if (isLocalMode && isTauriRuntime()) {
                  try {
                    const picked = await openDialog({
                      multiple: true,
                      title: '引用本机文件（无需上传）',
                    });
                    if (Array.isArray(picked) && picked.length > 0) {
                      void addPendingPaths(picked);
                    } else if (typeof picked === 'string' && picked) {
                      void addPendingPaths([picked]);
                    }
                  } catch {
                    // cancelled
                  }
                  return;
                }
                fileInputRef.current?.click();
              }}
              title={isLocalMode && isTauriRuntime() ? '引用本机文件（无需上传）' : '上传文件或图片'}
              className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--secondary-ink)' }}
            >
              <Paperclip className="h-4 w-4" />
            </button>

            <button
              type="button"
              disabled={transcribing}
              onClick={() => void handleToggleRecord()}
              title={recording ? '停止录音并转写' : '语音输入'}
              className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
              style={{ color: recording ? 'var(--destructive)' : 'var(--secondary-ink)' }}
            >
              {transcribing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            {onOpenVoiceCall && (
              <button
                type="button"
                disabled={recording || transcribing}
                onClick={onOpenVoiceCall}
                title="实时语音对话"
                className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                style={{ color: 'var(--secondary-ink)' }}
              >
                <AudioLines className="h-4 w-4" />
              </button>
            )}

            {/* Referenced Account Artifacts Picker */}
            {accountArtifacts.length > 0 && (
              <div className="relative" ref={artMenuRef}>
                <button
                  type="button"
                  onClick={() => setArtifactOpen((v) => !v)}
                  title="引用常驻工件"
                  className="flex h-7.5 w-7.5 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{
                    color: referencedArtifactIds.length > 0 ? 'var(--ink)' : 'var(--secondary-ink)',
                    backgroundColor: referencedArtifactIds.length > 0 ? 'var(--surface-subtle)' : undefined,
                  }}
                >
                  <Layers className="h-4 w-4" />
                </button>
                {artifactOpen && (
                  <div
                    className="animate-modal-in absolute bottom-9 left-0 z-50 max-h-[260px] w-[240px] overflow-y-auto rounded-xl border p-1.5"
                    style={{
                      backgroundColor: 'var(--surface)',
                      borderColor: 'var(--hairline)',
                      boxShadow: 'var(--shadow-lg)',
                    }}
                  >
                    <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                      引用常驻工件
                    </div>
                    {accountArtifacts.map((art) => {
                      const active = referencedArtifactIds.includes(art.id);
                      return (
                        <button
                          key={art.id}
                          type="button"
                          onClick={() => toggleReferencedArtifact(art.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--surface-subtle)]"
                          style={{
                            backgroundColor: active ? 'var(--sidebar-active)' : undefined,
                            color: 'var(--ink)',
                          }}
                        >
                          <span className="truncate">{art.title}</span>
                          {active && (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--accent)' }} />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Model Picker */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setModelOpen((v) => !v)}
                className="flex h-7.5 max-w-[200px] items-center gap-1 rounded-lg px-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--ink)' }}
              >
                <span className="truncate">{currentModelLabel}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
              </button>

              {modelOpen && (
                <div
                  className="animate-modal-in absolute bottom-9 left-0 z-50 max-h-[320px] w-[260px] overflow-y-auto rounded-xl border p-1.5"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--hairline)',
                    boxShadow: 'var(--shadow-lg)',
                  }}
                >
                  {groupedModels.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[12px]" style={{ color: 'var(--tertiary-ink)' }}>
                      暂无可用模型
                    </div>
                  ) : (
                    groupedModels.map(([group, items]) => (
                      <div key={group} className="mb-1.5 last:mb-0">
                        <div
                          className="px-2.5 py-1 text-[10.5px] font-medium uppercase tracking-wider"
                          style={{ color: 'var(--tertiary-ink)' }}
                        >
                          {group}
                        </div>
                        {items.map((m) => {
                          const selected = m.id === model;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setModel(m.id);
                                setModelOpen(false);
                              }}
                              className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-[var(--surface-subtle)]"
                              style={{
                                backgroundColor: selected ? 'var(--sidebar-active)' : undefined,
                                color: 'var(--ink)',
                              }}
                            >
                              <span className="truncate">{m.label}</span>
                              {selected && (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full"
                                  style={{ backgroundColor: 'var(--accent)' }}
                                />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Effort Pill */}
            <div
              className="hidden sm:flex items-center rounded-lg p-0.5"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
            >
              {EFFORTS.map((ef) => {
                const active = effort === ef.id;
                return (
                  <button
                    key={ef.id}
                    type="button"
                    onClick={() => setEffort(ef.id)}
                    className="flex h-6.5 items-center gap-1 rounded-md px-2 text-[11.5px] font-medium transition-all"
                    style={{
                      backgroundColor: active ? 'var(--surface)' : 'transparent',
                      color: active ? 'var(--ink)' : 'var(--tertiary-ink)',
                      boxShadow: active ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    {ef.icon}
                    <span>{ef.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Send / Stop */}
          <div className="flex items-center gap-1.5">
            {activeRunId && !text.trim() && !hasReadyFiles ? (
              <button
                type="button"
                onClick={() => void stopActiveRun(activeRunId)}
                title="停止生成"
                className="flex h-8 w-8 items-center justify-center rounded-full transition-transform active:scale-95"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                }}
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!canSend}
                onClick={() => void handleSend()}
                title="发送 (Enter)"
                className="flex h-8 w-8 items-center justify-center rounded-full transition-all active:scale-95 disabled:opacity-30"
                style={{
                  backgroundColor: 'var(--accent)',
                  color: 'var(--on-accent)',
                }}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.2]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
