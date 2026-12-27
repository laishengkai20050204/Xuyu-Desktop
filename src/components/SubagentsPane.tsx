import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Loader2,
  Users,
} from 'lucide-react';
import { useChatStore } from '../store/useChatStore';
import type { ChatMessage, SubagentRecord, ToolStep } from '../types/xuyu';
import { formatRelativeTime } from '../utils/format';

function isSubagentName(name?: string | null): boolean {
  if (!name) return false;
  return (
    name === 'Agent' ||
    name === 'Task' ||
    name.startsWith('Agent.') ||
    name === 'spawnAgent' ||
    name === 'collabAgentToolCall'
  );
}

function parseInput(raw: string): { role?: string; model?: string; prompt?: string; description?: string } {
  if (!raw) return {};
  try {
    const dict = JSON.parse(raw) as Record<string, unknown>;
    const clean = (...keys: string[]) => {
      for (const k of keys) {
        const v = dict[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return undefined;
    };
    return {
      role: clean('subagent_type', 'role', 'tool'),
      model: clean('model'),
      prompt: clean('prompt'),
      description: clean('description'),
    };
  } catch {
    return {};
  }
}

export function extractSubagents(messages: ChatMessage[]): SubagentRecord[] {
  const records: SubagentRecord[] = [];
  let turnNo = 0;
  for (let idx = 0; idx < messages.length; idx++) {
    const msg = messages[idx];
    if (msg.role !== 'user') continue;
    turnNo += 1;
    const reply = messages[idx + 1];
    if (!reply || reply.role !== 'assistant') continue;

    const fromTrace: ToolStep[] = (reply.trace || [])
      .filter((t) => t.kind === 'step')
      .map((t) => ({
        id: t.id,
        name: t.name || '工具',
        detail: t.detail || '',
        input: t.input || '',
        sub: Boolean(t.sub),
        parent_id: t.parent_id,
        result: t.result,
        failed: Boolean(t.failed),
        running: Boolean(t.running),
      }));
    const steps = fromTrace.length > 0 ? fromTrace : reply.steps || [];
    if (steps.length === 0) continue;

    const childMap = new Map<string, ToolStep[]>();
    let lastAgentId: string | null = null;
    const agentSteps: ToolStep[] = [];

    for (const step of steps) {
      if (isSubagentName(step.name)) {
        agentSteps.push(step);
        lastAgentId = step.id;
      } else if (step.parent_id) {
        const arr = childMap.get(step.parent_id) || [];
        arr.push(step);
        childMap.set(step.parent_id, arr);
      } else if (step.sub && lastAgentId) {
        const arr = childMap.get(lastAgentId) || [];
        arr.push(step);
        childMap.set(lastAgentId, arr);
      }
    }

    const replyActive = reply.status === 'running' || reply.status === 'queued';
    for (const step of agentSteps) {
      const parsed = parseInput(step.input);
      const title = parsed.description || step.detail || parsed.role || '子代理任务';
      records.push({
        id: `${reply.id}-${step.id}`,
        stepId: step.id,
        turnIndex: turnNo,
        userMessageId: msg.id,
        turnDate: msg.created_at,
        title,
        role: parsed.role,
        model: parsed.model,
        prompt: parsed.prompt,
        result: step.result ?? undefined,
        running: replyActive && Boolean(step.running),
        failed: Boolean(step.failed),
        children: childMap.get(step.id) || [],
      });
    }
  }

  return records.sort((a, b) => {
    if (a.running !== b.running) return a.running ? -1 : 1;
    return b.turnIndex - a.turnIndex;
  });
}

export function hasRunningSubagent(messages: ChatMessage[]): boolean {
  return messages.some(
    (m) =>
      m.role === 'assistant' &&
      (m.status === 'running' || m.status === 'queued') &&
      (m.trace || []).some((t) => t.kind === 'step' && Boolean(t.running) && isSubagentName(t.name)),
  );
}

export const SubagentsPane: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const messagesByConv = useChatStore((s) => s.messagesByConv);
  const setJumpToMessageId = useChatStore((s) => s.setJumpToMessageId);
  const showToast = useChatStore((s) => s.showToast);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const records = useMemo(() => {
    const msgs = activeConvId ? messagesByConv[activeConvId] || [] : [];
    return extractSubagents(msgs);
  }, [activeConvId, messagesByConv]);

  if (records.length === 0) {
    return (
      <div
        className="flex h-full flex-col items-center justify-center px-7 text-center"
        style={{ color: 'var(--tertiary-ink)' }}
      >
        <Users className="mb-2.5 h-7 w-7 opacity-40" />
        <div className="text-[13.5px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
          当前对话暂无子代理
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed">
          当主智能体并行派出子代理调研或编写代码时，这里会实时展示任务指令、子工具步骤与执行结果。
        </p>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-3 space-y-2.5">
      {records.map((rec) => {
        const isExpanded = rec.running || Boolean(expanded[rec.id]);
        return (
          <div
            key={rec.id}
            className="overflow-hidden rounded-xl border"
            style={{
              backgroundColor: 'var(--bg)',
              borderColor: rec.running ? 'var(--border-focus)' : 'var(--hairline)',
            }}
          >
            <div
              onClick={() =>
                setExpanded((prev) => ({ ...prev, [rec.id]: !prev[rec.id] }))
              }
              className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5"
            >
              <div className="mt-0.5 shrink-0">
                {rec.running ? (
                  <Loader2 className="h-4 w-4 animate-spin" style={{ color: 'var(--ink)' }} />
                ) : rec.failed ? (
                  <AlertCircle className="h-4 w-4" style={{ color: 'var(--destructive)' }} />
                ) : (
                  <CheckCircle2 className="h-4 w-4" style={{ color: 'var(--success)' }} />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className={`text-[13px] font-semibold ${isExpanded ? '' : 'line-clamp-2'}`}
                  style={{ color: 'var(--ink)' }}
                >
                  {rec.title}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                  {rec.role && (
                    <span
                      className="rounded-full px-2 py-0.5 font-medium"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--secondary-ink)',
                      }}
                    >
                      {rec.role}
                    </span>
                  )}
                  {rec.model && (
                    <span style={{ color: 'var(--tertiary-ink)' }}>
                      {rec.model.split('/').pop()}
                    </span>
                  )}
                  <span style={{ color: 'var(--tertiary-ink)' }}>
                    {formatRelativeTime(rec.turnDate)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setJumpToMessageId(rec.userMessageId);
                }}
                title={`跳转到第 ${rec.turnIndex} 轮`}
                className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--ink)',
                }}
              >
                #{rec.turnIndex}
              </button>
            </div>

            {isExpanded && (
              <div
                className="space-y-2.5 border-t px-3 py-2.5 text-[12px]"
                style={{ borderColor: 'var(--hairline)' }}
              >
                {rec.prompt && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tertiary-ink)' }}>
                      任务指令
                    </div>
                    <p className="line-clamp-6 whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--secondary-ink)' }}>
                      {rec.prompt}
                    </p>
                  </div>
                )}

                {rec.children.length > 0 && (
                  <div>
                    <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tertiary-ink)' }}>
                      子工具步骤（{rec.children.length}）
                    </div>
                    <div className="space-y-1">
                      {rec.children.map((ch) => (
                        <div key={ch.id} className="flex items-center gap-1.5 text-[11.5px]">
                          {ch.running ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin" />
                          ) : (
                            <Check
                              className="h-3 w-3 shrink-0"
                              style={{ color: ch.failed ? 'var(--destructive)' : 'var(--tertiary-ink)' }}
                            />
                          )}
                          <span className="font-mono-code font-medium" style={{ color: 'var(--ink)' }}>
                            {ch.name}
                          </span>
                          {ch.detail && (
                            <span className="truncate" style={{ color: 'var(--tertiary-ink)' }}>
                              {ch.detail}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {rec.result && rec.result.trim() && (
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: 'var(--tertiary-ink)' }}>
                        执行结果
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(rec.result || '').catch(() => {});
                          showToast('已复制子代理结果', 'success');
                        }}
                        className="flex items-center gap-1 text-[11px]"
                        style={{ color: 'var(--secondary-ink)' }}
                      >
                        <Copy className="h-3 w-3" />
                        复制
                      </button>
                    </div>
                    <pre
                      className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg p-2 font-mono-code text-[11px]"
                      style={{
                        backgroundColor: 'var(--surface-subtle)',
                        color: 'var(--secondary-ink)',
                      }}
                    >
                      {rec.result}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
