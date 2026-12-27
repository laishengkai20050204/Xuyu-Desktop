import React, { useMemo, useState } from 'react';
import ReactMarkdown, { defaultUrlTransform, type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Check, Copy, FileText } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import type { WorkspaceFileItem } from '../types/xuyu';
import { normalizeMathDelimiters } from '../utils/format';

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

const DANGEROUS_SCHEME_RE = /^\s*(?:javascript|vbscript|data):/i;
const EXTERNAL_URL_RE = /^(?:https?:|mailto:)/i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const UNC_PATH_RE = /^\\\\/;
const HOME_PATH_RE = /^~[\\/]/;

function safeUrlTransform(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (DANGEROUS_SCHEME_RE.test(trimmed)) return '';
  if (
    trimmed.startsWith('#') ||
    /^file:/i.test(trimmed) ||
    WINDOWS_DRIVE_RE.test(trimmed) ||
    UNC_PATH_RE.test(trimmed) ||
    HOME_PATH_RE.test(trimmed)
  ) {
    return trimmed;
  }
  const colon = trimmed.indexOf(':');
  const slash = trimmed.indexOf('/');
  const bslash = trimmed.indexOf('\\');
  const qmark = trimmed.indexOf('?');
  const hash = trimmed.indexOf('#');
  const firstSep = [slash, bslash, qmark, hash].filter((n) => n !== -1);
  if (colon === -1 || (firstSep.length > 0 && colon > Math.min(...firstSep))) {
    return trimmed;
  }
  return defaultUrlTransform(trimmed);
}

function safeDecodeURI(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function parseLocalFileHref(href: string): string | null {
  const raw = (href || '').trim();
  if (!raw || raw.startsWith('#') || EXTERNAL_URL_RE.test(raw)) return null;
  let cleaned = raw.replace(/#L\d+(?:-L?\d+)?$/i, '').replace(/#.*$/, '');
  if (/^file:/i.test(cleaned)) {
    cleaned = cleaned.replace(/^file:\/\//i, '').replace(/^file:/i, '');
    cleaned = safeDecodeURI(cleaned);
    // Windows file:///C:/foo -> C:/foo
    if (/^\/[A-Za-z]:[\\/]/.test(cleaned)) {
      cleaned = cleaned.slice(1);
    }
    // file://localhost/C:/foo -> C:/foo
    if (/^localhost\/[A-Za-z]:[\\/]/i.test(cleaned)) {
      cleaned = cleaned.slice('localhost/'.length);
    }
    return cleaned.trim() || null;
  }
  cleaned = safeDecodeURI(cleaned).trim();
  return cleaned || null;
}

function isExplicitLocalPath(href: string, parsed: string): boolean {
  return (
    /^file:/i.test(href) ||
    WINDOWS_DRIVE_RE.test(parsed) ||
    UNC_PATH_RE.test(parsed) ||
    HOME_PATH_RE.test(parsed)
  );
}

function guessWorkspaceKind(name: string): string {
  const lower = name.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|bmp|ico)$/.test(lower)) return 'image';
  if (/\.pdf$/.test(lower)) return 'pdf';
  if (/\.svg$/.test(lower)) return 'svg';
  if (/\.html?$/.test(lower)) return 'html';
  return 'file';
}

function extractText(node: React.ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

const CodeBlock: React.FC<{
  language: string;
  children: React.ReactNode;
}> = ({ language, children }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    const raw = extractText(children).replace(/\n$/, '');
    navigator.clipboard.writeText(raw).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div
      className="my-3.5 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--code-block)',
        borderColor: 'var(--hairline)',
      }}
    >
      <div
        className="flex h-8 items-center justify-between border-b px-3 text-[11.5px]"
        style={{
          backgroundColor: 'var(--code-header)',
          borderColor: 'var(--hairline)',
          color: 'var(--secondary-ink)',
        }}
      >
        <span className="font-mono-code uppercase tracking-wide">{language || 'text'}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--surface-subtle)]"
          style={{ color: copied ? 'var(--success)' : 'var(--secondary-ink)' }}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
      </div>
      <div className="overflow-x-auto p-3.5">
        <pre className="m-0 font-mono-code text-[12.5px] leading-[1.62]">{children}</pre>
      </div>
    </div>
  );
};

export const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ content, className = '' }) => {
  const normalized = useMemo(() => normalizeMathDelimiters(content), [content]);

  const components: Components = useMemo(
    () => ({
      a({ href, children, ...props }) {
        const cleanHref = (href || '').trim();
        const isExternal = EXTERNAL_URL_RE.test(cleanHref);
        const isAnchor = cleanHref.startsWith('#');
        const parsedFile = !isExternal && !isAnchor ? parseLocalFileHref(cleanHref) : null;

        const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
          e.preventDefault();
          if (!cleanHref) return;
          if (isAnchor) {
            const id = cleanHref.slice(1);
            if (id) {
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
            }
            return;
          }
          if (isExternal) {
            if (isTauriRuntime()) {
              openUrl(cleanHref).catch(() => window.open(cleanHref, '_blank'));
            } else {
              window.open(cleanHref, '_blank', 'noopener,noreferrer');
            }
            return;
          }
          if (!parsedFile) return;

          const state = useChatStore.getState();
          const activeConv = state.activeConvId
            ? state.conversations.find((c) => c.id === state.activeConvId)
            : undefined;
          const explicitLocal = isExplicitLocalPath(cleanHref, parsedFile);

          if (explicitLocal || activeConv?.execution_mode === 'local') {
            if (isTauriRuntime()) {
              state.openPreview({
                type: 'local-file',
                path: parsedFile,
                defaultCwd: activeConv?.local_cwd || '',
                title: extractText(children) || undefined,
              });
            } else {
              state.showToast('本地文件预览仅在桌面端可用', 'info');
            }
            return;
          }

          if (state.activeConvId) {
            const wsFiles = state.workspaceFilesByConv[state.activeConvId] || [];
            const normTarget = parsedFile.replace(/\\/g, '/').replace(/^\.\//, '');
            const baseTarget = normTarget.split('/').pop() || normTarget;
            const matched = wsFiles.find(
              (f) => f.path === normTarget || f.name === baseTarget,
            );
            if (matched) {
              state.openPreview({ type: 'workspace-file', convId: state.activeConvId, item: matched });
              return;
            }
            if (/^(outbox|scratch|inbox)\//i.test(normTarget)) {
              const folder = normTarget.split('/')[0].toLowerCase();
              const item: WorkspaceFileItem = {
                path: normTarget,
                name: baseTarget,
                folder,
                size: 0,
                mime: 'application/octet-stream',
                kind: guessWorkspaceKind(baseTarget),
                modified_at: Date.now() / 1000,
              };
              state.openPreview({ type: 'workspace-file', convId: state.activeConvId, item });
              return;
            }
          }

          state.showToast(`无法打开链接：${parsedFile}`, 'info');
        };

        if (parsedFile) {
          return (
            <a
              {...props}
              href={cleanHref}
              title={parsedFile}
              onClick={handleClick}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-1.5 py-0.5 align-baseline text-[0.92em] font-medium no-underline transition-colors hover:bg-[var(--surface-subtle)]"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: 'var(--surface)',
                color: 'var(--ink)',
              }}
            >
              <FileText className="h-3 w-3 shrink-0 opacity-70" />
              <span>{children}</span>
            </a>
          );
        }

        return (
          <a {...props} href={cleanHref} onClick={handleClick}>
            {children}
          </a>
        );
      },
      pre({ children }) {
        if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(children)) {
          const cls = children.props.className || '';
          const match = cls.match(/language-([\w-]+)/);
          const lang = match ? match[1] : '';
          return <CodeBlock language={lang}>{children}</CodeBlock>;
        }
        return <CodeBlock language="">{children}</CodeBlock>;
      },
      table({ children }) {
        return (
          <div className="my-3.5 overflow-x-auto">
            <table>{children}</table>
          </div>
        );
      },
    }),
    [],
  );

  return (
    <div className={`xuyu-prose ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex, [rehypeHighlight, { detect: false, ignoreMissing: true }]]}
        urlTransform={safeUrlTransform}
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
};
