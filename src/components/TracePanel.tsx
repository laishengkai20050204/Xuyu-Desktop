import React, { useState } from 'react';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Eye,
  Loader2,
  Terminal,
} from 'lucide-react';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import type { TraceItem } from '../types/xuyu';

interface TracePanelProps {
  items: TraceItem[];
  active?: boolean;
  defaultOpen?: boolean;
}

const STEP_LABELS: Record<string, string> = {
  local_exec: '本机终端',
  local_read: '本机读文件',
  local_write: '本机写文件',
  local_edit: '本机改文件',
  local_list: '本机列目录',
  local_search: '本机搜索',
  local_open: '本机打开',
  local_browser: '本机浏览器',
  mcp__xuyu__local_exec: '本机终端',
  mcp__xuyu__local_read: '本机读文件',
  mcp__xuyu__local_write: '本机写文件',
  mcp__xuyu__local_edit: '本机改文件',
  mcp__xuyu__local_list: '本机列目录',
  mcp__xuyu__local_search: '本机搜索',
  mcp__xuyu__local_open: '本机打开',
  mcp__xuyu__local_browser: '本机浏览器',
};

function displayStepName(name?: string | null): string {
  if (!name) return '工具';
  return STEP_LABELS[name.toLowerCase()] || name;
}

const LOCAL_PREVIEWABLE_TOOLS = new Set([
  'local_write',
  'local_edit',
  'local_read',
  'local_list',
  'mcp__xuyu__local_write',
  'mcp__xuyu__local_edit',
  'mcp__xuyu__local_read',
  'mcp__xuyu__local_list',
]);

export const TracePanel: React.FC<TracePanelProps> = ({
  items,
  active = false,
  defaultOpen = false,
}) => {
  const [open, setOpen] = useState(defaultOpen || active);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  if (!items || items.length === 0) return null;

  const stepCount = items.filter((i) => i.kind === 'step').length;
  const thinkingCount = items.filter((i) => i.kind === 'thinking' && i.text?.trim()).length;
  const failedCount = items.filter((i) => i.kind === 'step' && i.failed).length;

  const summaryParts: string[] = [];
  if (thinkingCount > 0) summaryParts.push(`思考 ${thinkingCount} 段`);
  if (stepCount > 0) summaryParts.push(`调用工具 ${stepCount} 次`);
  if (failedCount > 0) summaryParts.push(`${failedCount} 项异常`);
  const summaryLabel = active
    ? summaryParts.length > 0
      ? `执行中 · ${summaryParts.join(' · ')}`
      : '正在思考与执行…'
    : summaryParts.length > 0
      ? `执行过程 · ${summaryParts.join(' · ')}`
      : '查看执行过程';

  const toggleStep = (id: string) =>
    setExpandedSteps((prev) => ({ ...prev, [id]: !prev[id] }));

  return (
    <div
      className="mb-3 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--surface-subtle)',
        borderColor: 'var(--hairline)',
      }}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-8.5 w-full items-center gap-2 px-3 text-[12px] transition-colors hover:bg-[var(--sidebar-active)]/40"
        style={{ color: 'var(--secondary-ink)' }}
      >
        {active ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: 'var(--ink)' }} />
        ) : (
          <Brain className="h-3.5 w-3.5 shrink-0 opacity-75" />
        )}
        <span className="min-w-0 flex-1 truncate text-left font-medium">{summaryLabel}</span>
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
        )}
      </button>

      {open && (
        <div
          className="space-y-2 border-t px-3 py-2.5 text-[12.5px]"
          style={{ borderColor: 'var(--hairline)' }}
        >
          {items.map((item) => {
            if (item.kind === 'thinking') {
              const txt = (item.text || '').trim();
              if (!txt) return null;
              return (
                <div
                  key={item.id}
                  className="whitespace-pre-wrap border-l-2 pl-2.5 leading-[1.6]"
                  style={{
                    borderColor: 'var(--border-focus)',
                    color: 'var(--secondary-ink)',
                  }}
                >
                  {txt}
                </div>
              );
            }

            if (item.kind === 'note') {
              const txt = (item.text || '').trim();
              if (!txt) return null;
              return (
                <div
                  key={item.id}
                  className="whitespace-pre-wrap leading-[1.55]"
                  style={{ color: 'var(--ink)' }}
                >
                  {txt}
                </div>
              );
            }

            // Tool step
            const isExpanded = Boolean(expandedSteps[item.id]);
            const hasDetails = Boolean(item.input?.trim() || item.result?.trim());
            const canQuickPreview =
              isTauriRuntime() &&
              LOCAL_PREVIEWABLE_TOOLS.has((item.name || '').toLowerCase()) &&
              Boolean(item.detail?.trim());
            return (
              <div
                key={item.id}
                className={`overflow-hidden rounded-lg border ${item.sub ? 'ml-4' : ''}`}
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--hairline)',
                }}
              >
                <div className="flex w-full items-center gap-1 pr-1.5">
                  <button
                    type="button"
                    disabled={!hasDetails}
                    onClick={() => hasDetails && toggleStep(item.id)}
                    className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-[12px] disabled:cursor-default"
                  >
                    {item.running ? (
                      <Loader2
                        className="h-3.5 w-3.5 shrink-0 animate-spin"
                        style={{ color: 'var(--ink)' }}
                      />
                    ) : item.failed ? (
                      <AlertCircle
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--destructive)' }}
                      />
                    ) : item.result !== undefined && item.result !== null ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--success)' }}
                      />
                    ) : (
                      <Terminal className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    )}
                    <span className="font-mono-code font-medium" style={{ color: 'var(--ink)' }}>
                      {displayStepName(item.name)}
                    </span>
                    {item.detail && (
                      <span
                        className="min-w-0 flex-1 truncate text-[11.5px]"
                        style={{ color: 'var(--tertiary-ink)' }}
                      >
                        {item.detail}
                      </span>
                    )}
                    {hasDetails && (
                      <ChevronRight
                        className={`h-3 w-3 shrink-0 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                        style={{ color: 'var(--tertiary-ink)' }}
                      />
                    )}
                  </button>
                  {canQuickPreview && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        const st = useChatStore.getState();
                        const activeConv = st.activeConvId
                          ? st.conversations.find((c) => c.id === st.activeConvId)
                          : undefined;
                        st.openPreview({
                          type: 'local-file',
                          path: item.detail!.trim(),
                          defaultCwd: activeConv?.local_cwd || '',
                        });
                      }}
                      title="预览文件"
                      className="flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      <Eye className="h-3 w-3" />
                      预览
                    </button>
                  )}
                </div>
                {isExpanded && hasDetails && (
                  <div
                    className="space-y-2 border-t px-2.5 py-2 font-mono-code text-[11px]"
                    style={{
                      borderColor: 'var(--hairline)',
                      backgroundColor: 'var(--code-block)',
                      color: 'var(--secondary-ink)',
                    }}
                  >
                    {item.input?.trim() && (
                      <div>
                        <div className="mb-0.5 text-[10px] uppercase tracking-wider opacity-60">
                          Input
                        </div>
                        <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap break-all">
                          {item.input}
                        </pre>
                      </div>
                    )}
                    {item.result?.trim() && (
                      <div>
                        <div className="mb-0.5 text-[10px] uppercase tracking-wider opacity-60">
                          Result
                        </div>
                        <pre
                          className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-all"
                          style={{ color: item.failed ? 'var(--destructive)' : undefined }}
                        >
                          {item.result}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
