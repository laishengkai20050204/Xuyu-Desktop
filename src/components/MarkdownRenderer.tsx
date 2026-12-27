import React, { useMemo, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { Check, Copy } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauriRuntime } from '../api/transport';
import { normalizeMathDelimiters } from '../utils/format';

interface MarkdownRendererProps {
  content: string;
  className?: string;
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
        return (
          <a
            {...props}
            href={href}
            onClick={(e) => {
              if (href && /^https?:\/\//i.test(href)) {
                e.preventDefault();
                if (isTauriRuntime()) {
                  openUrl(href).catch(() => window.open(href, '_blank'));
                } else {
                  window.open(href, '_blank', 'noopener,noreferrer');
                }
              }
            }}
          >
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
        components={components}
      >
        {normalized}
      </ReactMarkdown>
    </div>
  );
};
