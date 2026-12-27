import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Clock,
  FolderOpen,
  Globe,
  Loader2,
  MessageSquare,
  Moon,
  Plug,
  Plus,
  Search,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { ConversationSearchResult } from '../types/xuyu';

export const CommandPalette: React.FC = () => {
  const open = useChatStore((s) => s.commandPaletteOpen);
  const setOpen = useChatStore((s) => s.setCommandPaletteOpen);
  const conversations = useChatStore((s) => s.conversations);
  const selectConversation = useChatStore((s) => s.selectConversation);
  const startNewConversation = useChatStore((s) => s.startNewConversation);
  const openSettings = useChatStore((s) => s.openSettings);
  const openProjects = useChatStore((s) => s.openProjects);
  const openCloudBrowser = useChatStore((s) => s.openCloudBrowser);
  const setRightPanelTab = useChatStore((s) => s.setRightPanelTab);

  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const setAppearance = useSettingsStore((s) => s.setAppearance);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [remoteHits, setRemoteHits] = useState<ConversationSearchResult[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setRemoteHits([]);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setRemoteHits([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(() => {
      xuyuAPI
        .searchConversations(getAPICtx(), q, 16)
        .then((res) => setRemoteHits(res))
        .catch(() => setRemoteHits([]))
        .finally(() => setSearching(false));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, open, getAPICtx]);

  if (!open) return null;

  const localMatches = query.trim() ? [] : conversations.slice(0, 6);

  const closeAnd = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
      style={{ backgroundColor: 'var(--overlay)' }}
      onClick={() => setOpen(false)}
    >
      <div
        className="animate-modal-in w-full max-w-[560px] overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-lg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex h-12 items-center gap-2.5 border-b px-4"
          style={{ borderColor: 'var(--hairline)' }}
        >
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin opacity-60" />
          ) : (
            <Search className="h-4 w-4 opacity-50" />
          )}
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setOpen(false);
            }}
            placeholder="搜索历史对话、消息内容或快速命令…"
            className="flex-1 bg-transparent text-[14px] outline-none placeholder:text-[var(--tertiary-ink)]"
            style={{ color: 'var(--ink)' }}
          />
          <kbd
            className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
            style={{ borderColor: 'var(--hairline)', color: 'var(--tertiary-ink)' }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-2">
          {!query.trim() && (
            <div className="mb-2">
              <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                快捷操作
              </div>
              <PaletteAction icon={<Plus className="h-4 w-4" />} label="新建对话" shortcut="Ctrl N" onClick={() => closeAnd(startNewConversation)} />
              <PaletteAction icon={<FolderOpen className="h-4 w-4" />} label="打开项目空间" onClick={() => closeAnd(openProjects)} />
              <PaletteAction icon={<Globe className="h-4 w-4" />} label="打开云浏览器" onClick={() => closeAnd(openCloudBrowser)} />
              <PaletteAction icon={<Users className="h-4 w-4" />} label="查看子代理监控" onClick={() => closeAnd(() => setRightPanelTab('subagents'))} />
              <PaletteAction icon={<Brain className="h-4 w-4" />} label="长期记忆管理" onClick={() => closeAnd(() => openSettings('memories'))} />
              <PaletteAction icon={<BookOpen className="h-4 w-4" />} label="技能库（Skills）" onClick={() => closeAnd(() => openSettings('skills'))} />
              <PaletteAction icon={<Plug className="h-4 w-4" />} label="MCP 服务配置" onClick={() => closeAnd(() => openSettings('mcp'))} />
              <PaletteAction icon={<Clock className="h-4 w-4" />} label="定时任务" onClick={() => closeAnd(() => openSettings('schedules'))} />
              <PaletteAction icon={<BarChart3 className="h-4 w-4" />} label="用量与额度" onClick={() => closeAnd(() => openSettings('usage'))} />
              <PaletteAction icon={<Bell className="h-4 w-4" />} label="消息推送（Bark）" onClick={() => closeAnd(() => openSettings('notifications'))} />
              <PaletteAction
                icon={resolvedTheme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                label={resolvedTheme === 'dark' ? '切换为浅色主题' : '切换为深色主题'}
                onClick={() => closeAnd(() => setAppearance(resolvedTheme === 'dark' ? 'light' : 'dark'))}
              />
              <PaletteAction icon={<Settings className="h-4 w-4" />} label="账号与设置" onClick={() => closeAnd(() => openSettings('account'))} />
            </div>
          )}

          {localMatches.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                最近对话
              </div>
              {localMatches.map((c) => (
                <PaletteAction
                  key={c.id}
                  icon={<MessageSquare className="h-4 w-4 opacity-60" />}
                  label={c.title || '新对话'}
                  onClick={() => closeAnd(() => void selectConversation(c.id))}
                />
              ))}
            </div>
          )}

          {query.trim() && (
            <div>
              <div className="px-2.5 py-1 text-[10.5px] font-medium" style={{ color: 'var(--tertiary-ink)' }}>
                云端搜索结果
              </div>
              {remoteHits.length === 0 && !searching ? (
                <div className="px-3 py-8 text-center text-[12.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                  未找到匹配「{query}」的对话
                </div>
              ) : (
                remoteHits.map((r) => (
                  <button
                    key={r.conv_id}
                    type="button"
                    onClick={() => closeAnd(() => void selectConversation(r.conv_id))}
                    className="flex w-full flex-col gap-0.5 rounded-lg px-3 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                  >
                    <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-60" />
                      <span className="truncate">{r.title}</span>
                    </div>
                    {r.hits[0]?.snippet && (
                      <div className="truncate pl-5 text-[11.5px]" style={{ color: 'var(--secondary-ink)' }}>
                        {r.hits[0].snippet}
                      </div>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const PaletteAction: React.FC<{
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  onClick: () => void;
}> = ({ icon, label, shortcut, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className="flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-[12.5px] transition-colors hover:bg-[var(--surface-subtle)]"
    style={{ color: 'var(--ink)' }}
  >
    <span style={{ color: 'var(--secondary-ink)' }}>{icon}</span>
    <span className="flex-1 truncate text-left">{label}</span>
    {shortcut && (
      <span className="font-mono text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
        {shortcut}
      </span>
    )}
  </button>
);
