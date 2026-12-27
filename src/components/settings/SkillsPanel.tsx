import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { SkillDetailItem, SkillItem } from '../../types/xuyu';

const SOURCE_LABEL: Record<string, string> = {
  builtin: '内置',
  global: '全局',
  user: '自定义',
};

export const SkillsPanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const showToast = useChatStore((s) => s.showToast);

  const [skills, setSkills] = useState<SkillItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<SkillDetailItem | null>(null);
  const [creating, setCreating] = useState(false);

  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [formAliases, setFormAliases] = useState('');
  const [formContent, setFormContent] = useState('');
  const [formRequiresFull, setFormRequiresFull] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await xuyuAPI.listSkills(getAPICtx());
      setSkills(list);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [getAPICtx, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openSkill = async (s: SkillItem) => {
    setCreating(false);
    try {
      const detail = await xuyuAPI.getSkill(getAPICtx(), s.name);
      setSelected(detail);
      setFormName(detail.name);
      setFormDesc(detail.description);
      setFormAliases((detail.aliases || []).join(', '));
      setFormContent(detail.content);
      setFormRequiresFull(detail.requires_full);
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  const handleToggle = async (s: SkillItem) => {
    try {
      await xuyuAPI.toggleSkill(getAPICtx(), s.name, !s.enabled);
      setSkills((prev) => prev.map((it) => (it.name === s.name ? { ...it, enabled: !it.enabled } : it)));
      if (selected?.name === s.name) setSelected({ ...selected, enabled: !selected.enabled });
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim() || !formContent.trim()) return;
    setSaving(true);
    try {
      const res = await xuyuAPI.saveSkill(getAPICtx(), {
        name: formName.trim(),
        description: formDesc.trim(),
        aliases: formAliases.trim(),
        content: formContent,
        requires_full: formRequiresFull,
        enabled: true,
      });
      showToast(res.message || '技能已保存', 'success');
      setCreating(false);
      await load();
      if (res.skill) {
        const d = await xuyuAPI.getSkill(getAPICtx(), res.skill.name);
        setSelected(d);
      }
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (name: string) => {
    if (!window.confirm(`确定删除自定义技能「${name}」吗？`)) return;
    try {
      await xuyuAPI.deleteSkill(getAPICtx(), name);
      setSelected(null);
      showToast('已删除技能', 'info');
      void load();
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  const canEdit = creating || Boolean(selected?.editable);

  return (
    <div className="flex h-full min-h-[420px] gap-4">
      {/* Left List */}
      <div className="flex w-[220px] shrink-0 flex-col space-y-2">
        <button
          type="button"
          onClick={() => {
            setCreating(true);
            setSelected(null);
            setFormName('');
            setFormDesc('');
            setFormAliases('');
            setFormContent('');
            setFormRequiresFull(false);
          }}
          className="flex h-8.5 w-full items-center justify-center gap-1.5 rounded-lg text-[12.5px] font-medium"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          <Plus className="h-3.5 w-3.5" />
          新建自定义技能
        </button>

        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
          {loading ? (
            <div className="py-8 text-center text-[12px]" style={{ color: 'var(--tertiary-ink)' }}>
              <Loader2 className="mx-auto h-4 w-4 animate-spin" />
            </div>
          ) : (
            skills.map((s) => {
              const active = !creating && selected?.name === s.name;
              return (
                <div
                  key={s.name}
                  onClick={() => void openSkill(s)}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--sidebar-active)' : 'var(--bg)',
                    borderColor: active ? 'var(--border-focus)' : 'var(--hairline)',
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-mono text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
                      {s.name}
                    </div>
                    <div className="text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {SOURCE_LABEL[s.source] || s.source}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={s.enabled}
                    onClick={(e) => e.stopPropagation()}
                    onChange={() => void handleToggle(s)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right Viewer / Editor */}
      <div
        className="min-w-0 flex-1 overflow-y-auto rounded-xl border p-4"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
      >
        {!creating && !selected ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            <BookOpen className="mb-2 h-6 w-6 opacity-40" />
            选择左侧技能查看说明，或新建自定义技能
          </div>
        ) : (
          <form onSubmit={handleSave} className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
                {creating ? '新建技能' : selected?.name}
                {selected && (
                  <span
                    className="ml-2 rounded px-1.5 py-0.5 text-[10.5px] font-normal"
                    style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}
                  >
                    {SOURCE_LABEL[selected.source] || selected.source}
                    {!selected.editable ? ' · 只读' : ''}
                  </span>
                )}
              </div>
              {selected?.editable && (
                <button
                  type="button"
                  onClick={() => void handleDelete(selected.name)}
                  className="flex items-center gap-1 rounded px-2 py-1 text-[11.5px] hover:bg-[var(--destructive-soft)]"
                  style={{ color: 'var(--destructive)' }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  删除
                </button>
              )}
            </div>

            {creating && (
              <input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="技能标识（英文小写/连字符，如 my-report）"
                className="h-8.5 w-full rounded-lg border px-2.5 font-mono-code text-[12.5px] outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
            )}

            <input
              disabled={!canEdit}
              value={formDesc}
              onChange={(e) => setFormDesc(e.target.value)}
              placeholder="简短描述（触发场景）"
              className="h-8.5 w-full rounded-lg border px-2.5 text-[12.5px] outline-none disabled:opacity-75"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            />

            {canEdit && (
              <div className="flex items-center gap-3">
                <input
                  value={formAliases}
                  onChange={(e) => setFormAliases(e.target.value)}
                  placeholder="触发别名（逗号分隔，可选）"
                  className="h-8 flex-1 rounded-lg border px-2.5 text-[12px] outline-none"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
                <label className="flex shrink-0 items-center gap-1.5 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                  <input
                    type="checkbox"
                    checked={formRequiresFull}
                    onChange={(e) => setFormRequiresFull(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--accent)]"
                  />
                  需完整权限
                </label>
              </div>
            )}

            <textarea
              disabled={!canEdit}
              rows={13}
              value={formContent}
              onChange={(e) => setFormContent(e.target.value)}
              placeholder="输入 SKILL.md 指令内容…"
              className="w-full resize-y rounded-lg border p-3 font-mono-code text-[12px] leading-relaxed outline-none disabled:opacity-85"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            />

            {canEdit && (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || !formName.trim() || !formContent.trim()}
                  className="flex h-8.5 items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-medium disabled:opacity-45"
                  style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                >
                  <Save className="h-3.5 w-3.5" />
                  {saving ? '保存中…' : '保存技能'}
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
