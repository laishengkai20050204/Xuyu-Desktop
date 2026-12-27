import React, { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import hljs from 'highlight.js';
import {
  ArrowUp,
  Check,
  Code2,
  Copy,
  CornerLeftUp,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  Folder,
  FolderOpen,
  Loader2,
  MessageSquare,
  RefreshCw,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  getAuthenticatedBlobUrl,
  getAuthenticatedText,
  getWorkspaceBlobUrl,
  getWorkspaceText,
  saveBytesToDisk,
} from '../api/fileCache';
import { isTauriRuntime } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  displayFileTitle,
  isHTMLFile,
  isImageFile,
  isSVGFile,
  type FileAttachment,
  type JSONValue,
  type PreviewTarget,
  type RightPanelTab,
  type WorkspaceFileItem,
} from '../types/xuyu';
import { formatBytes } from '../utils/format';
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

interface LocalDirEntryDTO {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  modified_at: number;
  kind: string;
}

interface LocalDirListingDTO {
  path: string;
  parent: string | null;
  entries: LocalDirEntryDTO[];
}

interface LocalFilePreviewDTO {
  path: string;
  name: string;
  exists: boolean;
  is_dir: boolean;
  size: number;
  mime: string;
  kind: string;
  language: string;
  text: string | null;
  truncated: boolean;
  data_base64: string | null;
  entries: LocalDirEntryDTO[] | null;
}

const TEXT_ARTIFACT_EXT_RE =
  /\.(md|markdown|mdx|txt|json|csv|tsv|py|js|jsx|mjs|cjs|ts|tsx|rs|go|java|kt|c|cpp|h|hpp|cs|css|scss|less|yaml|yml|toml|sh|bash|ps1|bat|cmd|sql|log|ini|cfg|conf|xml)$/i;

function isTextArtifact(file: FileAttachment): boolean {
  const mime = (file.mime || '').toLowerCase();
  if (mime.startsWith('text/') || mime === 'application/json' || mime === 'application/xml') {
    return true;
  }
  return TEXT_ARTIFACT_EXT_RE.test(file.name || '');
}

function inferHighlightLang(name: string): string {
  const lower = (name || '').toLowerCase();
  if (/\.tsx?$/.test(lower)) return 'typescript';
  if (/\.(m|c)?jsx?$/.test(lower)) return 'javascript';
  if (/\.pyw?$/.test(lower)) return 'python';
  if (/\.rs$/.test(lower)) return 'rust';
  if (/\.go$/.test(lower)) return 'go';
  if (/\.java$/.test(lower)) return 'java';
  if (/\.kt$/.test(lower)) return 'kotlin';
  if (/\.(c|h)$/.test(lower)) return 'c';
  if (/\.(cpp|cc|cxx|hpp)$/.test(lower)) return 'cpp';
  if (/\.cs$/.test(lower)) return 'csharp';
  if (/\.css$/.test(lower)) return 'css';
  if (/\.scss$/.test(lower)) return 'scss';
  if (/\.json$/.test(lower)) return 'json';
  if (/\.ya?ml$/.test(lower)) return 'yaml';
  if (/\.xml$/.test(lower)) return 'xml';
  if (/\.sql$/.test(lower)) return 'sql';
  if (/\.(sh|bash|zsh)$/.test(lower)) return 'bash';
  if (/\.ps1$/.test(lower)) return 'powershell';
  if (/\.(toml|ini|cfg|conf)$/.test(lower)) return 'ini';
  if (/\.(md|markdown)$/.test(lower)) return 'markdown';
  return '';
}

function base64ToUint8Array(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function wrapLocalHtmlPreview(raw: string, isSvg: boolean, theme: 'light' | 'dark'): string {
  const themeStyle = `<style>:root{color-scheme:${theme};}html,body{background:${theme === 'dark' ? '#0C0C0E' : '#FFFFFF'};color:${theme === 'dark' ? '#F2F2F0' : '#111113'};${isSvg ? 'margin:0;padding:12px;display:flex;align-items:center;justify-content:center;min-height:100vh;box-sizing:border-box;' : ''}}${isSvg ? 'svg{max-width:100%;height:auto;}' : ''}</style>`;
  if (isSvg) {
    return `<!doctype html><html><head><meta charset="utf-8">${themeStyle}</head><body>${raw}</body></html>`;
  }
  if (/<head[^>]*>/i.test(raw)) {
    return raw.replace(/<head[^>]*>/i, (m) => `${m}${themeStyle}`);
  }
  if (/<html[^>]*>/i.test(raw)) {
    return raw.replace(/<html[^>]*>/i, (m) => `${m}<head><meta charset="utf-8">${themeStyle}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${themeStyle}</head><body>${raw}</body></html>`;
}

const HighlightedCodeView: React.FC<{ text: string; language?: string }> = ({ text, language }) => {
  const highlighted = useMemo(() => {
    if (!language || text.length > 150_000) return null;
    try {
      if (!hljs.getLanguage(language)) return null;
      return hljs.highlight(text, { language }).value;
    } catch {
      return null;
    }
  }, [text, language]);

  if (highlighted !== null) {
    return (
      <pre
        className="m-0 font-mono-code text-[12px] leading-[1.62] whitespace-pre-wrap break-words"
        style={{ color: 'var(--ink)' }}
      >
        <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
      </pre>
    );
  }
  return (
    <pre
      className="m-0 font-mono-code text-[12px] leading-[1.62] whitespace-pre-wrap break-words"
      style={{ color: 'var(--ink)' }}
    >
      {text}
    </pre>
  );
};

const LocalFilePreviewPane: React.FC<{
  target: Extract<PreviewTarget, { type: 'local-file' }>;
}> = ({ target }) => {
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const openPreview = useChatStore((s) => s.openPreview);
  const showToast = useChatStore((s) => s.showToast);

  const [preview, setPreview] = useState<LocalFilePreviewDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview');
  const [copied, setCopied] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    setViewMode('preview');
    invoke<LocalFilePreviewDTO>('read_local_file_preview', {
      path: target.path,
      defaultCwd: target.defaultCwd || '',
    })
      .then((res) => {
        if (!alive) return;
        setPreview(res);
        setLoading(false);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [target.path, target.defaultCwd, reloadKey]);

  useEffect(() => {
    if (preview?.kind === 'pdf' && preview.data_base64) {
      const bytes = base64ToUint8Array(preview.data_base64);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      setPdfUrl(url);
      return () => {
        URL.revokeObjectURL(url);
        setPdfUrl(null);
      };
    }
    setPdfUrl(null);
  }, [preview]);

  const handleCopy = () => {
    if (!preview?.text) return;
    navigator.clipboard.writeText(preview.text).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleReveal = async () => {
    try {
      await invoke('reveal_local_path', {
        path: preview?.path || target.path,
        defaultCwd: target.defaultCwd || '',
      });
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const handleOpenExternal = async () => {
    try {
      await invoke('run_local_tool', {
        tool: 'local_open',
        args: { target: preview?.path || target.path },
        defaultCwd: target.defaultCwd || '',
      });
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const hasSourceToggle =
    preview && (preview.kind === 'markdown' || preview.kind === 'html' || preview.kind === 'svg');

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <div className="min-w-0 flex-1" title={preview?.path || target.path}>
          <div className="truncate font-mono-code text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
            {preview?.name || target.title || target.path}
          </div>
          <div className="truncate text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            {preview?.path || target.path}
            {preview && !preview.is_dir && preview.exists ? ` · ${formatBytes(preview.size)}` : ''}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {hasSourceToggle && (
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'preview' ? 'source' : 'preview'))}
              title={viewMode === 'preview' ? '查看源码' : '查看预览'}
              className="flex h-6.5 items-center gap-1 rounded px-2 text-[11px] font-medium hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--secondary-ink)' }}
            >
              {viewMode === 'preview' ? (
                <>
                  <Code2 className="h-3 w-3" />
                  源码
                </>
              ) : (
                <>
                  <Eye className="h-3 w-3" />
                  预览
                </>
              )}
            </button>
          )}
          {preview?.text !== null && preview?.text !== undefined && (
            <button
              type="button"
              onClick={handleCopy}
              title="复制内容"
              className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
              style={{ color: copied ? 'var(--success)' : 'var(--secondary-ink)' }}
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="刷新"
            className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => void handleReveal()}
            title="在资源管理器中显示"
            className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleOpenExternal()}
            title="用系统默认程序打开"
            className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            正在读取本机文件…
          </div>
        ) : error ? (
          <div className="p-6 text-[13px]" style={{ color: 'var(--destructive)' }}>
            {error}
          </div>
        ) : !preview || !preview.exists ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <FileIcon className="h-8 w-8 opacity-40" />
            <p className="font-medium" style={{ color: 'var(--ink)' }}>文件不存在或已被移动</p>
            <p className="break-all text-[11.5px]">{preview?.path || target.path}</p>
          </div>
        ) : preview.is_dir ? (
          <div className="space-y-0.5 p-3">
            {(preview.entries || []).length === 0 ? (
              <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                空目录
              </div>
            ) : (
              (preview.entries || []).map((entry) => (
                <button
                  key={entry.path}
                  type="button"
                  onClick={() =>
                    openPreview({
                      type: 'local-file',
                      path: entry.path,
                      defaultCwd: target.defaultCwd,
                    })
                  }
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  {entry.is_dir ? (
                    <Folder className="h-4 w-4 shrink-0 opacity-70" />
                  ) : (
                    <FileIcon className="h-4 w-4 shrink-0 opacity-60" />
                  )}
                  <span className="min-w-0 flex-1 truncate text-[12.5px]" style={{ color: 'var(--ink)' }}>
                    {entry.name}
                  </span>
                  {!entry.is_dir && (
                    <span className="shrink-0 text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {formatBytes(entry.size)}
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
        ) : preview.kind === 'image' ? (
          preview.data_base64 ? (
            <div className="flex h-full items-center justify-center p-4">
              <img
                src={`data:${preview.mime};base64,${preview.data_base64}`}
                alt={preview.name}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[13px]">
              <p style={{ color: 'var(--secondary-ink)' }}>图片过大（{formatBytes(preview.size)}），超出内联预览上限（15 MB）</p>
              <button
                type="button"
                onClick={() => void handleOpenExternal()}
                className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                用系统默认程序打开
              </button>
            </div>
          )
        ) : preview.kind === 'pdf' ? (
          pdfUrl ? (
            <iframe title={preview.name} src={pdfUrl} className="h-full w-full border-0" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-[13px]">
              <p style={{ color: 'var(--secondary-ink)' }}>
                {preview.truncated
                  ? `PDF 文件过大（${formatBytes(preview.size)}），请用系统程序打开`
                  : '正在准备 PDF 预览…'}
              </p>
              {preview.truncated && (
                <button
                  type="button"
                  onClick={() => void handleOpenExternal()}
                  className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  用系统默认程序打开
                </button>
              )}
            </div>
          )
        ) : (preview.kind === 'html' || preview.kind === 'svg') && viewMode === 'preview' && preview.text !== null ? (
          <iframe
            title={preview.name}
            sandbox="allow-scripts allow-forms"
            srcDoc={wrapLocalHtmlPreview(preview.text, preview.kind === 'svg', resolvedTheme)}
            className="h-full w-full border-0 bg-transparent"
          />
        ) : preview.kind === 'markdown' && viewMode === 'preview' && preview.text !== null ? (
          <div className="p-4">
            {preview.truncated && (
              <div
                className="mb-3 rounded-lg border px-3 py-1.5 text-[11.5px]"
                style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}
              >
                文件较大（{formatBytes(preview.size)}），仅预览前 512 KB
              </div>
            )}
            <MarkdownRenderer content={preview.text} />
          </div>
        ) : preview.text !== null ? (
          <div className="p-4">
            {preview.truncated && (
              <div
                className="mb-3 rounded-lg border px-3 py-1.5 text-[11.5px]"
                style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}
              >
                文件较大（{formatBytes(preview.size)}），仅预览前 512 KB
              </div>
            )}
            <HighlightedCodeView text={preview.text} language={preview.language} />
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <FileIcon className="h-10 w-10 opacity-40" />
            <div className="text-[13.5px] font-medium" style={{ color: 'var(--ink)' }}>
              {preview.name}
            </div>
            <div className="text-[12px]" style={{ color: 'var(--tertiary-ink)' }}>
              二进制文件（{formatBytes(preview.size)}），暂不支持内联预览
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleOpenExternal()}
                className="flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                <ExternalLink className="h-3.5 w-3.5" />
                默认程序打开
              </button>
              <button
                type="button"
                onClick={() => void handleReveal()}
                className="flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-[12.5px]"
                style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
              >
                <FolderOpen className="h-3.5 w-3.5" />
                打开所在目录
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const PreviewPane: React.FC<{ target: PreviewTarget | null }> = ({ target }) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const syncArtifactState = useChatStore((s) => s.syncArtifactState);
  const submitArtifact = useChatStore((s) => s.submitArtifact);

  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setBlobUrl(null);
    setTextContent(null);
    setError(null);
    if (!target) return;

    let alive = true;
    if (target.type === 'local-file') {
      return;
    } else if (target.type === 'artifact-file') {
      const f = target.file;
      if (isHTMLFile(f) || isSVGFile(f)) return;
      if (isTextArtifact(f)) {
        getAuthenticatedText(baseURL, token, f.id, f.content_rev ?? 1)
          .then((t) => alive && setTextContent(t))
          .catch((e) => alive && setError((e as Error).message));
      } else {
        getAuthenticatedBlobUrl(baseURL, token, f.id, f.content_rev ?? 1, f.mime)
          .then((u) => alive && setBlobUrl(u))
          .catch((e) => alive && setError((e as Error).message));
      }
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

  if (target.type === 'local-file') {
    return <LocalFilePreviewPane target={target} />;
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
    if (isTextArtifact(f)) {
      if (textContent === null) {
        return (
          <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            加载中…
          </div>
        );
      }
      return (
        <div className="flex h-full flex-col">
          <div
            className="flex items-center justify-between border-b px-4 py-2 text-[12px]"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <span className="truncate font-mono-code font-medium" style={{ color: 'var(--ink)' }}>
              {displayFileTitle(f)}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(textContent).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1500);
                }}
                title="复制内容"
                className="flex h-6.5 w-6.5 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
                style={{ color: copied ? 'var(--success)' : 'var(--secondary-ink)' }}
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { bytes, contentType } = await xuyuAPI.downloadFileBytes({ baseURL, token }, f.id);
                  await saveBytesToDisk(bytes, f.name, contentType);
                }}
                className="flex items-center gap-1 rounded px-2 py-1 hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--secondary-ink)' }}
              >
                <Download className="h-3.5 w-3.5" />
                保存
              </button>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-4">
            {/\.(md|markdown|mdx)$/i.test(f.name) ? (
              <MarkdownRenderer content={textContent} />
            ) : (
              <HighlightedCodeView text={textContent} language={inferHighlightLang(f.name)} />
            )}
          </div>
        </div>
      );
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

const LocalDirBrowserPane: React.FC<{ initialDir: string }> = ({ initialDir }) => {
  const openPreview = useChatStore((s) => s.openPreview);
  const showToast = useChatStore((s) => s.showToast);

  const [curPath, setCurPath] = useState(initialDir);
  const [listing, setListing] = useState<LocalDirListingDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (dir: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await invoke<LocalDirListingDTO>('list_local_dir', {
        path: dir || null,
        defaultCwd: initialDir || null,
      });
      setListing(res);
      setCurPath(res.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDir(initialDir);
  }, [initialDir]);

  const handleRevealCurrent = async () => {
    if (!curPath) return;
    try {
      await invoke('reveal_local_path', { path: curPath, defaultCwd: initialDir || null });
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div
        className="flex items-center gap-1 border-b px-2.5 py-2"
        style={{ borderColor: 'var(--hairline)' }}
      >
        <button
          type="button"
          disabled={!listing?.parent}
          onClick={() => listing?.parent && void loadDir(listing.parent)}
          title="上级目录"
          className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded hover:bg-[var(--surface-subtle)] disabled:opacity-35"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <CornerLeftUp className="h-3.5 w-3.5" />
        </button>
        <div
          className="min-w-0 flex-1 truncate font-mono-code text-[11.5px]"
          style={{ color: 'var(--secondary-ink)' }}
          title={curPath}
        >
          {curPath || '主目录'}
        </div>
        <button
          type="button"
          onClick={() => void loadDir(curPath)}
          title="刷新"
          className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--tertiary-ink)' }}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => void handleRevealCurrent()}
          title="在资源管理器中打开"
          className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--tertiary-ink)' }}
        >
          <FolderOpen className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        {error ? (
          <div className="px-2 py-6 text-center text-[12.5px]" style={{ color: 'var(--destructive)' }}>
            {error}
          </div>
        ) : loading && !listing ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            正在读取目录…
          </div>
        ) : !listing || listing.entries.length === 0 ? (
          <div className="py-12 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            当前目录为空
          </div>
        ) : (
          <div className="space-y-0.5">
            {listing.entries.map((entry) => (
              <button
                key={entry.path}
                type="button"
                onClick={() => {
                  if (entry.is_dir) {
                    void loadDir(entry.path);
                  } else {
                    openPreview({
                      type: 'local-file',
                      path: entry.path,
                      defaultCwd: curPath || initialDir,
                      title: entry.name,
                    });
                  }
                }}
                className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)]"
              >
                {entry.is_dir ? (
                  <Folder className="h-4 w-4 shrink-0 opacity-70" />
                ) : (
                  <FileIcon className="h-4 w-4 shrink-0 opacity-60" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px]" style={{ color: 'var(--ink)' }}>
                    {entry.name}
                  </div>
                  {!entry.is_dir && (
                    <div className="text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {formatBytes(entry.size)}
                    </div>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const WorkspacePane: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const conversations = useChatStore((s) => s.conversations);
  const localHomeDir = useChatStore((s) => s.localHomeDir);
  const workspaceFilesByConv = useChatStore((s) => s.workspaceFilesByConv);
  const loadingWorkspace = useChatStore((s) => s.loadingWorkspace);
  const refreshWorkspaceFiles = useChatStore((s) => s.refreshWorkspaceFiles);
  const openPreview = useChatStore((s) => s.openPreview);
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);

  const activeConv = activeConvId ? conversations.find((c) => c.id === activeConvId) : undefined;
  const isLocalConv = activeConv?.execution_mode === 'local' && isTauriRuntime();

  useEffect(() => {
    if (activeConvId && !isLocalConv) void refreshWorkspaceFiles(activeConvId);
  }, [activeConvId, isLocalConv, refreshWorkspaceFiles]);

  if (isLocalConv) {
    return <LocalDirBrowserPane initialDir={activeConv?.local_cwd || localHomeDir || ''} />;
  }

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
      </div>
    </aside>
  );
};
