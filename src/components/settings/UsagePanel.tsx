import React, { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { UsageSummaryResponse } from '../../types/xuyu';

function fmtUsd(v: number): string {
  if (v <= 0) return '$0.00';
  if (v < 0.01) return `$${v.toFixed(4)}`;
  if (v < 1) return `$${v.toFixed(3)}`;
  return `$${v.toFixed(2)}`;
}

export const UsagePanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const user = useSettingsStore((s) => s.user);
  const showToast = useChatStore((s) => s.showToast);

  const [days, setDays] = useState(30);
  const [data, setData] = useState<UsageSummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [limitDraft, setLimitDraft] = useState('');
  const [enforcedDraft, setEnforcedDraft] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await xuyuAPI.getUsageSummary(getAPICtx(), days);
      setData(res);
      if (res.weekly_quota) {
        setLimitDraft(String(res.weekly_quota.limit_usd));
        setEnforcedDraft(res.weekly_quota.enforced);
      }
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [getAPICtx, days, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveQuota = async () => {
    const val = Number(limitDraft);
    if (!Number.isFinite(val) || val < 0) return;
    try {
      const res = await xuyuAPI.updateUsageBudget(getAPICtx(), {
        weekly_limit_usd: val,
        enforced: enforcedDraft,
      });
      setData(res);
      showToast('每周额度设置已更新', 'success');
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  if (loading && !data) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
        <Loader2 className="h-4 w-4 animate-spin" />
        加载用量数据…
      </div>
    );
  }
  if (!data) return null;

  const rate = data.usd_to_cny || 7.2;
  const buckets = [
    { label: '今日', b: data.today },
    { label: '近 7 天', b: data.last_7d },
    { label: '近 30 天', b: data.last_30d },
    { label: '累计', b: data.all_time },
  ];
  const daily = data.daily || [];
  const maxDaily = Math.max(...daily.map((d) => d.cost_usd), 0.001);
  const q = data.weekly_quota;

  return (
    <div className="space-y-5">
      {/* Period Selector */}
      <div className="flex items-center justify-between">
        <span className="text-[12.5px]" style={{ color: 'var(--secondary-ink)' }}>
          计费汇率：1 USD ≈ ¥{rate.toFixed(2)}
        </span>
        <div className="flex rounded-lg p-0.5" style={{ backgroundColor: 'var(--surface-subtle)' }}>
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className="rounded-md px-2.5 py-1 text-[11.5px] font-medium"
              style={{
                backgroundColor: days === d ? 'var(--surface)' : 'transparent',
                color: days === d ? 'var(--ink)' : 'var(--tertiary-ink)',
              }}
            >
              {d} 天
            </button>
          ))}
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {buckets.map(({ label, b }) => {
          const hit = b.input_tokens > 0 ? Math.round((b.cached_input_tokens / b.input_tokens) * 100) : 0;
          return (
            <div
              key={label}
              className="rounded-xl border p-3"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                {label}
              </div>
              <div className="mt-1 text-[18px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
                {fmtUsd(b.cost_usd)}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
                ¥{(b.cost_usd * rate).toFixed(2)} · {b.calls} 次
              </div>
              <div className="mt-0.5 text-[10px]" style={{ color: 'var(--tertiary-ink)' }}>
                缓存命中 {hit}%
              </div>
            </div>
          );
        })}
      </div>

      {/* Weekly Quota */}
      {q && (
        <div className="rounded-xl border p-3.5 space-y-2.5" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
          <div className="flex items-center justify-between text-[12.5px]">
            <span className="font-medium" style={{ color: 'var(--ink)' }}>
              本周额度
            </span>
            <span className="font-mono text-[12px]" style={{ color: q.exceeded ? 'var(--destructive)' : 'var(--secondary-ink)' }}>
              {fmtUsd(q.used_usd)} / {fmtUsd(q.limit_usd)} ({Math.round(q.used_ratio * 100)}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
            <div
              className="h-full rounded-full transition-all"
              style={{
                width: `${Math.min(100, q.used_ratio * 100)}%`,
                backgroundColor: q.exceeded ? 'var(--destructive)' : 'var(--accent)',
              }}
            />
          </div>
          {user?.role === 'admin' && (
            <div className="flex flex-wrap items-center gap-2 pt-1 text-[12px]">
              <input
                type="number"
                step="0.5"
                min="0"
                value={limitDraft}
                onChange={(e) => setLimitDraft(e.target.value)}
                className="h-7.5 w-24 rounded-md border px-2 font-mono outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
              <span style={{ color: 'var(--tertiary-ink)' }}>USD / 周</span>
              <label className="ml-2 flex items-center gap-1" style={{ color: 'var(--secondary-ink)' }}>
                <input
                  type="checkbox"
                  checked={enforcedDraft}
                  onChange={(e) => setEnforcedDraft(e.target.checked)}
                  className="accent-[var(--accent)]"
                />
                强制拦截
              </label>
              <button
                type="button"
                onClick={() => void handleSaveQuota()}
                className="ml-auto h-7.5 rounded-md px-3 font-medium"
                style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
              >
                保存上限
              </button>
            </div>
          )}
        </div>
      )}

      {/* Daily Bar Chart */}
      {daily.length > 0 && (
        <div className="rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
          <div className="mb-2 text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
            每日开销趋势
          </div>
          <svg viewBox="0 0 520 120" className="h-[120px] w-full">
            {daily.map((d, i) => {
              const slot = 500 / daily.length;
              const bw = Math.max(3, Math.min(20, slot * 0.72));
              const bh = Math.max(2, (d.cost_usd / maxDaily) * 90);
              const x = 10 + i * slot + (slot - bw) / 2;
              return (
                <g key={d.date}>
                  <rect
                    x={x}
                    y={100 - bh}
                    width={bw}
                    height={bh}
                    rx={2}
                    fill="var(--accent)"
                    opacity={0.85}
                  >
                    <title>{`${d.date}: ${fmtUsd(d.cost_usd)} (${d.calls} 次)`}</title>
                  </rect>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {/* By Model */}
      {data.by_model.length > 0 && (
        <div className="rounded-xl border p-3.5 space-y-2" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
          <div className="text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
            按模型统计
          </div>
          <div className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
            {data.by_model.slice(0, 8).map((m) => (
              <div key={m.model} className="flex items-center justify-between py-1.5 text-[12px]">
                <span className="truncate font-mono-code" style={{ color: 'var(--ink)' }}>
                  {m.model}
                </span>
                <span className="shrink-0 font-mono" style={{ color: 'var(--secondary-ink)' }}>
                  {fmtUsd(m.cost_usd)} · {m.calls} 次
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
