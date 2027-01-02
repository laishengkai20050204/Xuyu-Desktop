import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRightToLine,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  X,
} from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useSettingsStore } from '../store/useSettingsStore';
import type { MediaCommand, MediaPlayMode, MediaTrack } from '../types/xuyu';

const PLAY_MODE_KEY = 'xuyu_media_play_mode';
const PLAY_MODE_ORDER: MediaPlayMode[] = ['list_loop', 'sequence', 'single_loop', 'shuffle'];
const PLAY_MODE_LABEL: Record<MediaPlayMode, string> = {
  list_loop: '列表循环',
  sequence: '顺序播放',
  single_loop: '单曲循环',
  shuffle: '随机播放',
};

function parsePlayMode(raw: unknown): MediaPlayMode | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim().toLowerCase();
  if (['list_loop', 'list', 'loop', 'repeat_all', 'all', '列表循环', '循环'].includes(s)) return 'list_loop';
  if (['sequence', 'sequential', 'order', 'ordered', '顺序', '顺序播放'].includes(s)) return 'sequence';
  if (['single_loop', 'single', 'repeat_one', 'one', '单曲', '单曲循环'].includes(s)) return 'single_loop';
  if (['shuffle', 'random', 'rand', '随机', '随机播放'].includes(s)) return 'shuffle';
  return null;
}

function loadPlayMode(): MediaPlayMode {
  try {
    return parsePlayMode(localStorage.getItem(PLAY_MODE_KEY)) || 'list_loop';
  } catch {
    return 'list_loop';
  }
}

function resolveStreamURL(baseURL: string, streamPath: string): string {
  if (/^https?:\/\//i.test(streamPath)) return streamPath;
  let root = (baseURL || '').trim().replace(/\/+$/, '');
  if (root.endsWith('/chat/completions')) root = root.slice(0, -'/chat/completions'.length);
  if (root.endsWith('/v1')) root = root.slice(0, -3);
  root = root.replace(/\/+$/, '');
  return root + (streamPath.startsWith('/') ? streamPath : '/' + streamPath);
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

interface MediaMiniBarProps {
  incomingCommands?: MediaCommand[];
  onCommandsConsumed?: () => void;
}

export const MediaMiniBar: React.FC<MediaMiniBarProps> = ({
  incomingCommands,
  onCommandsConsumed,
}) => {
  const token = useSettingsStore((s) => s.token);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const [queue, setQueue] = useState<MediaTrack[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playMode, setPlayMode] = useState<MediaPlayMode>(() => loadPlayMode());
  const [showPlaylist, setShowPlaylist] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSeqRef = useRef(-1);
  const queueRef = useRef<MediaTrack[]>([]);
  const idxRef = useRef(-1);
  const modeRef = useRef<MediaPlayMode>(playMode);
  const historyRef = useRef<string[]>([]);
  const lastReportRef = useRef(0);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    idxRef.current = currentIndex;
  }, [currentIndex]);
  useEffect(() => {
    modeRef.current = playMode;
  }, [playMode]);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const updatePlayMode = useCallback((next: MediaPlayMode) => {
    modeRef.current = next;
    setPlayMode(next);
    try {
      localStorage.setItem(PLAY_MODE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }, []);

  const pickRandomIndex = useCallback((len: number, exclude: number): number => {
    if (len <= 1) return 0;
    const pool: number[] = [];
    for (let i = 0; i < len; i++) {
      if (i !== exclude) pool.push(i);
    }
    return pool[Math.floor(Math.random() * pool.length)] ?? 0;
  }, []);

  const reportState = useCallback(
    (
      force = false,
      overrides?: Partial<{
        playing: boolean;
        track: MediaTrack | null;
        pos: number;
        dur: number;
        vol: number;
        mode: MediaPlayMode;
        queue: MediaTrack[];
        idx: number;
      }>,
    ) => {
      if (!token) return;
      const now = Date.now();
      if (!force && now - lastReportRef.current < 4000) return;
      lastReportRef.current = now;
      const el = audioRef.current;
      const q = overrides?.queue ?? queueRef.current;
      const qi = overrides?.idx ?? idxRef.current;
      const tr = overrides?.track !== undefined ? overrides.track : qi >= 0 ? q[qi] : null;
      void xuyuAPI.reportMediaState(getAPICtx(), {
        playing: overrides?.playing ?? (el ? !el.paused : false),
        title: tr?.title || '',
        artist: tr?.artist || '',
        track_id: tr?.id || '',
        position: overrides?.pos ?? (el?.currentTime || 0),
        duration: overrides?.dur ?? (Number.isFinite(el?.duration) ? el?.duration || 0 : tr?.duration || 0),
        volume: overrides?.vol ?? (el?.volume ?? volume),
        device: 'desktop',
        play_mode: overrides?.mode ?? modeRef.current,
        queue_index: qi,
        queue: q.slice(0, 100).map((t) => ({ id: t.id, title: t.title, artist: t.artist })),
      });
    },
    [getAPICtx, token, volume],
  );

  const playTrack = useCallback(
    (track: MediaTrack, opts?: { recordHistory?: boolean; forcedQueue?: MediaTrack[]; forcedIndex?: number }) => {
      const ctx = getAPICtx();
      const src = resolveStreamURL(ctx.baseURL, track.stream_path);
      const recordHistory = opts?.recordHistory !== false;
      const prevTrack = idxRef.current >= 0 ? queueRef.current[idxRef.current] : null;
      if (recordHistory && prevTrack && prevTrack.id !== track.id) {
        historyRef.current.push(prevTrack.id);
        if (historyRef.current.length > 40) historyRef.current.shift();
      }
      let nextQueue = opts?.forcedQueue ?? queueRef.current;
      let nextIdx = opts?.forcedIndex ?? nextQueue.findIndex((t) => t.id === track.id);
      if (nextIdx < 0) {
        nextQueue = [...nextQueue, track];
        nextIdx = nextQueue.length - 1;
      }
      queueRef.current = nextQueue;
      idxRef.current = nextIdx;
      setQueue(nextQueue);
      setCurrentIndex(nextIdx);
      setPosition(0);
      setDuration(track.duration || 0);
      const el = audioRef.current;
      if (el) {
        el.src = src;
        el.volume = volume;
        void el
          .play()
          .then(() => {
            setPlaying(true);
            reportState(true, { playing: true, track, pos: 0, dur: track.duration || 0, queue: nextQueue, idx: nextIdx });
          })
          .catch(() => {
            setPlaying(false);
          });
      }
    },
    [getAPICtx, reportState, volume],
  );

  const removeAt = useCallback(
    (idx: number) => {
      const cur = queueRef.current;
      if (idx < 0 || idx >= cur.length) return;
      const removed = cur[idx];
      historyRef.current = historyRef.current.filter((id) => id !== removed.id);
      const nextQueue = cur.filter((_, i) => i !== idx);
      queueRef.current = nextQueue;
      setQueue(nextQueue);
      const el = audioRef.current;
      if (nextQueue.length === 0) {
        if (el) {
          el.pause();
          el.removeAttribute('src');
          el.load();
        }
        idxRef.current = -1;
        setCurrentIndex(-1);
        setPlaying(false);
        setPosition(0);
        setDuration(0);
        setShowPlaylist(false);
        reportState(true, { playing: false, track: null, pos: 0, dur: 0, queue: [], idx: -1 });
        return;
      }
      if (idx === idxRef.current) {
        const ni = Math.min(idx, nextQueue.length - 1);
        if (playing) {
          playTrack(nextQueue[ni], { recordHistory: false, forcedQueue: nextQueue, forcedIndex: ni });
        } else {
          idxRef.current = ni;
          setCurrentIndex(ni);
          reportState(true, { queue: nextQueue, idx: ni, track: nextQueue[ni] });
        }
      } else if (idx < idxRef.current) {
        const ni = idxRef.current - 1;
        idxRef.current = ni;
        setCurrentIndex(ni);
        reportState(true, { queue: nextQueue, idx: ni });
      } else {
        reportState(true, { queue: nextQueue });
      }
    },
    [playTrack, playing, reportState],
  );

  const clearQueue = useCallback(() => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    queueRef.current = [];
    idxRef.current = -1;
    historyRef.current = [];
    setQueue([]);
    setCurrentIndex(-1);
    setPlaying(false);
    setPosition(0);
    setDuration(0);
    setShowPlaylist(false);
    reportState(true, { playing: false, track: null, pos: 0, dur: 0, queue: [], idx: -1 });
  }, [reportState]);

  const goNext = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const ni = modeRef.current === 'shuffle' && q.length > 1 ? pickRandomIndex(q.length, idxRef.current) : (idxRef.current + 1) % q.length;
    playTrack(q[ni]);
  }, [pickRandomIndex, playTrack]);

  const goPrev = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const el = audioRef.current;
    if (el && el.currentTime > 4) {
      el.currentTime = 0;
      return;
    }
    if (modeRef.current === 'shuffle') {
      while (historyRef.current.length > 0) {
        const prevId = historyRef.current.pop();
        const hi = q.findIndex((t) => t.id === prevId);
        if (hi >= 0) {
          playTrack(q[hi], { recordHistory: false });
          return;
        }
      }
    }
    const pi = (idxRef.current - 1 + q.length) % q.length;
    playTrack(q[pi], { recordHistory: false });
  }, [playTrack]);

  const applyCommands = useCallback(
    (cmds: MediaCommand[]) => {
      const sorted = [...cmds].sort((a, b) => a.seq - b.seq);
      for (const cmd of sorted) {
        if (cmd.seq <= lastSeqRef.current) continue;
        lastSeqRef.current = cmd.seq;
        const pm = parsePlayMode(cmd.play_mode);
        if (pm) updatePlayMode(pm);
        const el = audioRef.current;
        switch (cmd.action) {
          case 'play':
            if (cmd.track) playTrack(cmd.track);
            break;
          case 'enqueue':
            if (cmd.track) {
              const t = cmd.track;
              if (queueRef.current.length === 0) {
                playTrack(t, { recordHistory: false, forcedQueue: [t], forcedIndex: 0 });
              } else if (!queueRef.current.some((x) => x.id === t.id)) {
                const nextQueue = [...queueRef.current, t];
                queueRef.current = nextQueue;
                setQueue(nextQueue);
                reportState(true, { queue: nextQueue });
              }
            }
            break;
          case 'set_playlist':
            if (cmd.tracks?.length) {
              const list = cmd.tracks;
              historyRef.current = [];
              const activeM = pm || modeRef.current;
              let startIdx = 0;
              if (typeof cmd.index === 'number' && cmd.index >= 0 && cmd.index < list.length) {
                startIdx = cmd.index;
              } else if (activeM === 'shuffle' && list.length > 1) {
                startIdx = Math.floor(Math.random() * list.length);
              }
              playTrack(list[startIdx], { recordHistory: false, forcedQueue: list, forcedIndex: startIdx });
            }
            break;
          case 'enqueue_batch':
            if (cmd.tracks?.length) {
              const cur = queueRef.current;
              const wasEmpty = idxRef.current < 0;
              const merged = [...cur];
              for (const t of cmd.tracks) {
                if (!merged.some((x) => x.id === t.id)) merged.push(t);
              }
              if (wasEmpty && merged.length > 0) {
                playTrack(merged[0], { recordHistory: false, forcedQueue: merged, forcedIndex: 0 });
              } else {
                queueRef.current = merged;
                setQueue(merged);
                reportState(true, { queue: merged });
              }
            }
            break;
          case 'set_mode':
            reportState(true, { mode: pm || modeRef.current });
            break;
          case 'play_index': {
            const q = queueRef.current;
            if (typeof cmd.index === 'number' && cmd.index >= 0 && cmd.index < q.length) {
              playTrack(q[cmd.index]);
            }
            break;
          }
          case 'remove_track': {
            const q = queueRef.current;
            if (typeof cmd.index === 'number' && cmd.index >= 0 && cmd.index < q.length) {
              removeAt(cmd.index);
            } else if (cmd.query) {
              const ql = cmd.query.toLowerCase();
              const hits = q
                .map((t, i) => (t.title.toLowerCase().includes(ql) || t.artist.toLowerCase().includes(ql) ? i : -1))
                .filter((i) => i >= 0)
                .reverse();
              for (const i of hits) removeAt(i);
            }
            break;
          }
          case 'clear_queue':
            clearQueue();
            break;
          case 'pause':
            el?.pause();
            setPlaying(false);
            reportState(true, { playing: false });
            break;
          case 'resume':
            if (el?.src) {
              void el.play().then(() => setPlaying(true)).catch(() => {});
              reportState(true, { playing: true });
            }
            break;
          case 'stop':
            if (el) {
              el.pause();
              el.removeAttribute('src');
              el.load();
            }
            setPlaying(false);
            idxRef.current = -1;
            setCurrentIndex(-1);
            setPosition(0);
            setDuration(0);
            setShowPlaylist(false);
            reportState(true, { playing: false, track: null, pos: 0, dur: 0 });
            break;
          case 'next':
            goNext();
            break;
          case 'prev':
            goPrev();
            break;
          case 'volume': {
            const v = Math.max(0, Math.min(1, Number(cmd.volume ?? 0.85)));
            setVolume(v);
            if (el) el.volume = v;
            reportState(true, { vol: v });
            break;
          }
          case 'seek': {
            const pos = Math.max(0, Number(cmd.position ?? 0));
            if (el) el.currentTime = pos;
            setPosition(pos);
            break;
          }
          default:
            break;
        }
      }
    },
    [clearQueue, goNext, goPrev, playTrack, removeAt, reportState, updatePlayMode],
  );

  // Consume inline SSE commands pushed from VoiceCallOverlay
  useEffect(() => {
    if (incomingCommands && incomingCommands.length > 0) {
      applyCommands(incomingCommands);
      onCommandsConsumed?.();
    }
  }, [applyCommands, incomingCommands, onCommandsConsumed]);

  // Background poll (aligned to latest seq on mount)
  useEffect(() => {
    if (!token) return;
    let alive = true;
    const poll = async () => {
      try {
        if (lastSeqRef.current < 0) {
          const init = await xuyuAPI.pollMediaCommands(getAPICtx(), 0);
          if (alive) lastSeqRef.current = init.seq || 0;
          return;
        }
        const res = await xuyuAPI.pollMediaCommands(getAPICtx(), lastSeqRef.current);
        if (!alive) return;
        if (res.commands?.length) {
          applyCommands(res.commands);
        } else if (res.seq > lastSeqRef.current) {
          lastSeqRef.current = res.seq;
        }
      } catch {
        // ignore transient poll errors
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [applyCommands, getAPICtx, token]);

  const handleToggle = () => {
    const el = audioRef.current;
    if (!el || !currentTrack) return;
    if (playing) {
      el.pause();
      setPlaying(false);
      reportState(true, { playing: false });
    } else {
      void el.play().then(() => {
        setPlaying(true);
        reportState(true, { playing: true });
      }).catch(() => {});
    }
  };

  const handleClose = () => {
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    setPlaying(false);
    setCurrentIndex(-1);
    setPosition(0);
    setDuration(0);
    reportState(true, { playing: false, track: null, pos: 0, dur: 0 });
  };

  const progress = duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;

  return (
    <>
      <audio
        ref={audioRef}
        preload="auto"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setPosition(el.currentTime || 0);
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
          reportState(false);
        }}
        onEnded={() => {
          const q = queueRef.current;
          const m = modeRef.current;
          const el = audioRef.current;
          if (m === 'single_loop') {
            if (el) {
              el.currentTime = 0;
              void el.play().catch(() => {});
            }
            setPosition(0);
            return;
          }
          if (m === 'shuffle' && q.length > 0) {
            const ni = q.length > 1 ? pickRandomIndex(q.length, idxRef.current) : 0;
            playTrack(q[ni]);
            return;
          }
          if (m === 'list_loop' && q.length > 0) {
            playTrack(q[(idxRef.current + 1) % q.length]);
            return;
          }
          if (q.length > 1 && idxRef.current + 1 < q.length) {
            playTrack(q[idxRef.current + 1]);
          } else {
            setPlaying(false);
            reportState(true, { playing: false, pos: 0 });
          }
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
      />

      {currentTrack && (
        <div
          className="mx-auto mt-2 flex w-[calc(100%-24px)] max-w-[820px] flex-col overflow-hidden rounded-xl border backdrop-blur-md"
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--hairline)',
            boxShadow: 'var(--shadow)',
          }}
        >
          <div className="flex items-center gap-2.5 px-3 py-1.5">
            <div
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full"
              style={{ backgroundColor: 'var(--accent)', color: 'var(--on-accent, #fff)' }}
            >
              <Music className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                {currentTrack.title}
              </div>
              <div className="truncate text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
                {currentTrack.artist || '絮语内置播放器'} · {fmtTime(position)} / {fmtTime(duration)}
              </div>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  const nextIdx = (PLAY_MODE_ORDER.indexOf(playMode) + 1) % PLAY_MODE_ORDER.length;
                  const nextMode = PLAY_MODE_ORDER[nextIdx];
                  updatePlayMode(nextMode);
                  reportState(true, { mode: nextMode });
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--secondary-ink)' }}
                title={`播放模式：${PLAY_MODE_LABEL[playMode]}`}
              >
                {playMode === 'single_loop' ? (
                  <Repeat1 className="h-3.5 w-3.5" />
                ) : playMode === 'sequence' ? (
                  <ArrowRightToLine className="h-3.5 w-3.5" />
                ) : playMode === 'shuffle' ? (
                  <Shuffle className="h-3.5 w-3.5" />
                ) : (
                  <Repeat className="h-3.5 w-3.5" />
                )}
              </button>
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={goPrev}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                  style={{ color: 'var(--ink)' }}
                  title="上一首"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={handleToggle}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--ink)' }}
                title={playing ? '暂停' : '播放'}
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </button>
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={goNext}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                  style={{ color: 'var(--ink)' }}
                  title="下一首"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowPlaylist((v) => !v)}
                className="flex h-7 items-center gap-1 rounded-full px-2 text-[11px] hover:bg-[var(--surface-subtle)]"
                style={{ color: showPlaylist ? 'var(--ink)' : 'var(--secondary-ink)' }}
                title="播放列表"
              >
                <ListMusic className="h-3.5 w-3.5" />
                <span>{queue.length}</span>
              </button>
              <div className="hidden items-center gap-1 pl-1 sm:flex">
                <Volume2 className="h-3 w-3 opacity-60" style={{ color: 'var(--secondary-ink)' }} />
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={volume}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setVolume(v);
                    if (audioRef.current) audioRef.current.volume = v;
                  }}
                  className="h-1 w-14 cursor-pointer accent-[var(--ink)]"
                />
              </div>
              <button
                type="button"
                onClick={handleClose}
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                style={{ color: 'var(--tertiary-ink)' }}
                title="关闭播放器"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          {showPlaylist && queue.length > 0 && (
            <div
              className="max-h-[200px] overflow-y-auto border-t px-3 py-1.5"
              style={{ borderColor: 'var(--hairline)' }}
            >
              <div className="mb-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                <span>
                  播放列表（{queue.length}）· {PLAY_MODE_LABEL[playMode]}
                </span>
                <button
                  type="button"
                  onClick={clearQueue}
                  className="hover:underline"
                  style={{ color: 'var(--secondary-ink)' }}
                >
                  清空
                </button>
              </div>
              <div className="flex flex-col gap-0.5">
                {queue.map((t, idx) => {
                  const active = idx === currentIndex;
                  return (
                    <div
                      key={t.id}
                      className="flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] hover:bg-[var(--surface-subtle)]"
                    >
                      <button
                        type="button"
                        onClick={() => playTrack(t)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <span
                          className="w-4 shrink-0 text-center text-[10.5px] tabular-nums"
                          style={{ color: active ? 'var(--accent)' : 'var(--tertiary-ink)' }}
                        >
                          {idx + 1}
                        </span>
                        <span
                          className="truncate"
                          style={{
                            color: active ? 'var(--accent)' : 'var(--ink)',
                            fontWeight: active ? 600 : 400,
                          }}
                        >
                          {t.title}
                        </span>
                        {t.artist && (
                          <span className="truncate text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                            {t.artist}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAt(idx)}
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-[var(--surface)]"
                        style={{ color: 'var(--tertiary-ink)' }}
                        title="移除"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="h-[2px] w-full" style={{ backgroundColor: 'var(--surface-subtle)' }}>
            <div
              className="h-full transition-all duration-300"
              style={{ width: `${progress}%`, backgroundColor: 'var(--accent)' }}
            />
          </div>
        </div>
      )}
    </>
  );
};
