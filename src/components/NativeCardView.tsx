import React, { useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Download,
  FileText,
  Maximize2,
  Pin,
  PinOff,
  Square,
} from 'lucide-react';
import { saveBytesToDisk } from '../api/fileCache';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { ArtifactCard, FormField, JSONValue } from '../types/xuyu';
import { SDUIRenderer } from './SDUIRenderer';

interface NativeCardViewProps {
  card: ArtifactCard;
}

export const NativeCardView: React.FC<NativeCardViewProps> = ({ card }) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const accountArtifacts = useChatStore((s) => s.accountArtifacts);
  const syncArtifactState = useChatStore((s) => s.syncArtifactState);
  const submitArtifact = useChatStore((s) => s.submitArtifact);
  const togglePinArtifact = useChatStore((s) => s.togglePinArtifact);
  const openPreview = useChatStore((s) => s.openPreview);
  const showToast = useChatStore((s) => s.showToast);

  const [formState, setFormState] = useState<Record<string, JSONValue>>(() => {
    const init: Record<string, JSONValue> = { ...(card.state || {}) };
    if (card.fields) {
      for (const f of card.fields) {
        if (!(f.id in init) && f.default !== undefined && f.default !== null) {
          init[f.id] = f.default;
        }
      }
    }
    return init;
  });
  const [submitting, setSubmitting] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  const isPinned =
    card.scope === 'account' || accountArtifacts.some((a) => a.id === card.id);
  const isSubmitted = card.status === 'submitted';

  const items = card.items || [];
  const docText = card.doc?.markdown || '';
  const wordCount = card.doc?.word_count || docText.length;

  const updateChecklist = (idx: number) => {
    const cur = { ...(card.state || {}) };
    const checkedMap =
      cur.checked && typeof cur.checked === 'object' && !Array.isArray(cur.checked)
        ? { ...(cur.checked as Record<string, JSONValue>) }
        : {};
    const key = String(idx);
    const baseChecked = items[idx]?.checked ?? false;
    const prevVal = key in checkedMap ? Boolean(checkedMap[key]) : baseChecked;
    checkedMap[key] = !prevVal;
    cur.checked = checkedMap;
    syncArtifactState(card.id, cur);
  };

  const handleFormChange = (field: FormField, val: JSONValue) => {
    if (isSubmitted && card.mode === 'prompt') return;
    const next = { ...formState, [field.id]: val };
    setFormState(next);
    syncArtifactState(card.id, next);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitted && card.mode === 'prompt') return;
    setSubmitting(true);
    try {
      await submitArtifact(card.id, formState);
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportDoc = async (fmt: 'docx' | 'pdf' | 'md') => {
    setExporting(fmt);
    try {
      const { bytes, filename, contentType } = await xuyuAPI.exportLiveDoc(
        { baseURL, token },
        card.id,
        fmt,
      );
      const saved = await saveBytesToDisk(bytes, filename, contentType);
      if (saved) showToast(`已导出 ${filename}`, 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setExporting(null);
    }
  };

  const checkedStateMap = useMemo(() => {
    const c = card.state?.checked;
    if (c && typeof c === 'object' && !Array.isArray(c)) {
      return c as Record<string, JSONValue>;
    }
    return {};
  }, [card.state]);

  return (
    <div
      className="my-3 overflow-hidden rounded-xl border"
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--hairline)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-2.5"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface-subtle)' }}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {card.type === 'doc' && <FileText className="h-3.5 w-3.5 opacity-70" />}
            <span className="truncate text-[13px] font-semibold" style={{ color: 'var(--ink)' }}>
              {card.title}
            </span>
            {isSubmitted && (
              <span
                className="flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px] font-medium"
                style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}
              >
                <Check className="h-3 w-3" />
                已提交
              </span>
            )}
          </div>
          {card.description && (
            <p className="mt-0.5 text-[11.5px]" style={{ color: 'var(--secondary-ink)' }}>
              {card.description}
            </p>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          {!(card.type === 'form' && card.mode === 'prompt') && (
            <button
              type="button"
              onClick={() => void togglePinArtifact(card.id, !isPinned, { title: card.title })}
              title={isPinned ? '从常驻工件移除' : '固定到常驻工件'}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface)]"
              style={{ color: isPinned ? 'var(--ink)' : 'var(--tertiary-ink)' }}
            >
              {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
            </button>
          )}
          {(card.type === 'doc' || card.type === 'sdui') && (
            <button
              type="button"
              onClick={() => openPreview({ type: 'artifact-card', card })}
              title="在右侧展开"
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface)]"
              style={{ color: 'var(--tertiary-ink)' }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Body by type */}
      <div className="p-4">
        {card.type === 'metrics' && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {items.map((it, idx) => (
              <div
                key={`${it.label}-${idx}`}
                className="rounded-lg border p-3"
                style={{
                  backgroundColor: 'var(--bg)',
                  borderColor: 'var(--hairline)',
                }}
              >
                <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                  {it.label}
                </div>
                <div className="mt-1 text-[20px] font-semibold tracking-tight" style={{ color: 'var(--ink)' }}>
                  {it.value ?? '—'}
                </div>
                {it.detail && (
                  <div className="mt-0.5 text-[11px]" style={{ color: 'var(--secondary-ink)' }}>
                    {it.detail}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {card.type === 'key_value' && (
          <div className="divide-y" style={{ borderColor: 'var(--hairline)' }}>
            {items.map((it, idx) => (
              <div
                key={`${it.label}-${idx}`}
                className="flex items-start justify-between gap-4 py-2 first:pt-0 last:pb-0 text-[13px]"
              >
                <span className="shrink-0" style={{ color: 'var(--secondary-ink)' }}>
                  {it.label}
                </span>
                <div className="text-right">
                  <span className="font-medium" style={{ color: 'var(--ink)' }}>
                    {it.value ?? '—'}
                  </span>
                  {it.detail && (
                    <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {it.detail}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {card.type === 'checklist' && (
          <div className="space-y-2">
            {items.map((it, idx) => {
              const key = String(idx);
              const checked = key in checkedStateMap ? Boolean(checkedStateMap[key]) : Boolean(it.checked);
              return (
                <button
                  key={`${it.label}-${idx}`}
                  type="button"
                  onClick={() => updateChecklist(idx)}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                >
                  {checked ? (
                    <CheckSquare className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--ink)' }} />
                  ) : (
                    <Square className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--tertiary-ink)' }} />
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[13px] ${checked ? 'line-through opacity-55' : ''}`}
                      style={{ color: 'var(--ink)' }}
                    >
                      {it.label}
                    </div>
                    {it.detail && (
                      <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                        {it.detail}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {card.type === 'doc' && (
          <div className="space-y-3">
            <div
              className="line-clamp-5 whitespace-pre-wrap text-[13px] leading-relaxed"
              style={{ color: 'var(--secondary-ink)' }}
            >
              {docText.slice(0, 420)}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--hairline)' }}>
              <span className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                约 {wordCount} 字 · 支持按段批注与轻编辑
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openPreview({ type: 'artifact-card', card })}
                  className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
                >
                  阅读与批注
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExportDoc('pdf')}
                  className="rounded-lg border px-2.5 py-1 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                  style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
                >
                  {exporting === 'pdf' ? '导出中' : 'PDF'}
                </button>
                <button
                  type="button"
                  disabled={exporting !== null}
                  onClick={() => void handleExportDoc('docx')}
                  className="flex items-center gap-1 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-opacity disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  <Download className="h-3 w-3" />
                  {exporting === 'docx' ? '导出中' : '导出 Word'}
                </button>
              </div>
            </div>
          </div>
        )}

        {card.type === 'form' && card.fields && (
          <form onSubmit={handleFormSubmit} className="space-y-4">
            {card.fields.map((f) => (
              <FormFieldControl
                key={f.id}
                field={f}
                value={formState[f.id]}
                disabled={isSubmitted && card.mode === 'prompt'}
                onChange={(val) => handleFormChange(f, val)}
              />
            ))}
            {!(isSubmitted && card.mode === 'prompt') && (
              <div className="flex justify-end pt-1">
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg px-4 py-1.5 text-[13px] font-medium transition-all disabled:opacity-50"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  {submitting ? '正在提交…' : card.submit_label || '提交'}
                </button>
              </div>
            )}
          </form>
        )}

        {card.type === 'sdui' && card.ui && (
          <SDUIRenderer
            artifactId={card.id}
            root={card.ui}
            state={(card.state as Record<string, JSONValue>) || {}}
            disabled={isSubmitted && card.mode === 'prompt'}
            onStateChange={(next) => syncArtifactState(card.id, next)}
            onSubmit={(st, summary) => void submitArtifact(card.id, st, summary)}
          />
        )}
      </div>
    </div>
  );
};

interface FormFieldControlProps {
  field: FormField;
  value: JSONValue | undefined;
  disabled: boolean;
  onChange: (val: JSONValue) => void;
}

const FormFieldControl: React.FC<FormFieldControlProps> = ({
  field,
  value,
  disabled,
  onChange,
}) => {
  const options = field.options || [];

  return (
    <div className="space-y-1.5">
      <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
        {field.label}
        {field.required && (
          <span className="ml-0.5" style={{ color: 'var(--destructive)' }}>
            *
          </span>
        )}
      </div>

      {field.type === 'single_choice' && (
        <div className="flex flex-wrap gap-1.5">
          {options.map((opt) => {
            const active = value === opt;
            return (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                onClick={() => onChange(opt)}
                className="rounded-lg border px-3 py-1.5 text-[12.5px] transition-colors disabled:opacity-60"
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
      )}

      {field.type === 'multi_choice' && (
        <div className="flex flex-wrap gap-1.5">
          {options.map((opt) => {
            const arr = Array.isArray(value) ? value.map(String) : [];
            const active = arr.includes(opt);
            return (
              <button
                key={opt}
                type="button"
                disabled={disabled}
                onClick={() => {
                  const next = active ? arr.filter((x) => x !== opt) : [...arr, opt];
                  onChange(next);
                }}
                className="rounded-lg border px-3 py-1.5 text-[12.5px] transition-colors disabled:opacity-60"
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
      )}

      {field.type === 'text' && (
        <input
          type="text"
          disabled={disabled}
          value={typeof value === 'string' ? value : ''}
          placeholder={field.placeholder || ''}
          onChange={(e) => onChange(e.target.value)}
          className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none disabled:opacity-60 focus:border-[var(--border-focus)]"
          style={{
            backgroundColor: 'var(--bg)',
            color: 'var(--ink)',
            borderColor: 'var(--hairline)',
          }}
        />
      )}

      {field.type === 'toggle' && (
        <label className="inline-flex items-center gap-2 text-[12.5px]" style={{ color: 'var(--secondary-ink)' }}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={Boolean(value)}
            onChange={(e) => onChange(e.target.checked)}
            className="h-4 w-4 accent-[var(--accent)]"
          />
          <span>{value ? '是' : '否'}</span>
        </label>
      )}

      {field.type === 'slider' && (
        <div className="flex items-center gap-3">
          <input
            type="range"
            disabled={disabled}
            min={field.min ?? 0}
            max={field.max ?? 100}
            step={field.step ?? 1}
            value={typeof value === 'number' ? value : field.min ?? 0}
            onChange={(e) => onChange(Number(e.target.value))}
            className="flex-1 accent-[var(--accent)]"
          />
          <span className="min-w-[48px] text-right font-mono text-[12.5px]" style={{ color: 'var(--ink)' }}>
            {typeof value === 'number' ? value : field.min ?? 0}
            {field.unit || ''}
          </span>
        </div>
      )}
    </div>
  );
};
