import React, { useMemo, useState } from 'react';
import {
  Check,
  FolderOpen,
  FolderPlus,
  Globe,
  Laptop,
  Layers,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { userAvatarLetter, userBadgeText, userDisplayName } from '../types/xuyu';
import { groupConversations } from '../utils/format';
import { Mascot } from './Mascot';

export const Sidebar: React.FC = () => {
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const conversations = useChatStore((s) => s.conversations);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const loadingList = useChatStore((s) => s.loadingList);
  const projects = useChatStore((s) => s.projects);
  const selectedProjectId = useChatStore((s) => s.selectedProjectId);
  const setSelectedProjectId = useChatStore((s) => s.setSelectedProjectId);
  const accountArtifacts = useChatStore((s) => s.accountArtifacts);

  const selectConversation = useChatStore((s) => s.selectConversation);
  const startNewConversation = useChatStore((s) => s.startNewConversation);
  const refreshConversations = useChatStore((s) => s.refreshConversations);
  const renameConversation = useChatStore((s) => s.renameConversation);
  const togglePinConversation = useChatStore((s) => s.togglePinConversation);
  const assignConversationProject = useChatStore((s) => s.assignConversationProject);
  const deleteConversation = useChatStore((s) => s.deleteConversation);
  const setCommandPaletteOpen = useChatStore((s) => s.setCommandPaletteOpen);
  const openSettings = useChatStore((s) => s.openSettings);
  const openProjects = useChatStore((s) => s.openProjects);
  const mainView = useChatStore((s) => s.mainView);
  const openCloudBrowser = useChatStore((s) => s.openCloudBrowser);
  const closeCloudBrowser = useChatStore((s) => s.closeCloudBrowser);

  const user = useSettingsStore((s) => s.user);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [projectMenuId, setProjectMenuId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!selectedProjectId) return conversations;
    return conversations.filter((c) => c.project_id === selectedProjectId);
  }, [conversations, selectedProjectId]);

  const groups = useMemo(() => groupConversations(filtered), [filtered]);

  if (!sidebarOpen) return null;

  const commitRename = async (id: string) => {
    const clean = editValue.trim();
    setEditingId(null);
    if (clean) await renameConversation(id, clean);
  };

  return (
    <aside
      className="flex h-full w-[264px] shrink-0 flex-col border-r select-none"
      style={{
        backgroundColor: 'var(--sidebar)',
        borderColor: 'var(--hairline)',
      }}
      onClick={() => setProjectMenuId(null)}
    >
      {/* Brand + New Chat */}
      <div className="px-3 pt-3 pb-2">
        <div className="mb-3 flex items-center justify-between px-1.5">
          <div className="flex items-center gap-2">
            <Mascot size={18} />
            <span className="font-serif-brand text-[18px]" style={{ color: 'var(--ink)' }}>
              絮语
            </span>
          </div>
          <button
            type="button"
            onClick={() => void refreshConversations()}
            title="刷新对话列表"
            className="flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--sidebar-active)]"
            style={{ color: 'var(--tertiary-ink)' }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <button
          type="button"
          onClick={() => startNewConversation()}
          className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium transition-colors"
          style={{
            backgroundColor: 'var(--surface)',
            color: 'var(--ink)',
            border: '1px solid var(--hairline)',
          }}
        >
          <Plus className="h-4 w-4" />
          <span className="flex-1 text-left">新建对话</span>
          <span className="font-mono text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            Ctrl N
          </span>
        </button>

        <button
          type="button"
          onClick={() => setCommandPaletteOpen(true)}
          className="mt-1.5 flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[12.5px] transition-colors hover:bg-[var(--sidebar-active)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <Search className="h-3.5 w-3.5" />
          <span className="flex-1 text-left">搜索对话与命令…</span>
          <span className="font-mono text-[10px]" style={{ color: 'var(--tertiary-ink)' }}>
            Ctrl K
          </span>
        </button>
      </div>

      {/* Projects Entry + Filter Pills */}
      <div className="px-3 pb-2">
        <div className="mb-1.5 flex items-center justify-between px-1">
          <span className="text-[11px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
            项目
          </span>
          <button
            type="button"
            onClick={openProjects}
            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] transition-colors hover:bg-[var(--sidebar-active)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <FolderPlus className="h-3 w-3" />
            管理
          </button>
        </div>
        {projects.length > 0 && (
          <div className="flex gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setSelectedProjectId(null)}
              className="shrink-0 rounded-full px-2.5 py-1 text-[11.5px] transition-colors"
              style={{
                backgroundColor: !selectedProjectId ? 'var(--accent)' : 'var(--surface-subtle)',
                color: !selectedProjectId ? 'var(--on-accent)' : 'var(--secondary-ink)',
              }}
            >
              全部
            </button>
            {projects.map((p) => {
              const active = selectedProjectId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedProjectId(active ? null : p.id)}
                  className="flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--accent)' : 'var(--surface-subtle)',
                    color: active ? 'var(--on-accent)' : 'var(--secondary-ink)',
                  }}
                >
                  <FolderOpen className="h-3 w-3" />
                  <span className="max-w-[96px] truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Conversation List */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
        {groups.length === 0 ? (
          <div className="px-3 py-10 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
            {loadingList ? '正在同步云端对话…' : '还没有对话，开始第一句吧'}
          </div>
        ) : (
          groups.map((group) => (
            <div key={group.label} className="mb-3">
              <div
                className="mb-1 px-2.5 text-[11px] font-medium tracking-wide"
                style={{ color: 'var(--tertiary-ink)' }}
              >
                {group.label}
              </div>
              <div className="space-y-0.5">
                {group.items.map((conv) => {
                  const active = conv.id === activeConvId;
                  const editing = editingId === conv.id;
                  const showProjMenu = projectMenuId === conv.id;
                  return (
                    <div
                      key={conv.id}
                      onClick={() => {
                        if (!editing) void selectConversation(conv.id);
                      }}
                      className="group relative flex h-8.5 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13px] transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--sidebar-active)' : 'transparent',
                        color: active ? 'var(--ink)' : 'var(--secondary-ink)',
                      }}
                      onMouseEnter={(e) => {
                        if (!active) e.currentTarget.style.backgroundColor = 'rgba(128,128,128,0.08)';
                      }}
                      onMouseLeave={(e) => {
                        if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      {conv.running && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full animate-pulse"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                      {conv.execution_mode === 'local' && (
                        <span
                          className="shrink-0 opacity-60"
                          title={conv.local_cwd ? `本地电脑 · ${conv.local_cwd}` : '本地电脑模式'}
                        >
                          <Laptop className="h-3 w-3" />
                        </span>
                      )}
                      {editing ? (
                        <div className="flex flex-1 items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            autoFocus
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRename(conv.id);
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            onBlur={() => void commitRename(conv.id)}
                            className="min-w-0 flex-1 rounded border px-1.5 py-0.5 text-[12.5px] outline-none"
                            style={{
                              backgroundColor: 'var(--surface)',
                              color: 'var(--ink)',
                              borderColor: 'var(--border-focus)',
                            }}
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              void commitRename(conv.id);
                            }}
                            className="p-0.5"
                            style={{ color: 'var(--success)' }}
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setEditingId(null);
                            }}
                            className="p-0.5"
                            style={{ color: 'var(--tertiary-ink)' }}
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 truncate font-normal">
                            {conv.title || '新对话'}
                          </span>
                          <div
                            className="hidden items-center gap-0.5 group-hover:flex"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {projects.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setProjectMenuId(showProjMenu ? null : conv.id)}
                                title="归入项目"
                                className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface)]"
                                style={{ color: conv.project_id ? 'var(--ink)' : 'var(--secondary-ink)' }}
                              >
                                <FolderOpen className="h-3 w-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void togglePinConversation(conv.id)}
                              title={conv.pinned ? '取消置顶' : '置顶'}
                              className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface)]"
                              style={{ color: 'var(--secondary-ink)' }}
                            >
                              {conv.pinned ? (
                                <PinOff className="h-3 w-3" />
                              ) : (
                                <Pin className="h-3 w-3" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(conv.id);
                                setEditValue(conv.title || '');
                              }}
                              title="重命名"
                              className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--surface)]"
                              style={{ color: 'var(--secondary-ink)' }}
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`确定删除对话「${conv.title || '新对话'}」吗？`)) {
                                  void deleteConversation(conv.id);
                                }
                              }}
                              title="删除"
                              className="flex h-6 w-6 items-center justify-center rounded hover:bg-[var(--destructive-soft)]"
                              style={{ color: 'var(--destructive)' }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>

                          {showProjMenu && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute top-8 right-1 z-40 w-[160px] rounded-xl border p-1"
                              style={{
                                backgroundColor: 'var(--surface)',
                                borderColor: 'var(--hairline)',
                                boxShadow: 'var(--shadow)',
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  void assignConversationProject(conv.id, null);
                                  setProjectMenuId(null);
                                }}
                                className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] hover:bg-[var(--surface-subtle)]"
                                style={{ color: 'var(--secondary-ink)' }}
                              >
                                <span>无项目</span>
                                {!conv.project_id && <Check className="h-3 w-3" />}
                              </button>
                              {projects.map((p) => (
                                <button
                                  key={p.id}
                                  type="button"
                                  onClick={() => {
                                    void assignConversationProject(conv.id, p.id);
                                    setProjectMenuId(null);
                                  }}
                                  className="flex w-full items-center justify-between rounded-md px-2 py-1 text-[12px] hover:bg-[var(--surface-subtle)]"
                                  style={{ color: 'var(--ink)' }}
                                >
                                  <span className="truncate">{p.name}</span>
                                  {conv.project_id === p.id && <Check className="h-3 w-3 shrink-0" />}
                                </button>
                              ))}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Bottom Cloud Browser, Account Artifacts & Profile */}
      <div className="border-t p-2" style={{ borderColor: 'var(--hairline)' }}>
        {user?.tools_mode === 'full' && (
          <button
            type="button"
            onClick={() => (mainView === 'browser' ? closeCloudBrowser() : openCloudBrowser())}
            className="mb-1 flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] transition-colors hover:bg-[var(--sidebar-active)]"
            style={{
              backgroundColor: mainView === 'browser' ? 'var(--sidebar-active)' : 'transparent',
              color: mainView === 'browser' ? 'var(--ink)' : 'var(--secondary-ink)',
            }}
          >
            <Globe className="h-4 w-4" />
            <span className="flex-1 text-left">云浏览器</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => openSettings('artifacts')}
          className="mb-1 flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] transition-colors hover:bg-[var(--sidebar-active)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <Layers className="h-4 w-4" />
          <span className="flex-1 text-left">常驻工件</span>
          {accountArtifacts.length > 0 && (
            <span
              className="rounded-full px-1.5 py-0.5 text-[10.5px] font-medium"
              style={{
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--secondary-ink)',
              }}
            >
              {accountArtifacts.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => openSettings('account')}
          className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 transition-colors hover:bg-[var(--sidebar-active)]"
        >
          <div
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold"
            style={{
              backgroundColor: 'var(--accent)',
              color: 'var(--on-accent)',
            }}
          >
            {userAvatarLetter(user)}
          </div>
          <div className="min-w-0 flex-1 text-left">
            <div className="truncate text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
              {userDisplayName(user)}
            </div>
            <div className="truncate text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
              {userBadgeText(user)}
            </div>
          </div>
          <Settings className="h-4 w-4 shrink-0" style={{ color: 'var(--tertiary-ink)' }} />
        </button>
      </div>
    </aside>
  );
};
