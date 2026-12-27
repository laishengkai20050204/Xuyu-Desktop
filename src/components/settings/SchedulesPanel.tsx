import React, { useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  Play,
  Plus,
  Trash2,
} from 'lucide-react';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { ScheduledTaskItem, ScheduleRunItem } from '../../types/xuyu';
import { formatRelativeTime } from '../../utils/format';

const KIND_LABEL: Record<string, string> = {
  daily: '每天',
  interval: '周期',
  once: '单次',
};

export const SchedulesPanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const models = useSettingsStore((s) => s.models);
  const defaultModel = useSettingsStore((s) => s.model);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const closeSettings = useChatStore((s) => s.closeSettings);
  const showToast = useChatStore((s) => s.showToast);

  const [tasks, setTasks] = useState<ScheduledTaskItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState('');
  const [prompt, setPrompt] = useState('');
  const [kind, setKind] = useState<'daily' | 'interval' | 'once'>('daily');
  const [timeSpec, setTimeSpec] = useState('09:00');
  const [model, setModel] = useState(defaultModel);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [runsById, setRunsById] = useState<Record<string, ScheduleRunItem[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await xuyuAPI.listSchedules(getAPICtx());
      setTasks(list);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [getAPICtx, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !prompt.trim() || !timeSpec.trim()) return;
    try {
      await xuyuAPI.createSchedule(getAPICtx(), {
        name: name.trim(),
        prompt: prompt.trim(),
        schedule_kind: kind,
        time_spec: timeSpec.trim(),
        model: model || defaultModel,
      });
      setName('');
      setPrompt('');
      setShowForm(false);
      showToast('定时任务已创建', 'success');
      void load();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const toggleExpand = async (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(id);
    try {
      const runs = await xuyuAPI.listScheduleRuns(getAPICtx(), id, 10);
      setRunsById((p) => ({ ...p, [id]: runs }));
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px]" style={{ color: 'var(--secondary-ink)' }}>
          由服务器后台按计划自动唤醒智能体执行
        </span>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="flex h-8 items-center gap-1 rounded-lg px-3 text-[12px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          新建任务
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="space-y-2.5 rounded-xl border p-4" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-focus)' }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="任务名称（如：早间简报）"
            className="h-8.5 w-full rounded-lg border px-2.5 text-[12.5px] outline-none"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
          />
          <textarea
            rows={3}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="每次执行时发送给智能体的指令…"
            className="w-full rounded-lg border p-2.5 text-[12.5px] outline-none"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
          />
          <div className="grid grid-cols-3 gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as 'daily' | 'interval' | 'once')}
              className="h-8.5 rounded-lg border px-2 text-[12px] outline-none"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            >
              <option value="daily">每天（HH:MM）</option>
              <option value="interval">周期（如 6h / 30m）</option>
              <option value="once">单次（YYYY-MM-DD HH:MM）</option>
            </select>
            <input
              value={timeSpec}
              onChange={(e) => setTimeSpec(e.target.value)}
              placeholder={kind === 'daily' ? '09:00' : kind === 'interval' ? '6h' : '2026-12-28 09:00'}
              className="h-8.5 rounded-lg border px-2.5 font-mono text-[12px] outline-none"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            />
            <select
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="h-8.5 rounded-lg border px-2 text-[12px] outline-none"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-2.5 py-1 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
              取消
            </button>
            <button type="submit" disabled={!name.trim() || !prompt.trim()} className="rounded-lg px-3.5 py-1 text-[12px] font-medium disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>
              创建
            </button>
          </div>
        </form>
      )}

      <div className="space-y-2.5">
        {loading ? (
          <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            加载中…
          </div>
        ) : tasks.length === 0 ? (
          <div className="py-14 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Clock className="mx-auto mb-2 h-6 w-6 opacity-40" />
            还没有定时任务
          </div>
        ) : (
          tasks.map((t) => {
            const expanded = expandedId === t.id;
            const runs = runsById[t.id] || [];
            return (
              <div
                key={t.id}
                className="overflow-hidden rounded-xl border"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
              >
                <div className="flex items-center gap-2.5 px-3.5 py-3">
                  <button
                    type="button"
                    onClick={() => void toggleExpand(t.id)}
                    className="opacity-60 hover:opacity-100"
                  >
                    {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                        {t.name}
                      </span>
                      <span className="rounded px-1.5 py-0.5 text-[10.5px]" style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}>
                        {KIND_LABEL[t.schedule_kind] || t.schedule_kind} · {t.time_spec}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {t.next_run_at ? `下次：${new Date(t.next_run_at * 1000).toLocaleString('zh-CN')}` : '未排期'}
                      {t.last_run_at ? ` · 上次：${formatRelativeTime(t.last_run_at)}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={t.enabled}
                      onChange={async () => {
                        await xuyuAPI.updateSchedule(getAPICtx(), t.id, { enabled: !t.enabled });
                        void load();
                      }}
                      className="mr-1 h-4 w-4 accent-[var(--accent)]"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await xuyuAPI.runScheduleNow(getAPICtx(), t.id);
                          showToast('已触发执行', 'success');
                          if (res.conv_id) {
                            closeSettings();
                            void selectConversation(res.conv_id);
                          }
                        } catch (e) {
                          showToast((e as Error).message, 'error');
                        }
                      }}
                      title="立即运行"
                      className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--ink)' }}
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`确定删除定时任务「${t.name}」吗？`)) return;
                        await xuyuAPI.deleteSchedule(getAPICtx(), t.id);
                        void load();
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--destructive-soft)]"
                      style={{ color: 'var(--destructive)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t px-4 py-2.5 space-y-2 text-[12px]" style={{ borderColor: 'var(--hairline)' }}>
                    <div className="whitespace-pre-wrap" style={{ color: 'var(--secondary-ink)' }}>
                      指令：{t.prompt}
                    </div>
                    <div className="text-[11px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                      最近运行记录
                    </div>
                    {runs.length === 0 ? (
                      <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>暂无记录</div>
                    ) : (
                      <div className="space-y-1">
                        {runs.map((r) => (
                          <div key={r.id} className="flex items-center justify-between gap-2 rounded px-2 py-1" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                            <span className="truncate" style={{ color: 'var(--ink)' }}>
                              {r.trigger_type === 'manual' ? '手动' : '自动'} · {r.status || '已触发'}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                closeSettings();
                                void selectConversation(r.conv_id);
                              }}
                              className="flex shrink-0 items-center gap-1 text-[11px] hover:underline"
                              style={{ color: 'var(--secondary-ink)' }}
                            >
                              查看对话
                              <ExternalLink className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
