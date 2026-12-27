import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  File as FileIcon,
  Pencil,
  Send,
  Undo2,
  X,
} from 'lucide-react';
import { getAuthenticatedBlobUrl, saveBytesToDisk } from '../api/fileCache';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  displayFileTitle,
  effectiveTrace,
  isHTMLFile,
  isImageFile,
  isSVGFile,
  type ChatMessage,
  type FileAttachment,
} from '../types/xuyu';
import { formatBytes, formatElapsed, formatStatsSummary } from '../utils/format';
import { MarkdownRenderer } from './MarkdownRenderer';
import { Mascot } from './Mascot';
import { NativeCardView } from './NativeCardView';
import { TracePanel } from './TracePanel';
import { WebArtifactFrame } from './WebArtifactFrame';

const AuthImage: React.FC<{ file: FileAttachment; className?: string; onClick?: () => void }> = ({
  file,
  className = '',
  onClick,
}) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAuthenticatedBlobUrl(baseURL, token, file.id, file.content_rev ?? 1, file.mime)
      .then((u) => {
        if (alive) setUrl(u);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [baseURL, token, file.id, file.content_rev, file.mime]);

  if (!url) {
    return (
      <div
        className={`flex h-28 w-40 items-center justify-center rounded-xl border text-[11px] ${className}`}
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--hairline)',
          color: 'var(--tertiary-ink)',
        }}
      >
        加载图片…
      </div>
    );
  }

  return (
    <img
      src={url}
      alt={displayFileTitle(file)}
      onClick={onClick}
      className={`cursor-pointer rounded-xl border object-cover transition-opacity hover:opacity-95 ${className}`}
      style={{ borderColor: 'var(--hairline)' }}
    />
  );
};

const FileChip: React.FC<{ file: FileAttachment }> = ({ file }) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const openPreview = useChatStore((s) => s.openPreview);

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const { bytes, contentType } = await xuyuAPI.downloadFileBytes({ baseURL, token }, file.id);
      await saveBytesToDisk(bytes, file.name, contentType);
    } catch {
      // ignore
    }
  };

  return (
    <div
      onClick={() => openPreview({ type: 'artifact-file', file })}
      className="flex max-w-[260px] cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 transition-colors hover:bg-[var(--surface-subtle)]"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--hairline)',
      }}
    >
      <FileIcon className="h-4 w-4 shrink-0 opacity-70" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
          {displayFileTitle(file)}
        </div>
        <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
          {formatBytes(file.size)}
        </div>
      </div>
      <button
        type="button"
        onClick={handleSave}
        title="下载文件"
        className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-md hover:bg-[var(--sidebar-active)]"
        style={{ color: 'var(--secondary-ink)' }}
      >
        <Download className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};

interface MessageBubbleProps {
  message: ChatMessage;
  onRecallToInput?: (text: string) => void;
  compact?: boolean;
  onQuote?: (text: string) => void;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  onRecallToInput,
  compact = false,
  onQuote,
}) => {
  const editAndResend = useChatStore((s) => s.editAndResend);
  const recallRun = useChatStore((s) => s.recallRun);
  const sendNowRun = useChatStore((s) => s.sendNowRun);
  const openPreview = useChatStore((s) => s.openPreview);

  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);

  const handleCopy = () => {
    navigator.clipboard.writeText(message.content || '').catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  if (message.role === 'user') {
    const images = message.attachments.filter(isImageFile);
    const others = message.attachments.filter((f) => !isImageFile(f));

    return (
      <div className="group flex flex-col items-end animate-fade-up">
        {images.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-2">
            {images.map((f) => (
              <AuthImage
                key={f.id}
                file={f}
                className="max-h-52 max-w-[280px]"
                onClick={() => openPreview({ type: 'artifact-file', file: f })}
              />
            ))}
          </div>
        )}
        {others.length > 0 && (
          <div className="mb-2 flex flex-wrap justify-end gap-2">
            {others.map((f) => (
              <FileChip key={f.id} file={f} />
            ))}
          </div>
        )}

        {editing ? (
          <div className="w-full max-w-[640px] space-y-2">
            <textarea
              autoFocus
              rows={Math.min(8, Math.max(2, draft.split('\n').length + 1))}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  setEditing(false);
                  void editAndResend(message.id, draft);
                }
                if (e.key === 'Escape') {
                  setEditing(false);
                  setDraft(message.content);
                }
              }}
              className="w-full resize-none rounded-2xl border px-4 py-3 text-[14px] leading-relaxed outline-none focus:border-[var(--border-focus)]"
              style={{
                backgroundColor: 'var(--surface)',
                color: 'var(--ink)',
                borderColor: 'var(--border-focus)',
              }}
            />
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setDraft(message.content);
                }}
                className="flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12px]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
              >
                <X className="h-3 w-3" />
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  void editAndResend(message.id, draft);
                }}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                <Send className="h-3 w-3" />
                保存并重发
              </button>
            </div>
          </div>
        ) : (
          message.content && (
            <div
              className={`${compact ? 'max-w-[92%]' : 'max-w-[78%]'} rounded-2xl rounded-tr-md px-4 py-2.5 text-[14.5px] leading-[1.68] whitespace-pre-wrap break-words`}
              style={{
                backgroundColor: 'var(--user-bubble)',
                color: 'var(--ink)',
              }}
            >
              {message.content}
            </div>
          )
        )}

        {!editing && !compact && (
          <div className="mt-1 flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
            <button
              type="button"
              onClick={handleCopy}
              title="复制"
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
              style={{ color: copied ? 'var(--success)' : 'var(--tertiary-ink)' }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(message.content);
                setEditing(true);
              }}
              title="编辑并重发"
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--tertiary-ink)' }}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  // Assistant message
  const isActive = message.status === 'running' || message.status === 'queued';
  const isQueued = message.status === 'queued';
  const traceItems = effectiveTrace(message);
  const statsText = formatStatsSummary(message.stats);

  return (
    <div className="group flex flex-col animate-fade-up">
      {/* Live status row */}
      {isActive && (
        <div className="mb-2.5 flex flex-wrap items-center gap-2.5 text-[12.5px]">
          <Mascot size={18} active />
          <span style={{ color: 'var(--secondary-ink)' }}>
            {message.progress?.label || (isQueued ? '排队中…' : '正在思考…')}
          </span>
          {message.progress?.elapsed_ms ? (
            <span className="font-mono text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
              {formatElapsed(message.progress.elapsed_ms)}
            </span>
          ) : null}
          {isQueued && message.run_id && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void sendNowRun(message.run_id!)}
                className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
              >
                <Send className="h-3 w-3" />
                立即发送
              </button>
              <button
                type="button"
                onClick={async () => {
                  const text = await recallRun(message.run_id!);
                  if (text && onRecallToInput) onRecallToInput(text);
                }}
                className="flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-[var(--surface-subtle)]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
              >
                <Undo2 className="h-3 w-3" />
                撤回
              </button>
            </div>
          )}
        </div>
      )}

      {/* Trace */}
      {traceItems.length > 0 && <TracePanel items={traceItems} active={isActive} />}

      {/* Markdown body */}
      {message.content?.trim() && (
        <MarkdownRenderer content={message.content} />
      )}

      {/* Structured Native Cards */}
      {message.cards.length > 0 && (
        <div className="mt-2">
          {message.cards.map((card) => (
            <NativeCardView key={card.id} card={card} />
          ))}
        </div>
      )}

      {/* Artifacts (inline HTML/SVG + Images + Other files) */}
      {message.artifacts.length > 0 && (
        <div className="mt-2 space-y-2">
          {message.artifacts.map((art) => {
            if (isHTMLFile(art) || isSVGFile(art)) {
              return <WebArtifactFrame key={art.id} file={art} inlineMode />;
            }
            if (isImageFile(art)) {
              return (
                <AuthImage
                  key={art.id}
                  file={art}
                  className="max-h-96 max-w-full"
                  onClick={() => openPreview({ type: 'artifact-file', file: art })}
                />
              );
            }
            return <FileChip key={art.id} file={art} />;
          })}
        </div>
      )}

      {/* Error Notice */}
      {message.error && (
        <div
          className="mt-2.5 flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-[12.5px]"
          style={{
            backgroundColor: 'var(--destructive-soft)',
            color: 'var(--destructive)',
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span className="whitespace-pre-wrap">{message.error}</span>
        </div>
      )}

      {/* Footer Actions & Stats */}
      {!isActive && (message.content || statsText) && (
        <div className="mt-2 flex items-center gap-2 text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
          {message.content && (
            <button
              type="button"
              onClick={handleCopy}
              title="复制回答"
              className="flex h-6 w-6 items-center justify-center rounded-md opacity-60 transition-all hover:bg-[var(--surface-subtle)] hover:opacity-100"
              style={{ color: copied ? 'var(--success)' : 'var(--secondary-ink)' }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
          {onQuote && message.content && (
            <button
              type="button"
              onClick={() => onQuote(message.content)}
              className="rounded-md px-1.5 py-0.5 text-[11px] opacity-70 transition-all hover:bg-[var(--surface-subtle)] hover:opacity-100"
              style={{ color: 'var(--secondary-ink)' }}
            >
              引用到主对话
            </button>
          )}
          {message.status === 'stopped' && (
            <span className="rounded px-1.5 py-0.5 text-[10.5px]" style={{ backgroundColor: 'var(--surface-subtle)' }}>
              已停止
            </span>
          )}
          {statsText && <span className="font-mono text-[11px] opacity-80">{statsText}</span>}
        </div>
      )}
    </div>
  );
};
