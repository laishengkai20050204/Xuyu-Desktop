import React, { useEffect, useState } from 'react';
import {
  ExternalLink,
  Layers,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { DEFAULT_SERVER } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  userAvatarLetter,
  userBadgeText,
  userDisplayName,
  type AppearanceMode,
} from '../types/xuyu';

export const SettingsModal: React.FC = () => {
  const open = useChatStore((s) => s.settingsOpen);
  const tab = useChatStore((s) => s.settingsTab);
  const openSettings = useChatStore((s) => s.openSettings);
  const closeSettings = useChatStore((s) => s.closeSettings);
  const accountArtifacts = useChatStore((s) => s.accountArtifacts);
  const refreshAccountArtifacts = useChatStore((s) => s.refreshAccountArtifacts);
  const deleteAccountArtifact = useChatStore((s) => s.deleteAccountArtifact);
  const openPreview = useChatStore((s) => s.openPreview);
  const resetAll = useChatStore((s) => s.resetAll);

  const user = useSettingsStore((s) => s.user);
  const baseURL = useSettingsStore((s) => s.baseURL);
  const setBaseURL = useSettingsStore((s) => s.setBaseURL);
  const appearance = useSettingsStore((s) => s.appearance);
  const setAppearance = useSettingsStore((s) => s.setAppearance);
  const systemPrompt = useSettingsStore((s) => s.systemPrompt);
  const setSystemPrompt = useSettingsStore((s) => s.setSystemPrompt);
  const logout = useSettingsStore((s) => s.logout);
  const updateUser = useSettingsStore((s) => s.updateUser);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (open && tab === 'artifacts') {
      void refreshAccountArtifacts();
    }
  }, [open, tab, refreshAccountArtifacts]);

  if (!open) return null;

  const handleChangePw = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      const res = await xuyuAPI.changePassword(getAPICtx(), oldPw, newPw, false);
      updateUser(res.user, res.token);
      setOldPw('');
      setNewPw('');
      setPwMsg({ ok: true, text: '密码已更新。' });
    } catch (err) {
      setPwMsg({ ok: false, text: (err as Error).message });
    }
  };

  const navItems: { id: 'account' | 'appearance' | 'artifacts'; label: string; icon: React.ReactNode }[] = [
    { id: 'account', label: '账号与连接', icon: <User className="h-4 w-4" /> },
    { id: 'appearance', label: '外观与提示词', icon: <Palette className="h-4 w-4" /> },
    { id: 'artifacts', label: '常驻工件', icon: <Layers className="h-4 w-4" /> },
  ];

  const appearanceOptions: { id: AppearanceMode; label: string; icon: React.ReactNode }[] = [
    { id: 'system', label: '跟随系统', icon: <Monitor className="h-4 w-4" /> },
    { id: 'light', label: '浅色纸白', icon: <Sun className="h-4 w-4" /> },
    { id: 'dark', label: '深邃曜石', icon: <Moon className="h-4 w-4" /> },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onClick={closeSettings}
    >
      <div
        className="animate-modal-in flex h-[540px] w-full max-w-[700px] overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Nav */}
        <div
          className="flex w-[190px] shrink-0 flex-col border-r p-3"
          style={{ backgroundColor: 'var(--sidebar)', borderColor: 'var(--hairline)' }}
        >
          <div className="mb-3 px-2 text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
            设置
          </div>
          <div className="space-y-1">
            {navItems.map((it) => {
              const active = tab === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => openSettings(it.id)}
                  className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--sidebar-active)' : 'transparent',
                    color: active ? 'var(--ink)' : 'var(--secondary-ink)',
                  }}
                >
                  {it.icon}
                  <span>{it.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Body */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div
            className="flex h-12 shrink-0 items-center justify-between border-b px-5"
            style={{ borderColor: 'var(--hairline)' }}
          >
            <span className="text-[14px] font-medium" style={{ color: 'var(--ink)' }}>
              {navItems.find((n) => n.id === tab)?.label}
            </span>
            <button
              type="button"
              onClick={closeSettings}
              className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
              style={{ color: 'var(--tertiary-ink)' }}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5 space-y-6">
            {tab === 'account' && (
              <>
                <div
                  className="flex items-center gap-3.5 rounded-xl border p-4"
                  style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
                >
                  <div
                    className="flex h-11 w-11 items-center justify-center rounded-full text-[16px] font-semibold"
                    style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                  >
                    {userAvatarLetter(user)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-semibold" style={{ color: 'var(--ink)' }}>
                      {userDisplayName(user)}
                    </div>
                    <div className="text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                      {userBadgeText(user)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      resetAll();
                      logout();
                      closeSettings();
                    }}
                    className="flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12.5px] font-medium hover:bg-[var(--destructive-soft)]"
                    style={{ borderColor: 'var(--hairline)', color: 'var(--destructive)' }}
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    退出登录
                  </button>
                </div>

                <div className="space-y-2">
                  <label className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                    后端服务器地址
                  </label>
                  <input
                    value={baseURL}
                    onChange={(e) => setBaseURL(e.target.value)}
                    className="h-9.5 w-full rounded-lg border px-3 font-mono-code text-[12.5px] outline-none focus:border-[var(--border-focus)]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      color: 'var(--ink)',
                      borderColor: 'var(--hairline)',
                    }}
                  />
                  {baseURL !== DEFAULT_SERVER && (
                    <button
                      type="button"
                      onClick={() => setBaseURL(DEFAULT_SERVER)}
                      className="text-[12px] hover:underline"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      恢复默认：{DEFAULT_SERVER}
                    </button>
                  )}
                </div>

                <form onSubmit={handleChangePw} className="space-y-2.5 border-t pt-5" style={{ borderColor: 'var(--hairline)' }}>
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                    修改登录密码
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="password"
                      placeholder="原密码"
                      value={oldPw}
                      onChange={(e) => setOldPw(e.target.value)}
                      className="h-9 rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                    />
                    <input
                      type="password"
                      placeholder="新密码（≥ 6 位）"
                      value={newPw}
                      onChange={(e) => setNewPw(e.target.value)}
                      className="h-9 rounded-lg border px-3 text-[13px] outline-none focus:border-[var(--border-focus)]"
                      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span
                      className="text-[12px]"
                      style={{ color: pwMsg?.ok ? 'var(--success)' : 'var(--destructive)' }}
                    >
                      {pwMsg?.text || ''}
                    </span>
                    <button
                      type="submit"
                      disabled={newPw.length < 6}
                      className="rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium disabled:opacity-40"
                      style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                    >
                      更新密码
                    </button>
                  </div>
                </form>
              </>
            )}

            {tab === 'appearance' && (
              <>
                <div className="space-y-2.5">
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                    外观主题（实时同步至交互式 HTML 工件）
                  </div>
                  <div className="grid grid-cols-3 gap-2.5">
                    {appearanceOptions.map((opt) => {
                      const active = appearance === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setAppearance(opt.id)}
                          className="flex flex-col items-center gap-2 rounded-xl border p-4 text-[12.5px] font-medium transition-colors"
                          style={{
                            backgroundColor: active ? 'var(--sidebar-active)' : 'var(--bg)',
                            borderColor: active ? 'var(--accent)' : 'var(--hairline)',
                            color: 'var(--ink)',
                          }}
                        >
                          {opt.icon}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t pt-5" style={{ borderColor: 'var(--hairline)' }}>
                  <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                    全局系统提示词（可选）
                  </div>
                  <textarea
                    rows={5}
                    value={systemPrompt}
                    onChange={(e) => setSystemPrompt(e.target.value)}
                    placeholder="在这里填写希望絮语在所有对话中遵循的偏好或背景…"
                    className="w-full resize-none rounded-xl border p-3 text-[13px] leading-relaxed outline-none focus:border-[var(--border-focus)]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      color: 'var(--ink)',
                      borderColor: 'var(--hairline)',
                    }}
                  />
                </div>
              </>
            )}

            {tab === 'artifacts' && (
              <div className="space-y-2.5">
                {accountArtifacts.length === 0 ? (
                  <div className="py-16 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
                    还没有固定的常驻工件。<br />在对话中点击工件右上角的图钉即可永久保存。
                  </div>
                ) : (
                  accountArtifacts.map((art) => (
                    <div
                      key={art.id}
                      className="flex items-center gap-3 rounded-xl border px-3.5 py-2.5"
                      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
                    >
                      <Layers className="h-4 w-4 shrink-0 opacity-60" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                          {art.title}
                        </div>
                        <div className="truncate text-[11.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                          {art.description || art.kind}
                        </div>
                      </div>
                      {(art.file || art.card) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (art.file) {
                              openPreview({ type: 'artifact-file', file: art.file });
                            } else if (art.card) {
                              openPreview({ type: 'artifact-card', card: art.card });
                            }
                            closeSettings();
                          }}
                          title="在右侧预览"
                          className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                          style={{ color: 'var(--secondary-ink)' }}
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`确定删除常驻工件「${art.title}」吗？`)) {
                            void deleteAccountArtifact(art.id);
                          }
                        }}
                        title="删除"
                        className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--destructive-soft)]"
                        style={{ color: 'var(--destructive)' }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
