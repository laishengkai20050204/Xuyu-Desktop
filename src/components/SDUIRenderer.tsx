import React, { useMemo, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import type {
  JSONValue,
  SDUIAction,
  SDUIChartPoint,
  SDUICondition,
  SDUINode,
} from '../types/xuyu';

interface SDUIRendererProps {
  artifactId: string;
  root: SDUINode;
  state: Record<string, JSONValue>;
  disabled?: boolean;
  onStateChange: (next: Record<string, JSONValue>) => void;
  onSubmit: (state: Record<string, JSONValue>, summary?: string | null) => void;
}

function valuesEqual(a: JSONValue, b: JSONValue): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'string') {
    const n = Number(b.trim());
    return !Number.isNaN(n) && a === n;
  }
  if (typeof a === 'string' && typeof b === 'number') {
    const n = Number(a.trim());
    return !Number.isNaN(n) && n === b;
  }
  if (typeof a === 'boolean' && typeof b === 'string') {
    const low = b.trim().toLowerCase();
    return (a && (low === 'true' || low === '1')) || (!a && (low === 'false' || low === '0'));
  }
  if (typeof a === 'string' && typeof b === 'boolean') {
    const low = a.trim().toLowerCase();
    return (b && (low === 'true' || low === '1')) || (!b && (low === 'false' || low === '0'));
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

function isTruthy(v: JSONValue | undefined): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    return t !== '' && t !== 'false' && t !== '0';
  }
  if (Array.isArray(v)) return v.length > 0;
  return Object.keys(v).length > 0;
}

function matchesCondition(cond: SDUICondition | null | undefined, state: Record<string, JSONValue>): boolean {
  if (!cond) return true;
  if (cond.eq && cond.eq.length === 2 && typeof cond.eq[0] === 'string') {
    return valuesEqual(state[cond.eq[0]] ?? null, cond.eq[1]);
  }
  if (cond.neq && cond.neq.length === 2 && typeof cond.neq[0] === 'string') {
    return !valuesEqual(state[cond.neq[0]] ?? null, cond.neq[1]);
  }
  if (cond.truthy) return isTruthy(state[cond.truthy]);
  if (cond.falsy) return !isTruthy(state[cond.falsy]);
  return true;
}

function toneColor(tone?: string | null): string {
  switch (tone) {
    case 'secondary':
      return 'var(--secondary-ink)';
    case 'muted':
      return 'var(--tertiary-ink)';
    case 'accent':
      return 'var(--accent)';
    case 'success':
      return 'var(--success)';
    case 'warning':
      return 'var(--warning)';
    case 'danger':
      return 'var(--destructive)';
    default:
      return 'var(--ink)';
  }
}

function toneBg(tone?: string | null): string {
  switch (tone) {
    case 'success':
      return 'var(--success-soft)';
    case 'warning':
      return 'var(--warning-soft)';
    case 'danger':
      return 'var(--destructive-soft)';
    case 'accent':
      return 'var(--accent-soft)';
    default:
      return 'var(--surface-subtle)';
  }
}

function gapClass(spacing?: string | null): string {
  switch (spacing) {
    case 'xs':
      return 'gap-1.5';
    case 'md':
      return 'gap-3';
    case 'lg':
      return 'gap-4';
    default:
      return 'gap-2';
  }
}

const CHART_COLORS = [
  'var(--ink)',
  'var(--secondary-ink)',
  'var(--success)',
  'var(--warning)',
  'var(--destructive)',
];

const SDUIChart: React.FC<{ node: SDUINode }> = ({ node }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const points = node.series || [];
  const kind = node.kind || 'bar';
  const height = Math.min(280, Math.max(120, node.height || 170));
  const unit = node.unit || '';

  const groups = useMemo(() => {
    const map = new Map<string, SDUIChartPoint[]>();
    for (const p of points) {
      const g = p.group || '__default__';
      const arr = map.get(g) || [];
      arr.push(p);
      map.set(g, arr);
    }
    return Array.from(map.entries());
  }, [points]);

  const xs = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of points) {
      if (!seen.has(p.x)) {
        seen.add(p.x);
        out.push(p.x);
      }
    }
    return out;
  }, [points]);

  if (points.length === 0 || xs.length === 0) return null;

  const maxY = Math.max(...points.map((p) => p.y), 0.0001);
  const minY = Math.min(...points.map((p) => p.y), 0);
  const rangeY = Math.max(maxY - minY, 0.0001);

  const W = 520;
  const H = height;
  const padL = 44;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const xPos = (xIdx: number) =>
    xs.length <= 1 ? padL + plotW / 2 : padL + (xIdx / (xs.length - 1)) * plotW;
  const yPos = (val: number) => padT + plotH - ((val - minY) / rangeY) * plotH;

  const yTicks = [minY, minY + rangeY / 2, maxY];

  const formatTick = (n: number) => {
    if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1)}k`;
    if (Number.isInteger(n)) return String(n);
    return n.toFixed(1);
  };

  return (
    <div
      className="rounded-xl border p-3"
      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
    >
      {(node.title || node.label) && (
        <div className="mb-2 flex items-center justify-between text-[12px]">
          <span className="font-medium" style={{ color: 'var(--ink)' }}>
            {node.title || node.label}
          </span>
          {hoverIdx !== null && points[hoverIdx] && (
            <span className="font-mono text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
              {points[hoverIdx].x}: {points[hoverIdx].y}
              {unit}
            </span>
          )}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: `${height}px` }}>
        {/* Grid lines */}
        {yTicks.map((t, i) => {
          const y = yPos(t);
          return (
            <g key={i}>
              <line
                x1={padL}
                x2={W - padR}
                y1={y}
                y2={y}
                stroke="var(--hairline)"
                strokeWidth="1"
                strokeDasharray={i === 0 ? undefined : '3 3'}
              />
              <text
                x={padL - 6}
                y={y + 3.5}
                textAnchor="end"
                fontSize="10"
                fill="var(--tertiary-ink)"
                style={{ fontFamily: 'monospace' }}
              >
                {formatTick(t)}
              </text>
            </g>
          );
        })}

        {/* Bar chart */}
        {kind === 'bar' &&
          groups.map(([gName, gPts], gIdx) => {
            const gCount = groups.length;
            const slotW = plotW / xs.length;
            const barW = Math.max(4, Math.min(28, (slotW * 0.68) / gCount));
            const color = CHART_COLORS[gIdx % CHART_COLORS.length];
            const baseZero = yPos(Math.max(0, minY));
            return (
              <g key={gName}>
                {gPts.map((pt, idx) => {
                  const xi = xs.indexOf(pt.x);
                  const cx = padL + xi * slotW + slotW / 2;
                  const bx = cx - (gCount * barW) / 2 + gIdx * barW;
                  const py = yPos(pt.y);
                  const top = Math.min(py, baseZero);
                  const bh = Math.max(2, Math.abs(baseZero - py));
                  const globalIdx = points.indexOf(pt);
                  return (
                    <rect
                      key={`${gName}-${idx}`}
                      x={bx}
                      y={top}
                      width={barW - 1}
                      height={bh}
                      rx={3}
                      fill={color}
                      opacity={hoverIdx === globalIdx ? 1 : 0.85}
                      onMouseEnter={() => setHoverIdx(globalIdx)}
                      onMouseLeave={() => setHoverIdx(null)}
                    />
                  );
                })}
              </g>
            );
          })}

        {/* Line / Area chart */}
        {(kind === 'line' || kind === 'area') &&
          groups.map(([gName, gPts], gIdx) => {
            const color = CHART_COLORS[gIdx % CHART_COLORS.length];
            const coords = gPts.map((pt) => ({
              x: xPos(xs.indexOf(pt.x)),
              y: yPos(pt.y),
              pt,
              globalIdx: points.indexOf(pt),
            }));
            const linePath = coords
              .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
              .join(' ');
            const areaPath =
              coords.length > 0
                ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
                : '';
            return (
              <g key={gName}>
                {kind === 'area' && (
                  <path d={areaPath} fill={color} opacity={0.12} />
                )}
                <path
                  d={linePath}
                  fill="none"
                  stroke={color}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {coords.map((c, i) => (
                  <circle
                    key={i}
                    cx={c.x}
                    cy={c.y}
                    r={hoverIdx === c.globalIdx ? 4.5 : 2.8}
                    fill={color}
                    stroke="var(--bg)"
                    strokeWidth="1.5"
                    onMouseEnter={() => setHoverIdx(c.globalIdx)}
                    onMouseLeave={() => setHoverIdx(null)}
                  />
                ))}
              </g>
            );
          })}

        {/* X Axis labels */}
        {xs.map((label, i) => {
          const skip = xs.length > 8 ? Math.ceil(xs.length / 6) : 1;
          if (i % skip !== 0 && i !== xs.length - 1) return null;
          const slotW = plotW / xs.length;
          const x = kind === 'bar' ? padL + i * slotW + slotW / 2 : xPos(i);
          return (
            <text
              key={`${label}-${i}`}
              x={x}
              y={H - 8}
              textAnchor="middle"
              fontSize="10"
              fill="var(--tertiary-ink)"
            >
              {label.length > 10 ? `${label.slice(0, 9)}…` : label}
            </text>
          );
        })}
      </svg>

      {groups.length > 1 && (
        <div className="mt-1.5 flex flex-wrap gap-3 text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
          {groups.map(([gName], gIdx) => (
            <div key={gName} className="flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: CHART_COLORS[gIdx % CHART_COLORS.length] }}
              />
              <span>{gName === '__default__' ? '默认' : gName}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const SDUIRenderer: React.FC<SDUIRendererProps> = ({
  root,
  state,
  disabled = false,
  onStateChange,
  onSubmit,
}) => {
  const showToast = useChatStore((s) => s.showToast);

  const patchState = (patch: Record<string, JSONValue>) => {
    if (disabled) return;
    onStateChange({ ...state, ...patch });
  };

  const handleAction = (action?: SDUIAction | null) => {
    if (!action) return;
    switch (action.type) {
      case 'set_state': {
        if (action.patch && typeof action.patch === 'object') {
          patchState(action.patch);
        }
        break;
      }
      case 'toggle_state': {
        if (action.key) {
          patchState({ [action.key]: !isTruthy(state[action.key]) });
        }
        break;
      }
      case 'submit': {
        if (!disabled) {
          onSubmit(state, action.summary || null);
        }
        break;
      }
      case 'copy': {
        const txt = action.text || '';
        if (txt) {
          navigator.clipboard.writeText(txt).catch(() => {});
          showToast('已复制到剪贴板', 'success');
        }
        break;
      }
      case 'open_url': {
        const u = action.url || '';
        if (/^https?:\/\//i.test(u)) {
          if (isTauriRuntime()) {
            openUrl(u).catch(() => window.open(u, '_blank'));
          } else {
            window.open(u, '_blank', 'noopener,noreferrer');
          }
        }
        break;
      }
    }
  };

  const renderNode = (node: SDUINode, key: string): React.ReactNode => {
    if (!matchesCondition(node.when, state)) return null;
    const kids = (node.children || []).map((child, idx) =>
      renderNode(child, child.id || `${key}-${idx}`),
    );

    switch (node.type) {
      case 'vstack':
        return (
          <div key={key} className={`flex flex-col ${gapClass(node.spacing)}`}>
            {kids}
          </div>
        );

      case 'hstack':
        return (
          <div
            key={key}
            className={`flex items-center ${node.wrap ? 'flex-wrap' : ''} ${gapClass(node.spacing)}`}
          >
            {kids}
          </div>
        );

      case 'grid': {
        const cols = Math.min(4, Math.max(1, node.columns || 2));
        return (
          <div
            key={key}
            className={`grid ${gapClass(node.spacing)}`}
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
          >
            {kids}
          </div>
        );
      }

      case 'box': {
        const surface = node.surface || 'subtle';
        return (
          <div
            key={key}
            className={`flex flex-col ${gapClass(node.spacing)} ${
              surface === 'none' ? '' : 'rounded-xl border p-3.5'
            }`}
            style={
              surface === 'none'
                ? undefined
                : {
                    backgroundColor: surface === 'card' ? 'var(--surface)' : 'var(--bg)',
                    borderColor: 'var(--hairline)',
                  }
            }
          >
            {node.title && (
              <div className="text-[12.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                {node.title}
              </div>
            )}
            {kids}
          </div>
        );
      }

      case 'divider':
        return <hr key={key} className="my-1 border-0 border-t" style={{ borderColor: 'var(--hairline)' }} />;

      case 'text': {
        const st = node.style || 'body';
        const cls =
          st === 'title'
            ? 'text-[17px] font-semibold tracking-tight'
            : st === 'headline'
              ? 'text-[14px] font-semibold'
              : st === 'caption'
                ? 'text-[11.5px]'
                : st === 'mono'
                  ? 'font-mono-code text-[12px]'
                  : 'text-[13px] leading-relaxed';
        return (
          <div
            key={key}
            className={`whitespace-pre-wrap ${cls}`}
            style={{
              color: toneColor(node.tone),
              ...(node.lines
                ? {
                    display: '-webkit-box',
                    WebkitLineClamp: node.lines,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }
                : {}),
            }}
          >
            {node.text ?? node.label ?? ''}
          </div>
        );
      }

      case 'metric':
        return (
          <div
            key={key}
            className="rounded-xl border p-3"
            style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
          >
            <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
              {node.label || node.title || ''}
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                className="text-[21px] font-semibold tracking-tight"
                style={{ color: toneColor(node.tone) }}
              >
                {node.value ?? '—'}
              </span>
              {node.delta && (
                <span className="text-[11.5px] font-medium" style={{ color: toneColor(node.tone) }}>
                  {node.delta}
                </span>
              )}
            </div>
            {node.detail && (
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
                {node.detail}
              </div>
            )}
          </div>
        );

      case 'kv':
        return (
          <div key={key} className="flex items-start justify-between gap-4 py-1 text-[13px]">
            <span className="shrink-0" style={{ color: 'var(--secondary-ink)' }}>
              {node.label || node.title || ''}
            </span>
            <div className="text-right">
              <span className="font-medium" style={{ color: toneColor(node.tone) }}>
                {node.value ?? '—'}
              </span>
              {node.detail && (
                <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                  {node.detail}
                </div>
              )}
            </div>
          </div>
        );

      case 'badge':
        return (
          <span
            key={key}
            className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: toneBg(node.tone),
              color: toneColor(node.tone),
            }}
          >
            {node.text ?? node.label ?? node.value ?? ''}
          </span>
        );

      case 'progress': {
        const raw = typeof node.value === 'number' ? node.value : Number(node.value || 0);
        const pct = Math.min(100, Math.max(0, raw <= 1 ? raw * 100 : raw));
        return (
          <div key={key} className="space-y-1.5">
            {(node.label || node.detail) && (
              <div className="flex items-center justify-between text-[12px]">
                <span style={{ color: 'var(--secondary-ink)' }}>{node.label || ''}</span>
                <span className="font-mono text-[11.5px]" style={{ color: 'var(--ink)' }}>
                  {node.detail || `${Math.round(pct)}%`}
                </span>
              </div>
            )}
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--surface-subtle)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  backgroundColor: node.tone ? toneColor(node.tone) : 'var(--accent)',
                }}
              />
            </div>
          </div>
        );
      }

      case 'chart':
        return <SDUIChart key={key} node={node} />;

      case 'toggle': {
        const bind = node.bind || '';
        const checked = bind ? isTruthy(state[bind]) : false;
        return (
          <label
            key={key}
            className="flex cursor-pointer items-center justify-between gap-3 py-1 text-[13px]"
          >
            <div>
              <div style={{ color: 'var(--ink)' }}>{node.label || node.title || bind}</div>
              {node.detail && (
                <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                  {node.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={disabled || !bind}
              onClick={() => bind && patchState({ [bind]: !checked })}
              className="relative h-5.5 w-10 shrink-0 rounded-full transition-colors disabled:opacity-50"
              style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--sidebar-active)' }}
            >
              <span
                className={`absolute top-0.5 h-4.5 w-4.5 rounded-full transition-transform ${
                  checked ? 'left-5' : 'left-0.5'
                }`}
                style={{ backgroundColor: checked ? 'var(--on-accent)' : 'var(--surface)' }}
              />
            </button>
          </label>
        );
      }

      case 'choice': {
        const bind = node.bind || '';
        const options = node.options || [];
        const current = bind ? state[bind] : undefined;
        return (
          <div key={key} className="space-y-1.5">
            {node.label && (
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                {node.label}
              </div>
            )}
            <div className="flex flex-wrap gap-1.5">
              {options.map((opt) => {
                const active = node.multi
                  ? Array.isArray(current) && current.map(String).includes(opt)
                  : String(current ?? '') === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={disabled || !bind}
                    onClick={() => {
                      if (!bind) return;
                      if (node.multi) {
                        const arr = Array.isArray(current) ? current.map(String) : [];
                        const next = active ? arr.filter((x) => x !== opt) : [...arr, opt];
                        patchState({ [bind]: next });
                      } else {
                        patchState({ [bind]: opt });
                      }
                    }}
                    className="rounded-lg border px-3 py-1.5 text-[12.5px] transition-colors disabled:opacity-50"
                    style={{
                      backgroundColor: active ? 'var(--accent)' : 'var(--bg)',
                      color: active ? 'var(--on-accent)' : 'var(--ink)',
                      borderColor: active ? 'var(--accent)' : 'var(--hairline)',
                    }}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        );
      }

      case 'slider': {
        const bind = node.bind || '';
        const min = node.min ?? 0;
        const max = node.max ?? 100;
        const step = node.step ?? 1;
        const val = typeof state[bind] === 'number' ? (state[bind] as number) : min;
        return (
          <div key={key} className="space-y-1.5">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-medium" style={{ color: 'var(--ink)' }}>
                {node.label || bind}
              </span>
              <span className="font-mono text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                {val}
                {node.unit || ''}
              </span>
            </div>
            <input
              type="range"
              disabled={disabled || !bind}
              min={min}
              max={max}
              step={step}
              value={val}
              onChange={(e) => bind && patchState({ [bind]: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </div>
        );
      }

      case 'input': {
        const bind = node.bind || '';
        const val = typeof state[bind] === 'string' ? (state[bind] as string) : '';
        return (
          <div key={key} className="space-y-1.5">
            {node.label && (
              <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                {node.label}
              </div>
            )}
            {node.multiline ? (
              <textarea
                rows={3}
                disabled={disabled || !bind}
                value={val}
                placeholder={node.placeholder || ''}
                onChange={(e) => bind && patchState({ [bind]: e.target.value })}
                className="w-full resize-y rounded-lg border px-3 py-2 text-[13px] outline-none focus:border-[var(--border-focus)] disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg)',
                  color: 'var(--ink)',
                  borderColor: 'var(--hairline)',
                }}
              />
            ) : (
              <input
                type="text"
                disabled={disabled || !bind}
                value={val}
                placeholder={node.placeholder || ''}
                onChange={(e) => bind && patchState({ [bind]: e.target.value })}
                className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)] disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg)',
                  color: 'var(--ink)',
                  borderColor: 'var(--hairline)',
                }}
              />
            )}
          </div>
        );
      }

      case 'button': {
        const style = node.style || 'primary';
        const btnStyle: React.CSSProperties =
          style === 'destructive'
            ? { backgroundColor: 'var(--destructive)', color: '#fff' }
            : style === 'secondary'
              ? {
                  backgroundColor: 'var(--bg)',
                  color: 'var(--ink)',
                  border: '1px solid var(--hairline)',
                }
              : { backgroundColor: 'var(--accent)', color: 'var(--on-accent)' };
        return (
          <button
            key={key}
            type="button"
            disabled={disabled && node.action?.type === 'submit'}
            onClick={() => handleAction(node.action)}
            className="inline-flex h-8.5 w-fit items-center justify-center rounded-lg px-3.5 text-[12.5px] font-medium transition-opacity hover:opacity-90 disabled:opacity-45"
            style={btnStyle}
          >
            {node.label || node.text || '执行'}
          </button>
        );
      }

      default:
        if (kids.length > 0) {
          return (
            <div key={key} className="space-y-2">
              {kids}
            </div>
          );
        }
        return node.text ? (
          <div key={key} className="text-[12.5px]" style={{ color: 'var(--secondary-ink)' }}>
            {node.text}
          </div>
        ) : null;
    }
  };

  return <div className="space-y-2.5">{renderNode(root, root.id || 'sdui-root')}</div>;
};
