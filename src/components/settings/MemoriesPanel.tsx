import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { MemoryCategory, MemoryItem, MemorySettings } from '../../types/xuyu';

const CATEGORIES: { id: 'all' | MemoryCategory; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'preference', label: '偏好' },
  { id: 'profile', label: '背景' },
  { id: 'project', label: '项目' },
  { id: 'rule', label: '约定' },
];

const CAT_LABEL: Record<string, string> = {
  preference: '偏好',
  profile: '背景',
  project: '项目',
  rule: '约定',
};

export const MemoriesPanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const showToast = useChatStore((s) => s.showToast);

  const [items, setItems] = useState<MemoryItem[]>([]);
  const [settings, setSettings] = useState<MemorySettings>({ enabled: true, auto_save: true });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<'all' | MemoryCategory>('all');

  const [newContent, setNewContent] = useState('');
  const [newCat, setNewCat] = useState<MemoryCategory>('preference');
  const [extracting, setExtracting] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await xuyuAPI.listMemories(getAPICtx(), query, category);
      setItems(res.data || []);
      setSettings(res.settings);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [getAPICtx, query, category, showToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

  const patchSettings = async (patch: Partial<MemorySettings>) => {
    try {
      const next = await xuyuAPI.updateMemorySettings(getAPICtx(), patch);
      setSettings(next);
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    try {
      await xuyuAPI.createMemory(getAPICtx(), newContent.trim(), newCat, false);
      setNewContent('');
      showToast('已添加记忆', 'success');
      void load();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleExtract = async () => {
    setExtracting(true);
    try {
      const res = await xuyuAPI.extractMemories(getAPICtx(), activeConvId, true);
      showToast(
        res.message || `提炼完成：新增 ${res.added ?? 0} 条，更新 ${res.updated ?? 0} 条`,
        'success',
      );
      void load();
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (!editContent.trim()) return;
    try {
      await xuyuAPI.updateMemory(getAPICtx(), id, { content: editContent.trim() });
      setEditingId(null);
      void load();
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Master Switches */}
      <div
        className="grid grid-cols-2 gap-3 rounded-xl border p-3.5"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
      >
        <label className="flex cursor-pointer items-center justify-between text-[13px]">
          <span style={{ color: 'var(--ink)' }}>启用长期记忆</span>
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(e) => void patchSettings({ enabled: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>
        <label className="flex cursor-pointer items-center justify-between text-[13px]">
          <span style={{ color: 'var(--ink)' }}>对话后自动提炼</span>
          <input
            type="checkbox"
            checked={settings.auto_save}
            onChange={(e) => void patchSettings({ auto_save: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>
      </div>

      {/* Add Form */}
      <form onSubmit={handleAdd} className="flex gap-2">
        <select
          value={newCat}
          onChange={(e) => setNewCat(e.target.value as MemoryCategory)}
          className="h-9 rounded-lg border px-2 text-[12.5px] outline-none"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
        >
          {CATEGORIES.filter((c) => c.id !== 'all').map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        <input
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          placeholder="新增一条长期记忆…"
          className="h-9 flex-1 rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
        />
        <button
          type="submit"
          disabled={!newContent.trim()}
          className="flex h-9 items-center gap-1 rounded-lg px-3 text-[12.5px] font-medium disabled:opacity-40"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          添加
        </button>
      </form>

      {/* Filter & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className="rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors"
                style={{
                  backgroundColor: active ? 'var(--accent)' : 'var(--surface-subtle)',
                  color: active ? 'var(--on-accent)' : 'var(--secondary-ink)',
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={extracting}
            onClick={() => void handleExtract()}
            className="flex h-7.5 items-center gap-1 rounded-lg border px-2.5 text-[11.5px] font-medium hover:bg-[var(--surface-subtle)] disabled:opacity-50"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
          >
            {extracting ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
            从对话提炼
          </button>
          {items.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                if (!window.confirm('确定清空全部长期记忆吗？此操作不可恢复。')) return;
                await xuyuAPI.clearMemories(getAPICtx());
                void load();
              }}
              className="h-7.5 rounded-lg px-2 text-[11.5px] hover:bg-[var(--destructive-soft)]"
              style={{ color: 'var(--destructive)' }}
            >
              清空
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div
        className="flex h-8.5 items-center gap-2 rounded-lg border px-2.5"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
      >
        <Search className="h-3.5 w-3.5 opacity-50" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索记忆内容…"
          className="flex-1 bg-transparent text-[12.5px] outline-none placeholder:text-[var(--tertiary-ink)]"
          style={{ color: 'var(--ink)' }}
        />
      </div>

      {/* List */}
      <div className="space-y-2">
        {loading ? (
          <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            加载中…
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            暂无匹配的长期记忆
          </div>
        ) : (
          items.map((m) => (
            <div
              key={m.id}
              className="flex items-start gap-2.5 rounded-xl border px-3 py-2.5"
              style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
            >
              <span
                className="mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium"
                style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}
              >
                {CAT_LABEL[m.category] || m.category}
              </span>
              {editingId === m.id ? (
                <div className="flex flex-1 items-center gap-1.5">
                  <input
                    autoFocus
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleSaveEdit(m.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="h-7.5 flex-1 rounded border px-2 text-[12.5px] outline-none"
                    style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--border-focus)' }}
                  />
                  <button type="button" onClick={() => void handleSaveEdit(m.id)} style={{ color: 'var(--success)' }}>
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => setEditingId(null)} style={{ color: 'var(--tertiary-ink)' }}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <span className="flex-1 text-[13px] leading-relaxed" style={{ color: 'var(--ink)' }}>
                    {m.content}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await xuyuAPI.updateMemory(getAPICtx(), m.id, { pinned: !m.pinned });
                        void load();
                      }}
                      className="rounded p-1 hover:bg-[var(--surface-subtle)]"
                      style={{ color: m.pinned ? 'var(--ink)' : 'var(--tertiary-ink)' }}
                    >
                      {m.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(m.id);
                        setEditContent(m.content);
                      }}
                      className="rounded p-1 hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--tertiary-ink)' }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await xuyuAPI.deleteMemory(getAPICtx(), m.id);
                        void load();
                      }}
                      className="rounded p-1 hover:bg-[var(--destructive-soft)]"
                      style={{ color: 'var(--destructive)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};
