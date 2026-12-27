import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Loader2,
  Maximize2,
  Pin,
  PinOff,
  RotateCw,
} from 'lucide-react';
import { getAuthenticatedText, saveBytesToDisk } from '../api/fileCache';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  displayFileTitle,
  isInteractiveHTML,
  isSVGFile,
  type FileAttachment,
  type JSONValue,
} from '../types/xuyu';

interface WebArtifactFrameProps {
  file: FileAttachment;
  inlineMode?: boolean;
  fullHeight?: boolean;
}

function buildInjectedBridge(
  file: FileAttachment,
  theme: 'light' | 'dark',
  instanceId: string,
  inlineMode: boolean,
): string {
  const initState = JSON.stringify(file.state || {});
  const metaJSON = JSON.stringify({
    id: file.id,
    mode: file.mode || 'synced',
    status: file.status || 'open',
    instanceId,
    theme,
    inlineMode,
  });

  return `<script>
(function() {
  var META = ${metaJSON};
  var INIT_STATE = ${initState};
  var currentTheme = META.theme === 'dark' ? 'dark' : 'light';
  var themeListeners = [];
  var lastManualAt = 0;
  var autoTimer = null;

  function sendBridge(msg) {
    try {
      window.parent.postMessage(Object.assign({ __xuyu: true, instanceId: META.instanceId, artifactId: META.id }, msg), '*');
    } catch (e) {}
  }

  // Compatibility shim for iOS WKWebView artifacts
  window.webkit = window.webkit || {};
  window.webkit.messageHandlers = window.webkit.messageHandlers || {};
  window.webkit.messageHandlers.xuyuBridge = {
    postMessage: function(payload) {
      if (payload && typeof payload === 'object') sendBridge(payload);
    }
  };

  function ensureThemeBase() {
    var host = document.head || document.documentElement;
    if (!host) return;
    if (!document.getElementById('xuyu-theme-base')) {
      var st = document.createElement('style');
      st.id = 'xuyu-theme-base';
      st.textContent = [
        ':root, html[data-theme="light"] {',
        '  color-scheme: light;',
        '  --xuyu-bg: #FAFAFA;',
        '  --xuyu-surface: #FFFFFF;',
        '  --xuyu-surface-subtle: #F1F1EF;',
        '  --xuyu-ink: #111113;',
        '  --xuyu-secondary-ink: #636366;',
        '  --xuyu-tertiary-ink: #9A9A9E;',
        '  --xuyu-border: rgba(0, 0, 0, 0.08);',
        '  --xuyu-accent: #111113;',
        '  --xuyu-accent-soft: #ECECE9;',
        '}',
        'html[data-theme="dark"] {',
        '  color-scheme: dark;',
        '  --xuyu-bg: #0C0C0E;',
        '  --xuyu-surface: #151518;',
        '  --xuyu-surface-subtle: #1A1A1D;',
        '  --xuyu-ink: #F2F2F0;',
        '  --xuyu-secondary-ink: #98989D;',
        '  --xuyu-tertiary-ink: #636368;',
        '  --xuyu-border: rgba(255, 255, 255, 0.10);',
        '  --xuyu-accent: #F2F2F0;',
        '  --xuyu-accent-soft: #242427;',
        '}',
        ':where(html, body) {',
        '  background-color: var(--xuyu-bg);',
        '  color: var(--xuyu-ink);',
        '}'
      ].join('\\n');
      host.insertBefore(st, host.firstChild);
    }
  }

  function applyTheme(next) {
    var t = next === 'dark' ? 'dark' : 'light';
    var changed = currentTheme !== t;
    currentTheme = t;
    ensureThemeBase();
    var root = document.documentElement;
    if (root) {
      root.setAttribute('data-theme', t);
      root.style.colorScheme = t;
      root.classList.toggle('dark', t === 'dark');
      root.classList.toggle('light', t === 'light');
    }
    if (window.xuyu) window.xuyu.theme = t;
    if (changed) {
      for (var i = 0; i < themeListeners.length; i++) {
        try { themeListeners[i](t); } catch (e) {}
      }
      try { window.dispatchEvent(new CustomEvent('xuyu:themechange', { detail: { theme: t } })); } catch (e) {}
    }
  }

  window.xuyu = Object.assign(window.xuyu || {}, {
    theme: currentTheme,
    artifactId: META.id,
    mode: META.mode,
    status: META.status,
    state: (INIT_STATE && typeof INIT_STATE === 'object' && !Array.isArray(INIT_STATE)) ? Object.assign({}, INIT_STATE) : {},
    _listeners: [],
    onThemeChange: function(fn) {
      if (typeof fn === 'function') themeListeners.push(fn);
    },
    setState: function(next) {
      if (!next || typeof next !== 'object' || Array.isArray(next)) return;
      lastManualAt = Date.now();
      this.state = Object.assign({}, next);
      sendBridge({ type: 'setState', state: this.state });
      for (var i = 0; i < this._listeners.length; i++) {
        try { this._listeners[i](this.state); } catch (e) {}
      }
    },
    submit: function(payload, summary) {
      var data = (payload && typeof payload === 'object' && !Array.isArray(payload)) ? payload : this.state;
      this.state = Object.assign({}, data);
      this.status = 'submitted';
      sendBridge({ type: 'submit', state: this.state, summary: typeof summary === 'string' ? summary : '' });
    },
    onStateChange: function(fn) {
      if (typeof fn === 'function') this._listeners.push(fn);
    }
  });
  window.__xuyuApplyTheme = applyTheme;

  window.addEventListener('message', function(ev) {
    var d = ev.data;
    if (d && d.__xuyuTheme) applyTheme(d.__xuyuTheme);
  });

  function fieldKey(el) {
    if (!el || !el.tagName) return null;
    var tag = el.tagName.toLowerCase();
    if (tag !== 'input' && tag !== 'textarea' && tag !== 'select') return null;
    if (el.type === 'password' || el.type === 'file' || el.type === 'submit' || el.type === 'button') return null;
    return el.getAttribute('data-xuyu-key') || el.name || el.id || null;
  }

  function readVal(el) {
    var tag = el.tagName.toLowerCase();
    if (tag === 'select') {
      if (el.multiple) return Array.prototype.slice.call(el.selectedOptions || []).map(function(o) { return o.value; });
      return el.value;
    }
    if (el.type === 'checkbox') {
      if (el.name) {
        var peers = document.querySelectorAll('input[type="checkbox"][name="' + CSS.escape(el.name) + '"]');
        if (peers.length > 1) {
          return Array.prototype.slice.call(peers).filter(function(p) { return p.checked; }).map(function(p) { return p.value || 'on'; });
        }
      }
      return !!el.checked;
    }
    if (el.type === 'radio') return el.checked ? el.value : undefined;
    if (el.type === 'range' || el.type === 'number') {
      var n = Number(el.value);
      return isNaN(n) ? el.value : n;
    }
    return el.value;
  }

  function hydrateDOM() {
    var st = window.xuyu.state || {};
    var controls = document.querySelectorAll('input, textarea, select');
    for (var i = 0; i < controls.length; i++) {
      var el = controls[i];
      var k = fieldKey(el);
      if (!k || !(k in st)) continue;
      var val = st[k];
      var tag = el.tagName.toLowerCase();
      try {
        if (el.type === 'checkbox') {
          el.checked = Array.isArray(val) ? val.indexOf(el.value) !== -1 : !!val;
        } else if (el.type === 'radio') {
          el.checked = String(el.value) === String(val);
        } else if (tag === 'select' && el.multiple && Array.isArray(val)) {
          for (var j = 0; j < el.options.length; j++) el.options[j].selected = val.indexOf(el.options[j].value) !== -1;
        } else if (val !== null && val !== undefined) {
          el.value = String(val);
        }
      } catch (e) {}
    }
  }

  function onAutoChange(ev) {
    var k = fieldKey(ev.target);
    if (!k) return;
    var val = readVal(ev.target);
    if (val === undefined) return;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(function() {
      if (Date.now() - lastManualAt < 120) return;
      var next = Object.assign({}, window.xuyu.state || {});
      next[k] = val;
      window.xuyu.state = next;
      sendBridge({ type: 'setState', state: next });
    }, 220);
  }

  applyTheme(currentTheme);
  document.addEventListener('DOMContentLoaded', function() {
    applyTheme(currentTheme);
    hydrateDOM();
  }, { once: true });
  document.addEventListener('input', onAutoChange, true);
  document.addEventListener('change', onAutoChange, true);

  if (META.inlineMode) {
    var lastH = 0;
    var timer = null;
    function ensureInlineCSS() {
      if (document.getElementById('xuyu-inline-fit')) return;
      var host = document.head || document.documentElement;
      if (!host) return;
      var st = document.createElement('style');
      st.id = 'xuyu-inline-fit';
      st.textContent = 'html, body { height: auto !important; min-height: 0 !important; }';
      host.appendChild(st);
    }
    function measure() {
      var body = document.body;
      if (!body) return 0;
      var maxB = 0;
      var kids = body.children;
      for (var i = 0; i < kids.length; i++) {
        var el = kids[i];
        var cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
        var r = el.getBoundingClientRect();
        var mb = parseFloat(cs.marginBottom) || 0;
        var b = r.bottom + (window.scrollY || 0) + mb;
        if (b > maxB) maxB = b;
      }
      var pb = parseFloat(window.getComputedStyle(body).paddingBottom) || 0;
      return Math.max(maxB > 0 ? Math.ceil(maxB + pb) : 0, Math.ceil(body.offsetHeight || 0));
    }
    function report() {
      ensureInlineCSS();
      var h = measure();
      if (h > 20 && Math.abs(h - lastH) > 3) {
        lastH = h;
        sendBridge({ type: 'resize', height: h });
      }
    }
    function schedule() {
      if (timer) clearTimeout(timer);
      timer = setTimeout(report, 100);
    }
    window.addEventListener('DOMContentLoaded', function() {
      report();
      setTimeout(report, 200);
      setTimeout(report, 650);
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        try { new ResizeObserver(schedule).observe(document.body); } catch (e) {}
      }
      if (typeof MutationObserver !== 'undefined' && document.body) {
        try { new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, attributes: true }); } catch (e) {}
      }
    });
    window.addEventListener('load', schedule);
  }
})();
</script>`;
}

function wrapContentWithBridge(raw: string, isSVG: boolean, bridgeScript: string): string {
  if (isSVG) {
    return `<!doctype html><html><head><meta charset="utf-8">${bridgeScript}<style>html,body{margin:0;padding:8px;display:flex;align-items:center;justify-content:center;background:transparent;}svg{max-width:100%;height:auto;}</style></head><body>${raw}</body></html>`;
  }
  if (/<head[^>]*>/i.test(raw)) {
    return raw.replace(/<head[^>]*>/i, (m) => `${m}${bridgeScript}`);
  }
  if (/<html[^>]*>/i.test(raw)) {
    return raw.replace(/<html[^>]*>/i, (m) => `${m}<head><meta charset="utf-8">${bridgeScript}</head>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${bridgeScript}</head><body>${raw}</body></html>`;
}

export const WebArtifactFrame: React.FC<WebArtifactFrameProps> = ({
  file,
  inlineMode = true,
  fullHeight = false,
}) => {
  const baseURL = useSettingsStore((s) => s.baseURL);
  const token = useSettingsStore((s) => s.token);
  const resolvedTheme = useSettingsStore((s) => s.resolvedTheme);

  const accountArtifacts = useChatStore((s) => s.accountArtifacts);
  const syncArtifactState = useChatStore((s) => s.syncArtifactState);
  const submitArtifact = useChatStore((s) => s.submitArtifact);
  const togglePinArtifact = useChatStore((s) => s.togglePinArtifact);
  const openPreview = useChatStore((s) => s.openPreview);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const instanceId = useMemo(
    () => `wf-${file.id}-${Math.random().toString(36).slice(2, 8)}`,
    [file.id],
  );

  const [rawContent, setRawContent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [height, setHeight] = useState<number>(isSVGFile(file) ? 240 : 340);
  const [syncedBadge, setSyncedBadge] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const isPinned =
    file.scope === 'account' || accountArtifacts.some((a) => a.id === file.id);

  // Load raw HTML/SVG content via authenticated transport
  useEffect(() => {
    let active = true;
    setError(null);
    getAuthenticatedText(baseURL, token, file.id, file.content_rev ?? 1)
      .then((txt) => {
        if (active) setRawContent(txt);
      })
      .catch((e) => {
        if (active) setError((e as Error).message || '加载失败');
      });
    return () => {
      active = false;
    };
  }, [baseURL, token, file.id, file.content_rev, reloadKey]);

  // Listen to bridge postMessages from this iframe instance
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const d = ev.data as
        | {
            __xuyu?: boolean;
            instanceId?: string;
            type?: string;
            height?: number;
            state?: Record<string, JSONValue>;
            summary?: string;
          }
        | undefined;
      if (!d || !d.__xuyu || d.instanceId !== instanceId) return;
      if (d.type === 'resize' && typeof d.height === 'number' && d.height > 24) {
        setHeight(Math.min(Math.max(Math.ceil(d.height), 120), 1400));
        return;
      }
      if (!isInteractiveHTML(file)) return;
      if (d.type === 'setState' && d.state && typeof d.state === 'object') {
        syncArtifactState(file.id, d.state);
        setSyncedBadge(true);
        window.setTimeout(() => setSyncedBadge(false), 1800);
      } else if (d.type === 'submit' && d.state && typeof d.state === 'object') {
        void submitArtifact(file.id, d.state, d.summary || null);
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [file, instanceId, syncArtifactState, submitArtifact]);

  // Live theme sync without reloading iframe
  useEffect(() => {
    try {
      iframeRef.current?.contentWindow?.postMessage({ __xuyuTheme: resolvedTheme }, '*');
    } catch {
      // ignore
    }
  }, [resolvedTheme]);

  // Lock initial theme for srcDoc so theme toggles don't cause reload
  const initialThemeRef = useRef(resolvedTheme);
  const srcDoc = useMemo(() => {
    if (rawContent === null) return '';
    const bridge = buildInjectedBridge(file, initialThemeRef.current, instanceId, inlineMode);
    return wrapContentWithBridge(rawContent, isSVGFile(file), bridge);
  }, [rawContent, file.id, file.content_rev, instanceId, inlineMode, reloadKey]);

  const handleDownload = async () => {
    try {
      const { bytes, contentType } = await xuyuAPI.downloadFileBytes({ baseURL, token }, file.id);
      await saveBytesToDisk(bytes, file.name, contentType);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className={`group relative overflow-hidden rounded-xl border ${
        fullHeight ? 'flex h-full flex-col' : 'my-3'
      }`}
      style={{
        backgroundColor: 'var(--surface)',
        borderColor: 'var(--hairline)',
      }}
    >
      {/* Subtle Top Toolbar */}
      <div
        className="flex h-9 shrink-0 items-center justify-between border-b px-3 text-[12px]"
        style={{
          backgroundColor: 'var(--surface-subtle)',
          borderColor: 'var(--hairline)',
          color: 'var(--secondary-ink)',
        }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium" style={{ color: 'var(--ink)' }}>
            {displayFileTitle(file)}
          </span>
          <span className="shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] uppercase opacity-70" style={{ backgroundColor: 'var(--surface)' }}>
            {isSVGFile(file) ? 'SVG' : 'HTML'}
          </span>
          {syncedBadge && (
            <span className="flex shrink-0 items-center gap-0.5 text-[11px]" style={{ color: 'var(--success)' }}>
              <Check className="h-3 w-3" />
              已同步
            </span>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => void togglePinArtifact(file.id, !isPinned, { title: displayFileTitle(file) })}
            title={isPinned ? '从常驻工件移除' : '固定到常驻工件'}
            className="flex h-6.5 w-6.5 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface)]"
            style={{ color: isPinned ? 'var(--ink)' : 'var(--tertiary-ink)' }}
          >
            {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            title="重新加载"
            className="flex h-6.5 w-6.5 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface)]"
            style={{ color: 'var(--tertiary-ink)' }}
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            title="保存文件"
            className="flex h-6.5 w-6.5 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface)]"
            style={{ color: 'var(--tertiary-ink)' }}
          >
            <Download className="h-3.5 w-3.5" />
          </button>
          {!fullHeight && (
            <button
              type="button"
              onClick={() => openPreview({ type: 'artifact-file', file })}
              title="在右侧画布展开"
              className="flex h-6.5 w-6.5 items-center justify-center rounded-md transition-colors hover:bg-[var(--surface)]"
              style={{ color: 'var(--tertiary-ink)' }}
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Viewport */}
      <div className={fullHeight ? 'relative min-h-0 flex-1' : 'relative'}>
        {error ? (
          <div className="flex h-40 items-center justify-center text-[13px]" style={{ color: 'var(--destructive)' }}>
            {error}
          </div>
        ) : rawContent === null ? (
          <div className="flex h-40 items-center justify-center gap-2 text-[13px]" style={{ color: 'var(--tertiary-ink)' }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>正在渲染工件…</span>
          </div>
        ) : (
          <iframe
            ref={iframeRef}
            title={displayFileTitle(file)}
            sandbox="allow-scripts allow-forms allow-modals allow-popups"
            srcDoc={srcDoc}
            className="w-full border-0 bg-transparent transition-[height] duration-200"
            style={{
              height: fullHeight ? '100%' : `${height}px`,
              display: 'block',
            }}
          />
        )}
      </div>
    </div>
  );
};
