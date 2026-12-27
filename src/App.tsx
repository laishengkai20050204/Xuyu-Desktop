import React, { useEffect } from 'react';
import { AuthScreen } from './components/AuthScreen';
import { ChatView } from './components/ChatView';
import { CommandPalette } from './components/CommandPalette';
import { RightPanel } from './components/RightPanel';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { TitleBar } from './components/TitleBar';
import { useChatStore } from './store/useChatStore';
import { useSettingsStore } from './store/useSettingsStore';

export const App: React.FC = () => {
  const token = useSettingsStore((s) => s.token);
  const syncResolvedTheme = useSettingsStore((s) => s.syncResolvedTheme);
  const connect = useChatStore((s) => s.connect);
  const setCommandPaletteOpen = useChatStore((s) => s.setCommandPaletteOpen);
  const setSidebarOpen = useChatStore((s) => s.setSidebarOpen);
  const startNewConversation = useChatStore((s) => s.startNewConversation);

  // Sync system theme preference
  useEffect(() => {
    syncResolvedTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => syncResolvedTheme();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [syncResolvedTheme]);

  // Connect backend when authenticated
  useEffect(() => {
    if (token) {
      void connect();
    }
  }, [token, connect]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+N, Ctrl+B)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!token) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(!useChatStore.getState().commandPaletteOpen);
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        startNewConversation();
      } else if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        setSidebarOpen(!useChatStore.getState().sidebarOpen);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [token, setCommandPaletteOpen, setSidebarOpen, startNewConversation]);

  if (!token) {
    return (
      <div className="flex h-full w-full flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
        <TitleBar minimal />
        <div className="min-h-0 flex-1">
          <AuthScreen />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
      <TitleBar />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <Sidebar />
        <ChatView />
        <RightPanel />
      </div>
      <CommandPalette />
      <SettingsModal />
    </div>
  );
};
