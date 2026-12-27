import React, { useState } from 'react';
import { ChevronDown, Eye, EyeOff, KeyRound, Loader2, Lock, Server, Ticket, User } from 'lucide-react';
import { DEFAULT_SERVER, formatError } from '../api/transport';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { Mascot } from './Mascot';

type AuthMode = 'login' | 'register';

export const AuthScreen: React.FC = () => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const setBaseURL = useSettingsStore((s) => s.setBaseURL);
  const applyLogin = useSettingsStore((s) => s.applyLogin);
  const refreshModels = useSettingsStore((s) => s.refreshModels);
  const resetAll = useChatStore((s) => s.resetAll);
  const connect = useChatStore((s) => s.connect);

  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [showMore, setShowMore] = useState(false);
  const [useToken, setUseToken] = useState(false);
  const [tokenDraft, setTokenDraft] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [testingHealth, setTestingHealth] = useState(false);
  const [healthMsg, setHealthMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const canSubmit = (() => {
    if (busy) return false;
    if (useToken) return tokenDraft.trim().length > 0;
    const u = username.trim();
    if (mode === 'login') return u.length > 0 && password.length > 0;
    return u.length >= 2 && password.length >= 6 && password === confirmPassword && inviteCode.trim().length > 0;
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setBusy(true);
    try {
      let token: string;
      let user;
      if (useToken) {
        const raw = tokenDraft.trim();
        user = await xuyuAPI.me(baseURL, raw);
        token = raw;
      } else if (mode === 'login') {
        const res = await xuyuAPI.login(baseURL, username.trim(), password);
        token = res.token;
        user = res.user;
      } else {
        if (password !== confirmPassword) {
          setError('两次输入的密码不一致。');
          setBusy(false);
          return;
        }
        const res = await xuyuAPI.register(
          baseURL,
          username.trim(),
          password,
          displayName.trim(),
          inviteCode.trim(),
        );
        token = res.token;
        user = res.user;
      }
      resetAll();
      applyLogin(token, user);
      await refreshModels().catch(() => {});
      void connect();
    } catch (err) {
      setError(formatError(err, '连接失败，请检查网络或服务器地址。'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="flex h-full w-full items-center justify-center overflow-y-auto px-6 py-10"
      style={{ backgroundColor: 'var(--bg)' }}
    >
      <div className="w-full max-w-[380px] animate-fade-up">
        {/* Brand Header */}
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center">
            <Mascot size={54} />
          </div>
          <h1 className="font-serif-brand text-[34px] font-normal tracking-tight" style={{ color: 'var(--ink)' }}>
            絮语
          </h1>
          <p className="mt-1.5 text-[13px]" style={{ color: 'var(--secondary-ink)' }}>
            多引擎个人 AI 智能体桌面工作台
          </p>
        </div>

        {/* Mode Segmented Control */}
        {!useToken && (
          <div
            className="mb-5 grid grid-cols-2 rounded-xl p-1"
            style={{ backgroundColor: 'var(--surface-subtle)', border: '1px solid var(--hairline)' }}
          >
            {(['login', 'register'] as AuthMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className="rounded-lg py-1.5 text-[13px] font-medium transition-all"
                style={{
                  backgroundColor: mode === m ? 'var(--surface)' : 'transparent',
                  color: mode === m ? 'var(--ink)' : 'var(--secondary-ink)',
                  boxShadow: mode === m ? 'var(--shadow)' : 'none',
                }}
              >
                {m === 'login' ? '账号登录' : '邀请码注册'}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {useToken ? (
            <InputRow
              icon={<KeyRound className="h-4 w-4" />}
              placeholder="粘贴访问令牌 / Access Token"
              value={tokenDraft}
              onChange={setTokenDraft}
              type="password"
              autoFocus
            />
          ) : (
            <>
              <InputRow
                icon={<User className="h-4 w-4" />}
                placeholder="用户名"
                value={username}
                onChange={setUsername}
                autoFocus
              />
              {mode === 'register' && (
                <InputRow
                  icon={<User className="h-4 w-4 opacity-60" />}
                  placeholder="显示昵称（可选）"
                  value={displayName}
                  onChange={setDisplayName}
                />
              )}
              <InputRow
                icon={<Lock className="h-4 w-4" />}
                placeholder={mode === 'register' ? '设置密码（至少 6 位）' : '密码'}
                value={password}
                onChange={setPassword}
                type={showPassword ? 'text' : 'password'}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="p-0.5 transition-opacity hover:opacity-100 opacity-60"
                    style={{ color: 'var(--secondary-ink)' }}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                }
              />
              {mode === 'register' && (
                <>
                  <InputRow
                    icon={<Lock className="h-4 w-4 opacity-60" />}
                    placeholder="确认密码"
                    value={confirmPassword}
                    onChange={setConfirmPassword}
                    type={showPassword ? 'text' : 'password'}
                  />
                  <InputRow
                    icon={<Ticket className="h-4 w-4" />}
                    placeholder="邀请码"
                    value={inviteCode}
                    onChange={setInviteCode}
                  />
                </>
              )}
            </>
          )}

          {error && (
            <div
              className="rounded-xl px-3.5 py-2.5 text-[12.5px] leading-relaxed"
              style={{
                backgroundColor: 'var(--destructive-soft)',
                color: 'var(--destructive)',
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={!canSubmit}
            className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-xl text-[14px] font-medium transition-all active:scale-[0.99] disabled:opacity-45"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--on-accent)',
            }}
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {busy
              ? useToken
                ? '正在连接…'
                : mode === 'login'
                  ? '正在登录…'
                  : '正在创建账号…'
              : useToken
                ? '连接并进入'
                : mode === 'login'
                  ? '登录'
                  : '注册并进入'}
          </button>
        </form>

        {/* Collapsible Advanced Options */}
        <div className="mt-5">
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className="mx-auto flex items-center gap-1 text-[12.5px] transition-colors hover:opacity-100 opacity-75"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <span>更多选项</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`}
            />
          </button>

          {showMore && (
            <div
              className="mt-3 space-y-3 rounded-2xl p-3.5"
              style={{
                backgroundColor: 'var(--surface)',
                border: '1px solid var(--hairline)',
              }}
            >
              <label className="flex items-center justify-between text-[12.5px]" style={{ color: 'var(--ink)' }}>
                <span>使用访问令牌登录</span>
                <input
                  type="checkbox"
                  checked={useToken}
                  onChange={(e) => {
                    setUseToken(e.target.checked);
                    setError(null);
                  }}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              <div className="space-y-1.5 border-t pt-3" style={{ borderColor: 'var(--hairline)' }}>
                <div className="flex items-center gap-1.5 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
                  <Server className="h-3.5 w-3.5" />
                  <span>后端服务器地址</span>
                </div>
                <input
                  type="text"
                  value={baseURL}
                  onChange={(e) => {
                    setBaseURL(e.target.value);
                    setHealthMsg(null);
                  }}
                  className="w-full rounded-lg border px-2.5 py-1.5 font-mono-code text-[12px] outline-none transition-colors focus:border-[var(--border-focus)]"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink)',
                    borderColor: 'var(--hairline)',
                  }}
                />
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    disabled={testingHealth}
                    onClick={async () => {
                      setTestingHealth(true);
                      setHealthMsg(null);
                      try {
                        const res = await xuyuAPI.health(baseURL);
                        setHealthMsg({
                          ok: true,
                          text: `已连接后端 v${res.version || '2.x'}`,
                        });
                      } catch (err) {
                        setHealthMsg({
                          ok: false,
                          text: formatError(err, '无法连接服务器'),
                        });
                      } finally {
                        setTestingHealth(false);
                      }
                    }}
                    className="rounded-md border px-2.5 py-1 text-[11.5px] font-medium transition-colors hover:bg-[var(--surface-subtle)] disabled:opacity-50"
                    style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
                  >
                    {testingHealth ? '测试中…' : '测试连接'}
                  </button>
                  {baseURL !== DEFAULT_SERVER && (
                    <button
                      type="button"
                      onClick={() => {
                        setBaseURL(DEFAULT_SERVER);
                        setHealthMsg(null);
                      }}
                      className="text-[11.5px] font-medium hover:underline"
                      style={{ color: 'var(--ink)' }}
                    >
                      恢复默认地址
                    </button>
                  )}
                </div>
                {healthMsg && (
                  <div
                    className="text-[11.5px] leading-snug break-all"
                    style={{ color: healthMsg.ok ? 'var(--success)' : 'var(--destructive)' }}
                  >
                    {healthMsg.text}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface InputRowProps {
  icon: React.ReactNode;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
  type?: string;
  trailing?: React.ReactNode;
  autoFocus?: boolean;
}

const InputRow: React.FC<InputRowProps> = ({
  icon,
  placeholder,
  value,
  onChange,
  type = 'text',
  trailing,
  autoFocus,
}) => (
  <div
    className="flex h-11 items-center gap-2.5 rounded-xl border px-3.5 transition-colors focus-within:border-[var(--border-focus)]"
    style={{
      backgroundColor: 'var(--surface)',
      borderColor: 'var(--hairline)',
    }}
  >
    <span style={{ color: 'var(--tertiary-ink)' }}>{icon}</span>
    <input
      type={type}
      placeholder={placeholder}
      value={value}
      autoFocus={autoFocus}
      onChange={(e) => onChange(e.target.value)}
      className="min-w-0 flex-1 bg-transparent text-[13.5px] outline-none placeholder:text-[var(--tertiary-ink)]"
      style={{ color: 'var(--ink)' }}
    />
    {trailing}
  </div>
);
