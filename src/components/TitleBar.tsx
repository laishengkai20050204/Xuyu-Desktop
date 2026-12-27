import React, { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  ArrowUpCircle,
  Copy,
  Globe,
  Laptop,
  Minus,
  Moon,
  PanelLeft,
  PanelRight,
  Search,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { isTauriRuntime } from '../api/transport';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useUpdaterStore } from '../store/useUpdaterStore';
import { Mascot } from './Mascot';

interface TitleBarProps {
  minimal?: boolean;
}

export const TitleBar: React.FC<TitleBarProps> = ({ minimal = false }) => {
  const sidebarOpen = useChatStore((s) => s.sidebarOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const rightPanelOpen = useChatStore((s) => s.rightPanelOpen);
  const setRightPanelOpen = useChatStore((s) => s.setRightPanelOpen);
  const setCommandPaletteOpen = useChatStore((s) => s.setCommandPaletteOpen);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const conversations = useChatStore((s) => s.conversations);
  const mainView = useChatStore((s) => s.mainView);
  const openCloudBrowser = useChatStore((s) => s.openCloudBrowser);
  const closeCloudBrowser = useChatStore((s) => s.closeCloudBrowser);
  const openSettings = useChatStore((s) => s.openSettings);
  const localBridgeConnected = useChatStore((s) => s.localBridgeConnected);
  const activeLocalToolsCount = useChatStore((s) => s.activeLocalToolsCount);
  const draftExecutionMode = useChatStore((s) => s.draftExecutionMode);
  const draftLocalCwd = useChatStore((s) => s.draftLocalCwd);
  const showToast = useChatStore((s) => s.showToast);

  const user = useSettingsStore((s) => s.user);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);
  const setAppearance = useSettingsStore((s) => s.setAppearance);

  const updaterStatus = useUpdaterStore((s) => s.status);
  const latestVersion = useUpdaterStore((s) => s.latestVersion);
  const progressPct = useUpdaterStore((s) => s.progressPct);

  const [isMaximized, setIsMaximized] = useState(false);
  const inTauri = isTauriRuntime();

  const activeConv = conversations.find((c) => c.id === activeConvId);
  const title = minimal ? '絮语' : mainView === 'browser' ? '云浏览器' : activeConv?.title || '新对话';
  const isLocalConv = activeConv ? activeConv.execution_mode === 'local' : draftExecutionMode === 'local';
  const localCwdLabel = (() => {
    const raw = (activeConv ? activeConv.local_cwd : draftLocalCwd) || '';
    const trimmed = raw.replace(/[\\/]+$/, '');
    if (!trimmed) return '';
    const parts = trimmed.split(/[\\/]/);
    return parts[parts.length - 1] || trimmed;
  })();

  useEffect(() => {
    if (!inTauri) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | undefined;
    win.isMaximized().then(setIsMaximized).catch(() => {});
    win
      .onResized(() => {
        win.isMaximized().then(setIsMaximized).catch(() => {});
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, [inTauri]);

  const handleMinimize = () => {
    if (inTauri) void getCurrentWindow().minimize();
  };
  const handleToggleMaximize = () => {
    if (inTauri) void getCurrentWindow().toggleMaximize();
  };
  const handleClose = () => {
    if (inTauri) void getCurrentWindow().close();
  };
  const toggleTheme = () => {
    setAppearance(resolvedTheme === 'dark' ? 'light' : 'dark');
  };

  const handleLaunchLocalBrowser = async () => {
    if (!inTauri) return;
    try {
      const res = await invoke<{ ok: boolean; output: string }>('run_local_tool', {
        tool: 'local_browser',
        args: { action: 'launch' },
        defaultCwd: activeConv?.local_cwd || draftLocalCwd || '',
      });
      if (res?.ok) {
        showToast('本机浏览器已就绪，AI 可直接操控', 'success');
      } else {
        showToast(res?.output || '启动本机浏览器失败', 'error');
      }
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  return (
    <header
      data-tauri-drag-region
      className="relative z-40 flex h-[38px] shrink-0 items-center justify-between border-b select-none"
      style={{
        backgroundColor: minimal ? 'var(--bg)' : 'var(--bg)',
        borderColor: minimal ? 'transparent' : 'var(--hairline)',
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.no-drag')) return;
        handleToggleMaximize();
      }}
    >
      {/* Left Controls */}
      <div className="flex items-center gap-1 pl-2.5">
        {!minimal && (
          <button
            type="button"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            title={sidebarOpen ? '收起侧边栏 (Ctrl+B)' : '展开侧边栏 (Ctrl+B)'}
            className="no-drag flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <PanelLeft className="h-[15px] w-[15px]" />
          </button>
        )}
        <div
          data-tauri-drag-region
          className="ml-1 flex items-center gap-2 text-[13px] font-medium"
          style={{ color: 'var(--ink)' }}
        >
          {(!sidebarOpen || minimal) && <Mascot size={15} />}
          <span data-tauri-drag-region className="max-w-[320px] truncate">
            {title}
          </span>
          {!minimal && mainView !== 'browser' && isLocalConv && user?.tools_mode === 'full' && (
            <span
              className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--secondary-ink)',
              }}
              title={
                localBridgeConnected
                  ? `本地电脑模式已连接${activeLocalToolsCount > 0 ? `（${activeLocalToolsCount} 个本机工具执行中）` : ''}`
                  : '本地电脑模式（未连接）'
              }
            >
              <Laptop className="h-3 w-3" />
              <span>{localCwdLabel ? `本地 · ${localCwdLabel}` : '本地'}</span>
              <span
                className={`h-1.5 w-1.5 rounded-full ${activeLocalToolsCount > 0 ? 'animate-pulse' : ''}`}
                style={{
                  backgroundColor: localBridgeConnected ? 'var(--success)' : 'var(--tertiary-ink)',
                }}
              />
            </span>
          )}
          {!minimal && mainView !== 'browser' && isLocalConv && user?.tools_mode === 'full' && inTauri && (
            <button
              type="button"
              onClick={() => void handleLaunchLocalBrowser()}
              title="启动并连接本机 Chrome/Edge 浏览器供 AI 控制"
              className="no-drag inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: 'var(--surface)',
                color: 'var(--secondary-ink)',
              }}
            >
              <Globe className="h-3 w-3" />
              <span>本机浏览器</span>
            </button>
          )}
          {!minimal && activeConv?.running && (
            <span
              className="inline-block h-1.5 w-1.5 rounded-full animate-pulse"
              style={{ backgroundColor: 'var(--accent)' }}
              title="正在回复"
            />
          )}
        </div>
      </div>

      {/* Right Actions + Windows Window Controls */}
      <div className="flex h-full items-center">
        <div className="flex items-center gap-0.5 pr-1.5">
          {!minimal && (updaterStatus === 'available' || updaterStatus === 'downloading' || updaterStatus === 'installing') && (
            <button
              type="button"
              onClick={() => openSettings('account')}
              title="查看更新详情"
              className="no-drag mr-1 flex h-6.5 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--accent)',
                color: 'var(--on-accent)',
              }}
            >
              <ArrowUpCircle className="h-3 w-3" />
              <span>
                {updaterStatus === 'downloading'
                  ? `更新中 ${progressPct}%`
                  : updaterStatus === 'installing'
                    ? '正在安装…'
                    : `更新 v${latestVersion || ''}`}
              </span>
            </button>
          )}
          {!minimal && (
            <>
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                title="快速搜索 (Ctrl+K)"
                className="no-drag flex h-7 items-center gap-1.5 rounded-md px-2 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--secondary-ink)' }}
              >
                <Search className="h-[13.5px] w-[13.5px]" />
                <span className="hidden sm:inline font-mono text-[10.5px] opacity-70">Ctrl K</span>
              </button>
              {user?.tools_mode === 'full' && (
                <button
                  type="button"
                  onClick={() => (mainView === 'browser' ? closeCloudBrowser() : openCloudBrowser())}
                  title={mainView === 'browser' ? '返回对话' : '打开云浏览器'}
                  className="no-drag flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{
                    color: mainView === 'browser' ? 'var(--ink)' : 'var(--secondary-ink)',
                    backgroundColor: mainView === 'browser' ? 'var(--surface-subtle)' : undefined,
                  }}
                >
                  <Globe className="h-[15px] w-[15px]" />
                </button>
              )}
              {mainView !== 'browser' && (
                <button
                  type="button"
                  onClick={() => setRightPanelOpen(!rightPanelOpen)}
                  title={rightPanelOpen ? '关闭右侧工作台' : '打开右侧工作台'}
                  className="no-drag flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-subtle)]"
                  style={{
                    color: rightPanelOpen ? 'var(--ink)' : 'var(--secondary-ink)',
                    backgroundColor: rightPanelOpen ? 'var(--surface-subtle)' : undefined,
                  }}
                >
                  <PanelRight className="h-[15px] w-[15px]" />
                </button>
              )}
            </>
          )}
          <button
            type="button"
            onClick={toggleTheme}
            title={resolvedTheme === 'dark' ? '切换为浅色' : '切换为深色'}
            className="no-drag flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-[14.5px] w-[14.5px]" />
            ) : (
              <Moon className="h-[14.5px] w-[14.5px]" />
            )}
          </button>
        </div>

        {/* Windows Caption Controls */}
        <div className="no-drag flex h-full items-center">
          <button
            type="button"
            onClick={handleMinimize}
            title="最小化"
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={handleToggleMaximize}
            title={isMaximized ? '还原' : '最大化'}
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ color: 'var(--secondary-ink)' }}
          >
            {isMaximized ? (
              <Copy className="h-3 w-3 rotate-90" />
            ) : (
              <Square className="h-3 w-3" />
            )}
          </button>
          <button
            type="button"
            onClick={handleClose}
            title="关闭"
            className="flex h-full w-11 items-center justify-center transition-colors hover:bg-[#e81123] hover:text-white"
            style={{ color: 'var(--secondary-ink)' }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
