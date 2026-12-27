import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Check,
  Clock,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plug,
  RefreshCw,
  Sun,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { DEFAULT_SERVER } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useUpdaterStore } from '../store/useUpdaterStore';
import {
  userAvatarLetter,
  userBadgeText,
  userDisplayName,
  type AppearanceMode,
  type SettingsTab,
} from '../types/xuyu';
import { MCPPanel } from './settings/MCPPanel';
import { MemoriesPanel } from './settings/MemoriesPanel';
import { NotificationsPanel } from './settings/NotificationsPanel';
import { SchedulesPanel } from './settings/SchedulesPanel';
import { SkillsPanel } from './settings/SkillsPanel';
import { UsagePanel } from './settings/UsagePanel';

export const SettingsModal: React.FC = () => {
  const open = useChatStore((s) => s.settingsOpen);
  const tab = useChatStore((s) => s.settingsTab);
  const openSettings = useChatStore((s) => s.openSettings);
  const closeSettings = useChatStore((s) => s.closeSettings);
  const accountArtifacts = useChatStore((s) => s.accountArtifacts);
  const refreshAccountArtifacts = useChatStore((s) => s.refreshAccountArtifacts);
  const updateAccountArtifact = useChatStore((s) => s.updateAccountArtifact);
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

  const currentVersion = useUpdaterStore((s) => s.currentVersion);
  const updStatus = useUpdaterStore((s) => s.status);
  const latestVersion = useUpdaterStore((s) => s.latestVersion);
  const releaseNotes = useUpdaterStore((s) => s.releaseNotes);
  const progressPct = useUpdaterStore((s) => s.progressPct);
  const updError = useUpdaterStore((s) => s.error);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const downloadAndInstall = useUpdaterStore((s) => s.downloadAndInstall);

  const [oldPw, setOldPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [editingArtId, setEditingArtId] = useState<string | null>(null);
  const [artTitle, setArtTitle] = useState('');
  const [artDesc, setArtDesc] = useState('');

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

  const navItems: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
    { id: 'account', label: '账号与连接', icon: <User className="h-4 w-4" /> },
    { id: 'appearance', label: '外观与提示词', icon: <Palette className="h-4 w-4" /> },
    { id: 'artifacts', label: '常驻工件', icon: <Layers className="h-4 w-4" /> },
    { id: 'memories', label: '长期记忆', icon: <Brain className="h-4 w-4" /> },
    { id: 'skills', label: '技能库', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'mcp', label: 'MCP 服务', icon: <Plug className="h-4 w-4" /> },
    { id: 'schedules', label: '定时任务', icon: <Clock className="h-4 w-4" /> },
    { id: 'usage', label: '用量与额度', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'notifications', label: '消息推送', icon: <Bell className="h-4 w-4" /> },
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
        className="animate-modal-in flex h-[620px] w-full max-w-[860px] overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Left Nav */}
        <div
          className="flex w-[196px] shrink-0 flex-col border-r p-3"
          style={{ backgroundColor: 'var(--sidebar)', borderColor: 'var(--hairline)' }}
        >
          <div className="mb-3 px-2 text-[14px] font-semibold" style={{ color: 'var(--ink)' }}>
            设置
          </div>
          <div className="space-y-0.5 overflow-y-auto">
            {navItems.map((it) => {
              const active = tab === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => openSettings(it.id)}
                  className="flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] font-medium transition-colors"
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

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === 'account' && (
              <div className="space-y-6">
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

                {/* Version & Auto-Update Card */}
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                        软件版本与自动更新
                      </div>
                      <div className="mt-0.5 text-[11.5px]" style={{ color: 'var(--secondary-ink)' }}>
                        当前版本：v{currentVersion}
                        {updStatus === 'up-to-date' && ' · 已是最新版本'}
                        {updStatus === 'available' && latestVersion && ` · 发现新版本 v${latestVersion}`}
                        {updStatus === 'installing' && ' · 正在安装并准备重启…'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {updStatus === 'available' ? (
                        <button
                          type="button"
                          onClick={() => void downloadAndInstall()}
                          className="flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-medium transition-opacity hover:opacity-90"
                          style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                        >
                          <Download className="h-3.5 w-3.5" />
                          下载并重启更新
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={updStatus === 'checking' || updStatus === 'downloading' || updStatus === 'installing'}
                          onClick={() => void checkForUpdates(false)}
                          className="flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
                        >
                          {updStatus === 'checking' || updStatus === 'downloading' || updStatus === 'installing' ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <RefreshCw className="h-3.5 w-3.5" />
                          )}
                          {updStatus === 'checking'
                            ? '检查中…'
                            : updStatus === 'downloading'
                              ? `下载中 ${progressPct}%`
                              : updStatus === 'installing'
                                ? '安装中…'
                                : '检查更新'}
                        </button>
                      )}
                    </div>
                  </div>

                  {updStatus === 'downloading' && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }}
                      />
                    </div>
                  )}

                  {updStatus === 'available' && releaseNotes && (
                    <div
                      className="rounded-lg border px-3 py-2 text-[11.5px] leading-relaxed whitespace-pre-wrap"
                      style={{
                        backgroundColor: 'var(--surface)',
                        borderColor: 'var(--hairline)',
                        color: 'var(--secondary-ink)',
                      }}
                    >
                      {releaseNotes}
                    </div>
                  )}

                  {updStatus === 'error' && updError && (
                    <div className="text-[11.5px] break-all" style={{ color: 'var(--destructive)' }}>
                      {updError}
                    </div>
                  )}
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
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-6">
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
                    rows={6}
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
              </div>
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
                      className="rounded-xl border px-3.5 py-2.5"
                      style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
                    >
                      {editingArtId === art.id ? (
                        <div className="space-y-2">
                          <input
                            value={artTitle}
                            onChange={(e) => setArtTitle(e.target.value)}
                            className="h-8 w-full rounded-lg border px-2.5 text-[13px] outline-none"
                            style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--border-focus)' }}
                          />
                          <input
                            value={artDesc}
                            onChange={(e) => setArtDesc(e.target.value)}
                            placeholder="备注描述（可选）"
                            className="h-8 w-full rounded-lg border px-2.5 text-[12px] outline-none"
                            style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                          />
                          <div className="flex justify-end gap-1.5">
                            <button type="button" onClick={() => setEditingArtId(null)} className="px-2 py-1 text-[11.5px]" style={{ color: 'var(--secondary-ink)' }}>
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await updateAccountArtifact(art.id, { title: artTitle.trim(), description: artDesc.trim() });
                                if (ok) setEditingArtId(null);
                              }}
                              className="flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-medium"
                              style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
                            >
                              <Check className="h-3 w-3" />
                              保存
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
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
                              setEditingArtId(art.id);
                              setArtTitle(art.title);
                              setArtDesc(art.description || '');
                            }}
                            title="编辑标题与备注"
                            className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                            style={{ color: 'var(--tertiary-ink)' }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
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
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {tab === 'memories' && <MemoriesPanel />}
            {tab === 'skills' && <SkillsPanel />}
            {tab === 'mcp' && <MCPPanel />}
            {tab === 'schedules' && <SchedulesPanel />}
            {tab === 'usage' && <UsagePanel />}
            {tab === 'notifications' && <NotificationsPanel />}
          </div>
        </div>
      </div>
    </div>
  );
};
