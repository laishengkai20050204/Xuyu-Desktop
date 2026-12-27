import React, { useCallback, useEffect, useState } from 'react';
import { openUrl } from '@tauri-apps/plugin-opener';
import {
  CheckCircle2,
  KeyRound,
  Loader2,
  Pencil,
  PlugZap,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { isTauriRuntime } from '../../api/transport';
import { xuyuAPI } from '../../api/xuyu';
import { useChatStore } from '../../store/useChatStore';
import { useSettingsStore } from '../../store/useSettingsStore';
import type { MCPServerItem, MCPTestResult } from '../../types/xuyu';

export const MCPPanel: React.FC = () => {
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);
  const showToast = useChatStore((s) => s.showToast);
  const mcpRefreshTick = useChatStore((s) => s.mcpRefreshTick);

  const [servers, setServers] = useState<MCPServerItem[]>([]);
  const [allowStdio, setAllowStdio] = useState(false);
  const [loading, setLoading] = useState(true);
  const [testResults, setTestResults] = useState<Record<string, MCPTestResult | string>>({});
  const [testingId, setTestingId] = useState<string | null>(null);

  // Import JSON
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');

  // Editor form
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [transport, setTransport] = useState<'http' | 'sse' | 'stdio'>('http');
  const [url, setUrl] = useState('');
  const [headersJson, setHeadersJson] = useState('{}');
  const [command, setCommand] = useState('');
  const [argsText, setArgsText] = useState('');
  const [oauthClientId, setOauthClientId] = useState('');
  const [oauthClientSecret, setOauthClientSecret] = useState('');
  const [oauthScope, setOauthScope] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await xuyuAPI.listMCP(getAPICtx());
      setServers(res.servers);
      setAllowStdio(res.allow_stdio);
    } catch (e) {
      showToast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [getAPICtx, showToast]);

  useEffect(() => {
    void load();
  }, [load, mcpRefreshTick]);

  const openCreate = () => {
    setEditId(null);
    setName('');
    setTransport('http');
    setUrl('');
    setHeadersJson('{}');
    setCommand('');
    setArgsText('');
    setOauthClientId('');
    setOauthClientSecret('');
    setOauthScope('');
    setShowForm(true);
    setShowImport(false);
  };

  const openEdit = (s: MCPServerItem) => {
    setEditId(s.id);
    setName(s.name);
    setTransport((s.transport as 'http' | 'sse' | 'stdio') || 'http');
    setUrl(s.url || '');
    setHeadersJson(JSON.stringify(s.headers || {}, null, 2));
    setCommand(s.command || '');
    setArgsText((s.args || []).join(' '));
    setOauthClientId(s.oauth?.client_id || '');
    setOauthClientSecret('');
    setOauthScope(s.oauth?.scope || '');
    setShowForm(true);
    setShowImport(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    let headers: Record<string, string> = {};
    if (transport !== 'stdio' && headersJson.trim()) {
      try {
        headers = JSON.parse(headersJson) as Record<string, string>;
      } catch {
        showToast('Headers JSON 格式不正确', 'error');
        return;
      }
    }
    const payload = {
      name: name.trim(),
      transport,
      url: transport === 'stdio' ? undefined : url.trim(),
      headers: transport === 'stdio' ? undefined : headers,
      command: transport === 'stdio' ? command.trim() : undefined,
      args: transport === 'stdio' ? argsText.trim().split(/\s+/).filter(Boolean) : undefined,
      enabled: true,
      oauth_client_id: transport === 'stdio' ? undefined : oauthClientId.trim() || undefined,
      oauth_client_secret: transport === 'stdio' ? undefined : oauthClientSecret.trim() || undefined,
      oauth_scope: transport === 'stdio' ? undefined : oauthScope.trim() || undefined,
    };
    try {
      if (editId) {
        await xuyuAPI.updateMCP(getAPICtx(), editId, payload);
        showToast('MCP 配置已更新', 'success');
      } else {
        await xuyuAPI.createMCP(getAPICtx(), payload);
        showToast('MCP 服务已添加', 'success');
      }
      setShowForm(false);
      void load();
    } catch (err) {
      showToast((err as Error).message, 'error');
    }
  };

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await xuyuAPI.testMCP(getAPICtx(), id);
      setTestResults((p) => ({ ...p, [id]: res }));
    } catch (e) {
      setTestResults((p) => ({ ...p, [id]: (e as Error).message }));
    } finally {
      setTestingId(null);
    }
  };

  const handleOAuth = async (s: MCPServerItem) => {
    try {
      if (s.oauth?.status === 'authorized') {
        await xuyuAPI.revokeMCPOAuth(getAPICtx(), s.id);
        showToast('已撤销 OAuth 授权', 'info');
        void load();
        return;
      }
      const res = await xuyuAPI.startMCPOAuth(getAPICtx(), s.id);
      if (isTauriRuntime()) {
        await openUrl(res.authorize_url);
      } else {
        window.open(res.authorize_url, '_blank', 'noopener,noreferrer');
      }
      showToast('已在浏览器打开授权页面，完成后将自动回跳', 'info');
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) return;
    try {
      const res = await xuyuAPI.importMCPJSON(getAPICtx(), importText);
      showToast(`已导入 ${res.imported.length} 个，跳过 ${res.skipped.length} 个`, 'success');
      setImportText('');
      setShowImport(false);
      void load();
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12.5px]" style={{ color: 'var(--secondary-ink)' }}>
          管理远程 HTTP / SSE 或本地 Stdio MCP 工具服务
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setShowImport((v) => !v);
              setShowForm(false);
            }}
            className="flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[12px] hover:bg-[var(--surface-subtle)]"
            style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
          >
            <Upload className="h-3.5 w-3.5" />
            JSON 导入
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="flex h-8 items-center gap-1 rounded-lg px-3 text-[12px] font-medium"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            <Plus className="h-3.5 w-3.5" />
            添加 MCP
          </button>
        </div>
      </div>

      {showImport && (
        <div className="space-y-2 rounded-xl border p-3.5" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}>
          <textarea
            rows={5}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder='{"mcpServers": { "example": { "url": "https://..." } }}'
            className="w-full rounded-lg border p-2.5 font-mono-code text-[12px] outline-none"
            style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowImport(false)} className="px-2.5 py-1 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
              取消
            </button>
            <button type="button" onClick={() => void handleImport()} className="rounded-lg px-3 py-1 text-[12px] font-medium" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>
              立即导入
            </button>
          </div>
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="space-y-2.5 rounded-xl border p-4" style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--border-focus)' }}>
          <div className="grid grid-cols-3 gap-2">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="服务名称"
              className="col-span-2 h-8.5 rounded-lg border px-2.5 text-[12.5px] outline-none"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            />
            <select
              value={transport}
              onChange={(e) => setTransport(e.target.value as 'http' | 'sse' | 'stdio')}
              className="h-8.5 rounded-lg border px-2 text-[12.5px] outline-none"
              style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
            >
              <option value="http">HTTP</option>
              <option value="sse">SSE</option>
              {allowStdio && <option value="stdio">Stdio</option>}
            </select>
          </div>

          {transport === 'stdio' ? (
            <div className="grid grid-cols-2 gap-2">
              <input
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="命令（如 npx）"
                className="h-8.5 rounded-lg border px-2.5 font-mono-code text-[12px] outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
              <input
                value={argsText}
                onChange={(e) => setArgsText(e.target.value)}
                placeholder="参数（空格分隔）"
                className="h-8.5 rounded-lg border px-2.5 font-mono-code text-[12px] outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
            </div>
          ) : (
            <>
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Endpoint URL (https://...)"
                className="h-8.5 w-full rounded-lg border px-2.5 font-mono-code text-[12px] outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
              <textarea
                rows={2}
                value={headersJson}
                onChange={(e) => setHeadersJson(e.target.value)}
                placeholder='Headers JSON（可选，例如 {"Authorization": "Bearer ..."}）'
                className="w-full rounded-lg border p-2 font-mono-code text-[11.5px] outline-none"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  value={oauthClientId}
                  onChange={(e) => setOauthClientId(e.target.value)}
                  placeholder="OAuth Client ID（可选）"
                  className="h-8 rounded-lg border px-2 text-[11.5px] outline-none"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
                <input
                  type="password"
                  value={oauthClientSecret}
                  onChange={(e) => setOauthClientSecret(e.target.value)}
                  placeholder="Client Secret（可选）"
                  className="h-8 rounded-lg border px-2 text-[11.5px] outline-none"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
                <input
                  value={oauthScope}
                  onChange={(e) => setOauthScope(e.target.value)}
                  placeholder="Scope（可选）"
                  className="h-8 rounded-lg border px-2 text-[11.5px] outline-none"
                  style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)', borderColor: 'var(--hairline)' }}
                />
              </div>
            </>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setShowForm(false)} className="rounded-lg px-3 py-1 text-[12px]" style={{ color: 'var(--secondary-ink)' }}>
              取消
            </button>
            <button type="submit" disabled={!name.trim()} className="rounded-lg px-3.5 py-1 text-[12px] font-medium disabled:opacity-40" style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}>
              保存
            </button>
          </div>
        </form>
      )}

      {/* Server List */}
      <div className="space-y-2.5">
        {loading ? (
          <div className="py-10 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            加载中…
          </div>
        ) : servers.length === 0 ? (
          <div className="py-14 text-center text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            尚未配置自定义 MCP 服务
          </div>
        ) : (
          servers.map((s) => {
            const testRes = testResults[s.id];
            const isAuth = s.oauth?.status === 'authorized';
            return (
              <div
                key={s.id}
                className="rounded-xl border p-3.5 space-y-2"
                style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--hairline)' }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[13.5px] font-semibold" style={{ color: 'var(--ink)' }}>
                        {s.name}
                      </span>
                      <span className="rounded px-1.5 py-0.5 font-mono text-[10px] uppercase" style={{ backgroundColor: 'var(--surface-subtle)', color: 'var(--secondary-ink)' }}>
                        {s.transport}
                      </span>
                      {s.oauth?.status === 'authorized' && (
                        <span className="flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[10.5px]" style={{ backgroundColor: 'var(--success-soft)', color: 'var(--success)' }}>
                          <CheckCircle2 className="h-3 w-3" />
                          已授权
                        </span>
                      )}
                      {s.oauth?.status === 'expired' && (
                        <span className="rounded-full px-2 py-0.5 text-[10.5px]" style={{ backgroundColor: 'var(--warning-soft)', color: 'var(--warning)' }}>
                          已过期
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono-code text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                      {s.transport === 'stdio' ? `${s.command} ${(s.args || []).join(' ')}` : s.url}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <input
                      type="checkbox"
                      checked={s.enabled}
                      onChange={async () => {
                        await xuyuAPI.updateMCP(getAPICtx(), s.id, { enabled: !s.enabled });
                        void load();
                      }}
                      className="mr-1 h-4 w-4 accent-[var(--accent)]"
                    />
                    <button
                      type="button"
                      disabled={testingId === s.id}
                      onClick={() => void handleTest(s.id)}
                      title="测试连通性"
                      className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--secondary-ink)' }}
                    >
                      {testingId === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PlugZap className="h-3.5 w-3.5" />}
                    </button>
                    {s.transport !== 'stdio' && (
                      <button
                        type="button"
                        onClick={() => void handleOAuth(s)}
                        title={isAuth ? '撤销 OAuth 授权' : 'OAuth 授权'}
                        className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                        style={{ color: isAuth ? 'var(--success)' : 'var(--secondary-ink)' }}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openEdit(s)}
                      className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
                      style={{ color: 'var(--tertiary-ink)' }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`确定删除 MCP「${s.name}」吗？`)) return;
                        await xuyuAPI.deleteMCP(getAPICtx(), s.id);
                        void load();
                      }}
                      className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--destructive-soft)]"
                      style={{ color: 'var(--destructive)' }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {testRes && (
                  <div
                    className="rounded-lg px-2.5 py-1.5 text-[11.5px]"
                    style={{
                      backgroundColor: typeof testRes === 'string' ? 'var(--destructive-soft)' : 'var(--success-soft)',
                      color: typeof testRes === 'string' ? 'var(--destructive)' : 'var(--success)',
                    }}
                  >
                    {typeof testRes === 'string'
                      ? testRes
                      : `连通成功（${testRes.elapsed_ms}ms），发现 ${testRes.tool_count} 个工具：${testRes.tools.slice(0, 6).map((t) => t.name).join('、')}`}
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
