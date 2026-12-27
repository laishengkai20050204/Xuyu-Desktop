import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Loader2, X } from 'lucide-react';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { Composer } from './Composer';
import { Mascot } from './Mascot';
import { MessageBubble } from './MessageBubble';

export const ChatView: React.FC = () => {
  const activeConvId = useChatStore((s) => s.activeConvId);
  const messagesByConv = useChatStore((s) => s.messagesByConv);
  const loadingConvId = useChatStore((s) => s.loadingConvId);
  const errorBanner = useChatStore((s) => s.errorBanner);
  const clearError = useChatStore((s) => s.clearError);
  const jumpToMessageId = useChatStore((s) => s.jumpToMessageId);
  const setJumpToMessageId = useChatStore((s) => s.setJumpToMessageId);
  const model = useSettingsStore((s) => s.model);
  const models = useSettingsStore((s) => s.models);

  const [recalledDraft, setRecalledDraft] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const shouldStickRef = useRef(true);

  const messages = activeConvId ? messagesByConv[activeConvId] || [] : [];
  const activeRunMsg = [...messages]
    .reverse()
    .find((m) => (m.status === 'running' || m.status === 'queued') && m.run_id);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    shouldStickRef.current = dist < 140;
    setShowScrollBottom(dist > 260);
  };

  useEffect(() => {
    shouldStickRef.current = true;
    bottomRef.current?.scrollIntoView({ behavior: 'auto' });
  }, [activeConvId]);

  useEffect(() => {
    if (shouldStickRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, activeRunMsg?.progress?.label, activeRunMsg?.trace.length]);

  useEffect(() => {
    if (!jumpToMessageId) return;
    const el = document.getElementById(`msg-${jumpToMessageId}`);
    if (el) {
      shouldStickRef.current = false;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.animate(
        [
          { outline: '2px solid transparent' },
          { outline: '2px solid var(--border-focus)' },
          { outline: '2px solid transparent' },
        ],
        { duration: 1400 },
      );
    }
    setJumpToMessageId(null);
  }, [jumpToMessageId, setJumpToMessageId]);

  const activeModelName = models.find((m) => m.id === model)?.label || model;

  return (
    <main className="relative flex min-w-0 flex-1 flex-col" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Error Banner */}
      {errorBanner && (
        <div className="mx-auto mt-3 w-full max-w-[820px] px-5">
          <div
            className="flex items-center gap-2 rounded-xl px-3.5 py-2 text-[12.5px]"
            style={{
              backgroundColor: 'var(--destructive-soft)',
              color: 'var(--destructive)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="flex-1">{errorBanner}</span>
            <button type="button" onClick={clearError} className="p-0.5 opacity-75 hover:opacity-100">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Messages Viewport */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="min-h-0 flex-1 overflow-y-auto px-5"
      >
        {loadingConvId && activeConvId === loadingConvId && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在加载对话…</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center pb-12 text-center animate-fade-up">
            <Mascot size={52} className="mb-5" />
            <h2 className="font-serif-brand text-[32px] font-normal" style={{ color: 'var(--ink)' }}>
              絮语
            </h2>
            <p className="mt-2 max-w-[360px] text-[13.5px] leading-relaxed" style={{ color: 'var(--secondary-ink)' }}>
              极简多引擎 AI 智能体工作台 · 与你的 iOS 端实时云同步
            </p>
            {activeModelName && (
              <div
                className="mt-5 rounded-full border px-3 py-1 text-[11.5px]"
                style={{
                  borderColor: 'var(--hairline)',
                  backgroundColor: 'var(--surface)',
                  color: 'var(--secondary-ink)',
                }}
              >
                当前引擎：{activeModelName}
              </div>
            )}
          </div>
        ) : (
          <div className="mx-auto flex w-full max-w-[820px] flex-col gap-6 py-7">
            {messages.map((msg) => (
              <div key={msg.clientID || msg.id} id={`msg-${msg.id}`} className="rounded-xl">
                <MessageBubble
                  message={msg}
                  onRecallToInput={(txt) => setRecalledDraft(txt)}
                />
              </div>
            ))}
            <div ref={bottomRef} className="h-2" />
          </div>
        )}
      </div>

      {/* Scroll to Bottom Button */}
      {showScrollBottom && (
        <button
          type="button"
          onClick={() => {
            shouldStickRef.current = true;
            bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
          }}
          className="absolute bottom-[128px] left-1/2 z-20 flex h-8 w-8 -translate-x-1/2 items-center justify-center rounded-full border transition-all hover:scale-105"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--hairline)',
            color: 'var(--ink)',
            boxShadow: 'var(--shadow)',
          }}
          title="回到底部"
        >
          <ArrowDown className="h-4 w-4" />
        </button>
      )}

      {/* Bottom Floating Composer */}
      <Composer
        externalDraft={recalledDraft}
        onExternalDraftConsumed={() => setRecalledDraft(null)}
        activeRunId={activeRunMsg?.run_id || null}
      />
    </main>
  );
};
