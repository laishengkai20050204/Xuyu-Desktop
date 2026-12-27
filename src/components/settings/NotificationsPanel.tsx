import React, { useEffect, useState } from 'react';
import { Bell, Loader2, Save, Send } from 'lucide-react';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { NotificationSettings } from '../../types/xuyu';

export const NotificationsPanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const showToast = useChatStore((s) => s.showToast);

  const [form, setForm] = useState<NotificationSettings>({
    bark_enabled: false,
    bark_url: '',
    bark_group: '絮语',
    bark_min_seconds: 0,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    xuyuAPI
      .getNotifications(getAPICtx())
      .then((res) => setForm(res))
      .catch((e) => showToast((e as Error).message, 'error'))
      .finally(() => setLoading(false));
  }, [getAPICtx, showToast]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const next = await xuyuAPI.updateNotifications(getAPICtx(), form);
      setForm(next);
      showToast('推送设置已保存', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      await xuyuAPI.testNotification(getAPICtx(), form.bark_url, form.bark_group);
      showToast('测试推送已发送，请查看手机通知', 'success');
    } catch (err) {
      showToast((err as Error).message, 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
        <Loader2 className="h-4 w-4 animate-spin" />
        加载通知设置…
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex items-center justify-between rounded-xl border p-4" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
        <div className="flex items-center gap-3">
          <Bell className="h-4.5 w-4.5 opacity-70" />
          <div>
            <div className="text-[13.5px] font-medium" style={{ color: 'var(--ink)' }}>
              启用 Bark 后台推送
            </div>
            <div className="text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
              长任务完成后自动推送到你的 iPhone / iPad
            </div>
          </div>
        </div>
        <input
          type="checkbox"
          checked={form.bark_enabled}
          onChange={(e) => setForm({ ...form, bark_enabled: e.target.checked })}
          className="h-4 w-4 accent-[var(--accent)]"
        />
      </div>

      <div className="space-y-1.5">
        <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
          Bark 推送地址
        </label>
        <input
          value={form.bark_url}
          onChange={(e) => setForm({ ...form, bark_url: e.target.value })}
          placeholder="https://api.day.app/你的Key/"
          className="h-9.5 w-full rounded-lg border px-3 font-mono-code text-[12.5px] outline-none focus:border-[var(--border-focus)]"
          style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
            通知分组名称
          </label>
          <input
            value={form.bark_group}
            onChange={(e) => setForm({ ...form, bark_group: e.target.value })}
            className="h-9 w-full rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
            style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
            最小触发耗时（秒）
          </label>
          <input
            type="number"
            min="0"
            value={form.bark_min_seconds}
            onChange={(e) => setForm({ ...form, bark_min_seconds: Math.max(0, Number(e.target.value) || 0) })}
            className="h-9 w-full rounded-lg border px-3 font-mono text-[13px] outline-none focus:border-[var(--border-focus)]"
            style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
          />
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        <button
          type="button"
          disabled={testing || !form.bark_url.trim()}
          onClick={() => void handleTest()}
          className="flex h-8.5 items-center gap-1.5 rounded-lg border px-3.5 text-[12.5px] font-medium hover:bg-[var(--surface-subtle)] disabled:opacity-45"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
        >
          <Send className="h-3.5 w-3.5" />
          {testing ? '发送中…' : '发送测试通知'}
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex h-8.5 items-center gap-1.5 rounded-lg px-4 text-[12.5px] font-medium disabled:opacity-45"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? '保存中…' : '保存设置'}
        </button>
      </div>
    </form>
  );
};
