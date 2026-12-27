import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  Globe,
  Loader2,
  Plus,
  RotateCw,
  Send,
  X,
} from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { BrowserTabItem } from '../types/xuyu';

const QUICK_KEYS = ['Enter', 'Backspace', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown'];

export const CloudBrowserPane: React.FC = () => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const user = useSettingsStore((s) => s.user);
  const closeCloudBrowser = useChatStore((s) => s.closeCloudBrowser);

  const [tabs, setTabs] = useState<BrowserTabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [frameUrl, setFrameUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [available, setAvailable] = useState<boolean>(true);
  const [busy, setBusy] = useState(false);
  const [typeText, setTypeText] = useState('');

  const seqRef = useRef(0);
  const prevBlobRef = useRef<string | null>(null);
  const activeTabRef = useRef<string | null>(null);
  activeTabRef.current = activeTabId;
  const imgRef = useRef<HTMLImageElement | null>(null);

  const applyState = useCallback((st: {
    available: boolean;
    error?: string | null;
    tabs?: BrowserTabItem[] | null;
    active_tab_id?: string | null;
    url?: string | null;
  }) => {
    setAvailable(st.available);
    setError(st.error || null);
    if (st.tabs) setTabs(st.tabs);
    if (st.active_tab_id) setActiveTabId(st.active_tab_id);
    if (st.url && document.activeElement?.getAttribute('data-browser-url') !== '1') {
      setUrlInput(st.url);
    }
  }, []);

  const perform = useCallback(
    async (payload: Record<string, unknown>) => {
      setBusy(true);
      try {
        const res = await xuyuAPI.browserAction({ baseURL, token }, {
          tab_id: activeTabRef.current || undefined,
          ...payload,
        });
        applyState(res);
        seqRef.current = 0;
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [baseURL, token, applyState],
  );

  // Initial state & frame polling loop
  useEffect(() => {
    if (user?.tools_mode !== 'full') return;
    let alive = true;
    let timer = 0;

    xuyuAPI
      .browserState({ baseURL, token })
      .then((st) => {
        if (alive) applyState(st);
      })
      .catch((e) => {
        if (alive) {
          setAvailable(false);
          setError((e as Error).message);
        }
      });

    const poll = async () => {
      if (!alive) return;
      try {
        const res = await xuyuAPI.browserFrame(
          { baseURL, token },
          activeTabRef.current,
          seqRef.current,
        );
        if (!alive) return;
        setAvailable(true);
        setError(null);
        seqRef.current = res.seq;
        if (res.tabId && !activeTabRef.current) setActiveTabId(res.tabId);
        if (res.url && document.activeElement?.getAttribute('data-browser-url') !== '1') {
          setUrlInput(res.url);
        }
        if (!res.notModified) {
          const copy = new Uint8Array(res.bytes);
          const nextUrl = URL.createObjectURL(new Blob([copy], { type: res.contentType }));
          if (prevBlobRef.current) URL.revokeObjectURL(prevBlobRef.current);
          prevBlobRef.current = nextUrl;
          setFrameUrl(nextUrl);
        }
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive) timer = window.setTimeout(poll, 650);
      }
    };

    timer = window.setTimeout(poll, 250);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      if (prevBlobRef.current) {
        URL.revokeObjectURL(prevBlobRef.current);
        prevBlobRef.current = null;
      }
    };
  }, [baseURL, token, user?.tools_mode, applyState]);

  if (user?.tools_mode !== 'full') {
    return (
      <div
        className="flex h-full flex-col items-center justify-center px-6 text-center"
        style={{ color: 'var(--tertiary-ink)' }}
      >
        <Globe className="mb-2.5 h-7 w-7 opacity-40" />
        <div className="text-[13.5px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
          当前账号未开启云浏览器权限
        </div>
        <p className="mt-1 text-[12px]">仅完整权限（full）账号可使用云端浏览器视图。</p>
      </div>
    );
  }

  const handleCanvasClick = (e: React.MouseEvent<HTMLImageElement>) => {
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    void perform({ action: 'tap', u, v });
  };

  const handleWheel = (e: React.WheelEvent<HTMLImageElement>) => {
    const img = imgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(rect.width, 1)));
    const v = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(rect.height, 1)));
    void xuyuAPI.browserAction(
      { baseURL, token },
      { action: 'scroll', tab_id: activeTabRef.current || undefined, u, v, delta_x: e.deltaX, delta_y: e.deltaY },
    );
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Tab Strip with Back-to-Chat */}
      <div
        className="flex h-10 shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--sidebar)' }}
      >
        <button
          type="button"
          onClick={closeCloudBrowser}
          className="mr-1 flex h-7 shrink-0 items-center gap-1 rounded-md border px-2 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)', backgroundColor: 'var(--surface)' }}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          <span>返回对话</span>
        </button>

        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => void perform({ action: 'select_tab', target_tab_id: tab.id })}
              className="group flex h-7 max-w-[200px] shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-[12px]"
              style={{
                backgroundColor: active ? 'var(--surface)' : 'transparent',
                color: active ? 'var(--ink)' : 'var(--secondary-ink)',
                border: active ? '1px solid var(--hairline)' : '1px solid transparent',
              }}
            >
              <Globe className="h-3 w-3 shrink-0 opacity-60" />
              <span className="truncate flex-1">{tab.title || tab.url || '新标签页'}</span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void perform({ action: 'close_tab', target_tab_id: tab.id });
                }}
                className="opacity-40 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => void perform({ action: 'new_tab', url: 'about:blank' })}
          title="新建标签页"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Address & Nav Bar */}
      <div
        className="flex h-11 shrink-0 items-center gap-1.5 border-b px-3"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)' }}
      >
        <button
          type="button"
          onClick={() => void perform({ action: 'back' })}
          title="后退"
          className="flex h-7.5 w-7.5 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void perform({ action: 'forward' })}
          title="前进"
          className="flex h-7.5 w-7.5 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => void perform({ action: 'reload' })}
          title="刷新"
          className="flex h-7.5 w-7.5 items-center justify-center rounded-md hover:bg-[var(--surface-subtle)]"
          style={{ color: 'var(--secondary-ink)' }}
        >
          <RotateCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        </button>
        <input
          data-browser-url="1"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && urlInput.trim()) {
              void perform({ action: 'navigate', url: urlInput.trim() });
            }
          }}
          placeholder="输入网址并回车…"
          className="h-8 min-w-0 flex-1 rounded-lg border px-3 font-mono-code text-[12.5px] outline-none focus:border-[var(--border-focus)]"
          style={{
            backgroundColor: 'var(--bg)',
            color: 'var(--ink)',
            borderColor: 'var(--hairline)',
          }}
        />
        <span
          className="ml-1 hidden sm:inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px]"
          style={{
            backgroundColor: available ? 'var(--success-soft)' : 'var(--destructive-soft)',
            color: available ? 'var(--success)' : 'var(--destructive)',
          }}
        >
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: 'currentColor' }} />
          {available ? '已连接' : '未连接'}
        </span>
      </div>

      {/* Live Canvas */}
      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3"
        style={{ backgroundColor: 'var(--code-block)' }}
      >
        {!available && error ? (
          <div className="px-6 text-center text-[13px]" style={{ color: 'var(--destructive)' }}>
            {error}
          </div>
        ) : frameUrl ? (
          <img
            ref={imgRef}
            src={frameUrl}
            alt="Cloud Browser"
            onClick={handleCanvasClick}
            onWheel={handleWheel}
            className="max-h-full max-w-full cursor-crosshair rounded-lg border object-contain select-none shadow-sm"
            style={{ borderColor: 'var(--hairline)' }}
          />
        ) : (
          <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            正在连接云浏览器画面…
          </div>
        )}
      </div>

      {/* Remote Text Input & Special Keys */}
      <div
        className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2.5"
        style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)' }}
      >
        <div className="flex min-w-[240px] flex-1 items-center gap-1.5">
          <input
            value={typeText}
            onChange={(e) => setTypeText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && typeText) {
                const txt = typeText;
                setTypeText('');
                void perform({ action: 'text', text: txt, submit: true });
              }
            }}
            placeholder="向远程页面输入文字并按 Enter 提交…"
            className="h-8 flex-1 rounded-lg border px-3 text-[12.5px] outline-none focus:border-[var(--border-focus)]"
            style={{
              backgroundColor: 'var(--bg)',
              color: 'var(--ink)',
              borderColor: 'var(--hairline)',
            }}
          />
          <button
            type="button"
            disabled={!typeText}
            onClick={() => {
              const txt = typeText;
              setTypeText('');
              void perform({ action: 'text', text: txt, submit: false });
            }}
            className="flex h-8 items-center gap-1 rounded-lg px-3 text-[12px] font-medium disabled:opacity-35"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent)' }}
          >
            <Send className="h-3.5 w-3.5" />
            输入
          </button>
        </div>
        <div className="flex flex-wrap gap-1">
          {QUICK_KEYS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => void perform({ action: 'key', key: k })}
              className="rounded-md border px-2 py-1 font-mono text-[11px] transition-colors hover:bg-[var(--surface-subtle)]"
              style={{ borderColor: 'var(--hairline)', color: 'var(--secondary-ink)' }}
            >
              {k}
            </button>
          ))}
        </div>
      </div>
    </main>
  );
};
