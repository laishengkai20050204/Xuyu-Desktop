import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, SkipBack, SkipForward, Volume2, X } from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useSettingsStore } from '../store/useSettingsStore';
import type { MediaCommand, MediaTrack } from '../types/xuyu';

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
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.85);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastSeqRef = useRef(-1);
  const queueRef = useRef<MediaTrack[]>([]);
  const idxRef = useRef(-1);
  const lastReportRef = useRef(0);

  useEffect(() => {
    queueRef.current = queue;
  }, [queue]);
  useEffect(() => {
    idxRef.current = currentIndex;
  }, [currentIndex]);

  const currentTrack = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;

  const reportState = useCallback(
    (force = false, overrides?: Partial<{ playing: boolean; track: MediaTrack | null; pos: number; dur: number; vol: number }>) => {
      if (!token) return;
      const now = Date.now();
      if (!force && now - lastReportRef.current < 4000) return;
      lastReportRef.current = now;
      const el = audioRef.current;
      const tr = overrides?.track !== undefined ? overrides.track : (idxRef.current >= 0 ? queueRef.current[idxRef.current] : null);
      void xuyuAPI.reportMediaState(getAPICtx(), {
        playing: overrides?.playing ?? (el ? !el.paused : false),
        title: tr?.title || '',
        artist: tr?.artist || '',
        track_id: tr?.id || '',
        position: overrides?.pos ?? (el?.currentTime || 0),
        duration: overrides?.dur ?? (Number.isFinite(el?.duration) ? (el?.duration || 0) : (tr?.duration || 0)),
        volume: overrides?.vol ?? (el?.volume ?? volume),
        device: 'desktop',
      });
    },
    [getAPICtx, token, volume],
  );

  const playTrack = useCallback(
    (track: MediaTrack) => {
      const ctx = getAPICtx();
      const src = resolveStreamURL(ctx.baseURL, track.stream_path);
      setQueue((prev) => {
        const existing = prev.findIndex((t) => t.id === track.id);
        if (existing >= 0) {
          setCurrentIndex(existing);
          idxRef.current = existing;
          return prev;
        }
        const next = [...prev, track];
        setCurrentIndex(next.length - 1);
        idxRef.current = next.length - 1;
        return next;
      });
      setPosition(0);
      setDuration(track.duration || 0);
      const el = audioRef.current;
      if (el) {
        el.src = src;
        el.volume = volume;
        void el.play().then(() => {
          setPlaying(true);
          reportState(true, { playing: true, track, pos: 0, dur: track.duration || 0 });
        }).catch(() => {
          setPlaying(false);
        });
      }
    },
    [getAPICtx, reportState, volume],
  );

  const applyCommands = useCallback(
    (cmds: MediaCommand[]) => {
      const sorted = [...cmds].sort((a, b) => a.seq - b.seq);
      for (const cmd of sorted) {
        if (cmd.seq <= lastSeqRef.current) continue;
        lastSeqRef.current = cmd.seq;
        const el = audioRef.current;
        switch (cmd.action) {
          case 'play':
            if (cmd.track) playTrack(cmd.track);
            break;
          case 'enqueue':
            if (cmd.track) {
              const t = cmd.track;
              setQueue((prev) => {
                if (prev.length === 0) {
                  setTimeout(() => playTrack(t), 0);
                  return prev;
                }
                return prev.some((x) => x.id === t.id) ? prev : [...prev, t];
              });
            }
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
            setCurrentIndex(-1);
            setPosition(0);
            setDuration(0);
            reportState(true, { playing: false, track: null, pos: 0, dur: 0 });
            break;
          case 'next': {
            const q = queueRef.current;
            if (q.length > 0) {
              const ni = (idxRef.current + 1) % q.length;
              playTrack(q[ni]);
            }
            break;
          }
          case 'prev': {
            const q = queueRef.current;
            if (q.length > 0) {
              if (el && el.currentTime > 4) {
                el.currentTime = 0;
              } else {
                const pi = (idxRef.current - 1 + q.length) % q.length;
                playTrack(q[pi]);
              }
            }
            break;
          }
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
    [playTrack, reportState],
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
              {queue.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const pi = (currentIndex - 1 + queue.length) % queue.length;
                    playTrack(queue[pi]);
                  }}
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
                  onClick={() => {
                    const ni = (currentIndex + 1) % queue.length;
                    playTrack(queue[ni]);
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--surface-subtle)]"
                  style={{ color: 'var(--ink)' }}
                  title="下一首"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>
              )}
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
