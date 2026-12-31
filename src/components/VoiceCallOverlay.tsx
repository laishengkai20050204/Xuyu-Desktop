import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Hand,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  Volume2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { xuyuAPI } from '../api/xuyu';
import { useChatStore } from '../store/useChatStore';
import { useSettingsStore } from '../store/useSettingsStore';
import type { MediaCommand, VoiceOption } from '../types/xuyu';
import { PCMStreamPlayer, VoiceVADController } from '../utils/voiceEngine';

type CallPhase = 'connecting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'error';

const FALLBACK_VOICES: VoiceOption[] = [
  { id: 'longxiaoxia_v3', name: '晓夏', description: '温润亲切 · 女声' },
  { id: 'longanwen_v3', name: '安温', description: '自然对话 · 女声' },
  { id: 'longxiaochun_v3', name: '晓淳', description: '知性柔和 · 女声' },
  { id: 'longyue_v3', name: '龙悦', description: '轻快自然 · 女声' },
  { id: 'longwan_v3', name: '龙婉', description: '温柔舒缓 · 女声' },
  { id: 'longanhuan', name: '安欢', description: '欢快口语 · 女声' },
  { id: 'longshu_v3', name: '龙书', description: '沉稳清晰 · 男声' },
  { id: 'longcheng_v3', name: '龙诚', description: '醇厚磁性 · 男声' },
  { id: 'longanyang', name: '安阳', description: '阳光自然 · 男声' },
];

interface VoiceCallOverlayProps {
  onClose: () => void;
  onMediaCommands?: (commands: MediaCommand[]) => void;
}

export const VoiceCallOverlay: React.FC<VoiceCallOverlayProps> = ({ onClose, onMediaCommands }) => {
  const models = useSettingsStore((s) => s.models);
  const model = useSettingsStore((s) => s.model);
  const voiceId = useSettingsStore((s) => s.voiceId);
  const setVoiceId = useSettingsStore((s) => s.setVoiceId);
  const getAPICtx = useSettingsStore((s) => s.getAPICtx);

  const sendVoiceMessage = useChatStore((s) => s.sendVoiceMessage);
  const stopActiveRun = useChatStore((s) => s.stopActiveRun);
  const activeConvId = useChatStore((s) => s.activeConvId);
  const messagesByConv = useChatStore((s) => s.messagesByConv);

  const [minimized, setMinimized] = useState(false);
  const [lastTurnRunId, setLastTurnRunId] = useState<string | null>(null);
  const [phase, setPhase] = useState<CallPhase>('connecting');
  const [statusNote, setStatusNote] = useState('');
  const [errorText, setErrorText] = useState('');
  const [muted, setMuted] = useState(false);
  const [autoVAD, setAutoVAD] = useState(true);
  const [userSpeaking, setUserSpeaking] = useState(false);
  const [userSubtitle, setUserSubtitle] = useState('');
  const [assistantSubtitle, setAssistantSubtitle] = useState('');
  const [voices, setVoices] = useState<VoiceOption[]>(FALLBACK_VOICES);
  const [voiceMenuOpen, setVoiceMenuOpen] = useState(false);
  const [level, setLevel] = useState(0);

  const vadRef = useRef<VoiceVADController | null>(null);
  const playerRef = useRef<PCMStreamPlayer | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const voiceIdRef = useRef(voiceId);
  const phaseRef = useRef<CallPhase>('connecting');
  const voiceMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    voiceIdRef.current = voiceId;
  }, [voiceId]);

  const setCallPhase = useCallback((next: CallPhase) => {
    phaseRef.current = next;
    if (mountedRef.current) setPhase(next);
  }, []);

  const currentModelLabel = useMemo(
    () => models.find((m) => m.id === model)?.label || model || '絮语智能体',
    [models, model],
  );

  const currentVoice = useMemo(
    () => voices.find((v) => v.id === voiceId) || voices[0],
    [voices, voiceId],
  );

  const resumeListening = useCallback(() => {
    if (!mountedRef.current) return;
    activeRunIdRef.current = null;
    setStatusNote('');
    vadRef.current?.resumeListeningWithCooldown();
    setCallPhase('listening');
  }, [setCallPhase]);

  const cancelCurrentTurn = useCallback(
    (stopBackendRun: boolean) => {
      abortRef.current?.abort();
      abortRef.current = null;
      playerRef.current?.stop();
      const rid = activeRunIdRef.current;
      activeRunIdRef.current = null;
      if (stopBackendRun && rid) {
        void stopActiveRun(rid);
      }
    },
    [stopActiveRun],
  );

  const handleUtterance = useCallback(
    async (wavBytes: Uint8Array) => {
      if (!mountedRef.current) return;
      cancelCurrentTurn(false);
      vadRef.current?.setCapturing(false);
      vadRef.current?.setBargeInMode(false);
      setErrorText('');
      setAssistantSubtitle('');
      setStatusNote('');
      setCallPhase('transcribing');

      const ctx = getAPICtx();
      let transcript = '';
      try {
        transcript = await xuyuAPI.transcribeAudio(ctx, wavBytes, 'audio/wav');
      } catch (e) {
        if (!mountedRef.current) return;
        setErrorText((e as Error).message || '语音识别失败，请再说一次。');
        resumeListening();
        return;
      }

      if (!mountedRef.current) return;
      if (!transcript.trim()) {
        resumeListening();
        return;
      }

      setUserSubtitle(transcript);
      setCallPhase('thinking');
      setStatusNote('正在思考…');

      const sent = await sendVoiceMessage(transcript);
      if (!mountedRef.current) return;
      if (!sent?.runId) {
        setErrorText('消息发送失败，请检查网络或模型配置。');
        resumeListening();
        return;
      }

      const ac = new AbortController();
      abortRef.current = ac;
      activeRunIdRef.current = sent.runId;
      setLastTurnRunId(sent.runId);
      let sawAudio = false;
      let streamDone = false;

      playerRef.current?.beginStream();
      vadRef.current?.setBargeInMode(true);

      try {
        await xuyuAPI.streamRunVoice(ctx, sent.runId, {
          voice: voiceIdRef.current,
          rate: 1.0,
          signal: ac.signal,
          onProgress: (label) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            if (label && phaseRef.current === 'thinking') {
              setStatusNote(label);
            }
          },
          onText: (_delta, full) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            setAssistantSubtitle(full);
          },
          onAudioPCM: (pcm, sr) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            if (!sawAudio) {
              sawAudio = true;
              setStatusNote('');
              setCallPhase('speaking');
            }
            playerRef.current?.enqueue(pcm, sr);
          },
          onMedia: (cmds) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            onMediaCommands?.(cmds);
          },
          onDone: (payload) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            streamDone = true;
            activeRunIdRef.current = null;
            if (payload.content) setAssistantSubtitle(payload.content);
            if (payload.error) setErrorText(payload.error);
            if (sawAudio) {
              playerRef.current?.markStreamFinished();
            } else {
              resumeListening();
            }
          },
          onError: (msg) => {
            if (!mountedRef.current || ac.signal.aborted) return;
            setErrorText(msg);
          },
        });
        if (!streamDone && !ac.signal.aborted && mountedRef.current) {
          activeRunIdRef.current = null;
          if (sawAudio) {
            playerRef.current?.markStreamFinished();
          } else {
            resumeListening();
          }
        }
      } catch (e) {
        if (ac.signal.aborted || !mountedRef.current) return;
        setErrorText((e as Error).message || '实时语音流中断');
        playerRef.current?.stop();
        resumeListening();
      }
    },
    [cancelCurrentTurn, getAPICtx, resumeListening, sendVoiceMessage, setCallPhase],
  );

  // Store latest callback in ref so VAD never binds stale closure
  const utteranceHandlerRef = useRef(handleUtterance);
  useEffect(() => {
    utteranceHandlerRef.current = handleUtterance;
  }, [handleUtterance]);

  const bargeInHandlerRef = useRef(() => {
    cancelCurrentTurn(true);
    setStatusNote('');
    setCallPhase('listening');
  });
  useEffect(() => {
    bargeInHandlerRef.current = () => {
      cancelCurrentTurn(true);
      setStatusNote('');
      setCallPhase('listening');
    };
  }, [cancelCurrentTurn, setCallPhase]);

  useEffect(() => {
    mountedRef.current = true;

    const ctx = getAPICtx();
    void xuyuAPI
      .listVoices(ctx)
      .then((res) => {
        if (!mountedRef.current) return;
        if (res.voices?.length) setVoices(res.voices);
        if (!res.enabled) {
          setErrorText('后端暂未启用阿里云百炼语音合成，将仅显示字幕。');
        }
      })
      .catch(() => {});

    const player = new PCMStreamPlayer({
      onLevel: (lv) => {
        if (mountedRef.current && phaseRef.current === 'speaking') {
          setLevel(lv);
        }
      },
      onIdle: () => {
        if (mountedRef.current && (phaseRef.current === 'speaking' || phaseRef.current === 'thinking')) {
          resumeListening();
        }
      },
    });
    playerRef.current = player;

    const vad = new VoiceVADController({
      onUtterance: (wav) => void utteranceHandlerRef.current(wav),
      onBargeIn: () => bargeInHandlerRef.current(),
      onSpeechState: (spk) => {
        if (mountedRef.current) setUserSpeaking(spk);
      },
      onLevel: (lv) => {
        if (mountedRef.current && phaseRef.current === 'listening') {
          setLevel(lv);
        }
      },
      onError: (msg) => {
        if (mountedRef.current) setErrorText(msg);
      },
    });
    vadRef.current = vad;

    void vad
      .start()
      .then(() => {
        if (mountedRef.current) setCallPhase('listening');
      })
      .catch((e) => {
        if (!mountedRef.current) return;
        setErrorText((e as Error).message || '无法打开麦克风，请检查系统权限。');
        setCallPhase('error');
      });

    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      const rid = activeRunIdRef.current;
      activeRunIdRef.current = null;
      if (rid) void stopActiveRun(rid);
      vad.destroy();
      vadRef.current = null;
      player.destroy();
      playerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (voiceMenuRef.current && !voiceMenuRef.current.contains(e.target as Node)) {
        setVoiceMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onClick);
    return () => window.removeEventListener('mousedown', onClick);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        cancelCurrentTurn(true);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancelCurrentTurn, onClose]);

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    vadRef.current?.setMuted(next);
    if (next) setLevel(0);
  };

  const handleToggleAutoVAD = () => {
    const next = !autoVAD;
    setAutoVAD(next);
    vadRef.current?.setAutoVAD(next);
  };

  const handleCenterAction = () => {
    if (phase === 'speaking' || phase === 'thinking') {
      cancelCurrentTurn(true);
      resumeListening();
    } else if (phase === 'listening') {
      vadRef.current?.forceCommit();
    }
  };

  const handleHangUp = () => {
    cancelCurrentTurn(true);
    onClose();
  };

  const phaseLabel = useMemo(() => {
    if (muted && phase === 'listening') return '已静音';
    switch (phase) {
      case 'connecting':
        return '正在连接麦克风…';
      case 'listening':
        return userSpeaking ? '正在聆听你说的话…' : autoVAD ? '聆听中 · 说完自动发送' : '聆听中 · 点中间发送';
      case 'transcribing':
        return '正在识别语音…';
      case 'thinking':
        return statusNote || '正在思考…';
      case 'speaking':
        return '絮语正在说话 · 开口或轻点打断';
      case 'error':
        return '麦克风不可用';
    }
  }, [autoVAD, muted, phase, statusNote, userSpeaking]);

  const orbScale = 1 + Math.min(0.28, level * 0.28) + (phase === 'thinking' ? 0.04 : 0);

  const currentTurnMsg = useMemo(() => {
    if (!lastTurnRunId || !activeConvId) return null;
    const list = messagesByConv[activeConvId] || [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].run_id === lastTurnRunId) return list[i];
    }
    return null;
  }, [activeConvId, lastTurnRunId, messagesByConv]);

  const toolSteps = useMemo(() => {
    if (!currentTurnMsg) return [];
    const fromTrace = (currentTurnMsg.trace || []).filter((t) => t.kind === 'step');
    if (fromTrace.length > 0) return fromTrace;
    return currentTurnMsg.steps || [];
  }, [currentTurnMsg]);

  const turnCards = currentTurnMsg?.cards || [];
  const turnArtifacts = currentTurnMsg?.artifacts || [];

  if (minimized) {
    return (
      <div
        className="fixed bottom-[126px] right-6 z-40 flex items-center gap-2.5 rounded-2xl border px-3 py-2 backdrop-blur-xl animate-fade-up"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--hairline)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <button
          type="button"
          onClick={() => setMinimized(false)}
          className="flex items-center gap-2.5 text-left"
          title="展开语音通话"
        >
          <div
            className="flex h-8 w-8 items-center justify-center rounded-full"
            style={{ backgroundColor: muted ? 'var(--surface-subtle)' : 'var(--ink)', color: 'var(--bg)' }}
          >
            <div className="flex items-end gap-[2px] h-3.5">
              {[0.6, 1.0, 0.7].map((w, idx) => (
                <span
                  key={idx}
                  className="w-[2.5px] rounded-full transition-all duration-75"
                  style={{
                    height: `${Math.max(4, Math.round(5 + level * 11 * w))}px`,
                    backgroundColor: muted ? 'var(--tertiary-ink)' : 'var(--bg)',
                  }}
                />
              ))}
            </div>
          </div>
          <div className="max-w-[180px]">
            <div className="truncate text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
              {phaseLabel}
            </div>
            <div className="text-[10.5px]" style={{ color: 'var(--tertiary-ink)' }}>
              点击展开通话
            </div>
          </div>
          <ChevronUp className="h-3.5 w-3.5 opacity-60" style={{ color: 'var(--secondary-ink)' }} />
        </button>

        <button
          type="button"
          onClick={handleToggleMute}
          className="flex h-8 w-8 items-center justify-center rounded-full border hover:bg-[var(--surface-subtle)]"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
          title={muted ? '取消静音' : '静音'}
        >
          {muted ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
        </button>

        <button
          type="button"
          onClick={handleCenterAction}
          disabled={phase === 'connecting' || phase === 'transcribing' || phase === 'error'}
          className="flex h-8 w-8 items-center justify-center rounded-full border hover:bg-[var(--surface-subtle)] disabled:opacity-40"
          style={{ borderColor: 'var(--hairline)', color: 'var(--ink)' }}
          title={phase === 'speaking' || phase === 'thinking' ? '打断' : '说完发送'}
        >
          {phase === 'speaking' || phase === 'thinking' ? (
            <Hand className="h-3.5 w-3.5" />
          ) : (
            <Send className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={handleHangUp}
          className="flex h-8 w-8 items-center justify-center rounded-full"
          style={{ backgroundColor: 'var(--destructive)', color: '#fff' }}
          title="挂断"
        >
          <PhoneOff className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col backdrop-blur-xl animate-fade-up"
      style={{ backgroundColor: 'color-mix(in srgb, var(--bg) 96%, transparent)' }}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between px-6 py-4">
        <div className="flex items-center gap-3">
          <div
            className="flex items-center gap-2 rounded-full border px-3 py-1.5 text-[12.5px] font-medium"
            style={{
              borderColor: 'var(--hairline)',
              backgroundColor: 'var(--surface)',
              color: 'var(--ink)',
            }}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor:
                  phase === 'error'
                    ? 'var(--destructive)'
                    : phase === 'speaking' || userSpeaking
                      ? 'var(--ink)'
                      : 'var(--tertiary-ink)',
              }}
            />
            <span>{currentModelLabel}</span>
          </div>

          {/* Voice Picker */}
          <div className="relative" ref={voiceMenuRef}>
            <button
              type="button"
              onClick={() => setVoiceMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] transition-colors hover:bg-[var(--surface-subtle)]"
              style={{
                borderColor: 'var(--hairline)',
                backgroundColor: 'var(--surface)',
                color: 'var(--secondary-ink)',
              }}
            >
              <Volume2 className="h-3.5 w-3.5" />
              <span style={{ color: 'var(--ink)' }}>{currentVoice?.name || '音色'}</span>
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>

            {voiceMenuOpen && (
              <div
                className="animate-modal-in absolute top-10 left-0 z-50 w-[230px] rounded-xl border p-1.5"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--hairline)',
                  boxShadow: 'var(--shadow-lg)',
                }}
              >
                {voices.map((v) => {
                  const selected = v.id === voiceId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        setVoiceId(v.id);
                        setVoiceMenuOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                      style={{ backgroundColor: selected ? 'var(--sidebar-active)' : undefined }}
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium" style={{ color: 'var(--ink)' }}>
                          {v.name}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--tertiary-ink)' }}>
                          {v.description}
                        </div>
                      </div>
                      {selected && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--accent)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleToggleAutoVAD}
            className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
            style={{
              borderColor: 'var(--hairline)',
              backgroundColor: autoVAD ? 'var(--surface-subtle)' : 'var(--surface)',
              color: autoVAD ? 'var(--ink)' : 'var(--tertiary-ink)',
            }}
            title="开启后说完停顿自动发送"
          >
            <Radio className="h-3.5 w-3.5" />
            <span>{autoVAD ? '免提自动' : '手动发送'}</span>
          </button>

          <button
            type="button"
            onClick={() => setMinimized(true)}
            className="flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] transition-colors hover:bg-[var(--surface-subtle)]"
            style={{ borderColor: 'var(--hairline)', backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
            title="最小化到对话界面（保持通话）"
          >
            <ChevronDown className="h-3.5 w-3.5" />
            <span>对话</span>
          </button>
        </div>
      </div>

      {/* Center Acoustic Stage */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-6">
        <div className="relative flex h-[220px] w-[220px] items-center justify-center">
          <div
            className="absolute inset-4 rounded-full border transition-transform duration-150"
            style={{
              borderColor: 'var(--hairline)',
              transform: `scale(${1 + level * 0.42})`,
              opacity: phase === 'listening' || phase === 'speaking' ? 0.55 : 0.25,
            }}
          />
          <div
            className="absolute inset-9 rounded-full border transition-transform duration-150"
            style={{
              borderColor: 'var(--border-focus)',
              transform: `scale(${1 + level * 0.26})`,
              opacity: userSpeaking || phase === 'speaking' ? 0.35 : 0.12,
            }}
          />
          <div
            className="flex h-[112px] w-[112px] items-center justify-center rounded-full transition-transform duration-100"
            style={{
              backgroundColor: muted ? 'var(--surface-subtle)' : 'var(--ink)',
              color: muted ? 'var(--tertiary-ink)' : 'var(--bg)',
              transform: `scale(${orbScale})`,
              boxShadow: 'var(--shadow-lg)',
            }}
          >
            <div className="flex items-end gap-1.5 h-8">
              {[0.45, 0.85, 1.0, 0.72, 0.5].map((w, idx) => {
                const barH = Math.max(
                  6,
                  Math.round(
                    (phase === 'thinking' ? 14 + (idx % 2) * 6 : 8 + level * 26) * w,
                  ),
                );
                return (
                  <span
                    key={idx}
                    className="w-1.5 rounded-full transition-all duration-75"
                    style={{
                      height: `${barH}px`,
                      backgroundColor: muted ? 'var(--tertiary-ink)' : 'var(--bg)',
                      opacity: phase === 'transcribing' ? 0.5 : 0.92,
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        <div className="mt-4 text-[13.5px] font-medium" style={{ color: 'var(--secondary-ink)' }}>
          {phaseLabel}
        </div>

        {errorText && (
          <div
            className="mt-3 max-w-[520px] rounded-xl px-3.5 py-2 text-center text-[12px]"
            style={{
              backgroundColor: 'var(--destructive-soft)',
              color: 'var(--destructive)',
            }}
          >
            {errorText}
          </div>
        )}

        {/* Live Tool Steps & Cards */}
        {(toolSteps.length > 0 || turnCards.length > 0 || turnArtifacts.length > 0) && (
          <div className="mt-5 flex w-full max-w-[560px] flex-col gap-2">
            {toolSteps.length > 0 && (
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="flex w-full flex-col gap-1.5 rounded-xl border px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--hairline)' }}
              >
                <div className="flex items-center justify-between text-[12px] font-medium" style={{ color: 'var(--ink)' }}>
                  <span className="flex items-center gap-1.5">
                    <Wrench className="h-3.5 w-3.5 opacity-75" />
                    工具调用 · {toolSteps.length} 步
                  </span>
                  <span style={{ color: 'var(--secondary-ink)' }}>去对话查看 ›</span>
                </div>
                {toolSteps.slice(-3).map((step, idx) => (
                  <div key={step.id || idx} className="flex items-center gap-2 text-[11.5px]">
                    {step.running ? (
                      <Loader2 className="h-3 w-3 shrink-0 animate-spin opacity-70" />
                    ) : step.failed ? (
                      <XCircle className="h-3 w-3 shrink-0 text-red-500" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-500" />
                    )}
                    <span className="shrink-0 font-medium" style={{ color: 'var(--ink)' }}>
                      {step.name}
                    </span>
                    {step.detail && (
                      <span className="truncate" style={{ color: 'var(--tertiary-ink)' }}>
                        {step.detail}
                      </span>
                    )}
                  </div>
                ))}
              </button>
            )}

            {(turnCards.length > 0 || turnArtifacts.length > 0) && (
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-[12px] font-medium transition-colors hover:bg-[var(--surface-subtle)]"
                style={{ backgroundColor: 'var(--surface)', borderColor: 'var(--border-focus)', color: 'var(--ink)' }}
              >
                <span className="truncate">
                  {turnCards.length > 0
                    ? `交互卡片：${turnCards[0].title}${turnCards.length > 1 ? ` 等 ${turnCards.length} 张` : ''}`
                    : `已生成 ${turnArtifacts.length} 个工件`}
                </span>
                <span className="ml-2 shrink-0" style={{ color: 'var(--secondary-ink)' }}>
                  去对话操作 ›
                </span>
              </button>
            )}
          </div>
        )}

        {/* Live Subtitles */}
        <div className="mt-8 flex w-full max-w-[620px] flex-col gap-3">
          {userSubtitle && (
            <div className="flex justify-end">
              <div
                className="max-w-[85%] rounded-2xl px-4 py-2.5 text-[13.5px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink)',
                }}
              >
                {userSubtitle}
              </div>
            </div>
          )}
          {assistantSubtitle && (
            <div className="flex justify-start">
              <div
                className="max-h-[160px] max-w-[92%] overflow-y-auto rounded-2xl border px-4 py-2.5 text-[14px] leading-relaxed"
                style={{
                  backgroundColor: 'var(--surface)',
                  borderColor: 'var(--hairline)',
                  color: 'var(--ink)',
                }}
              >
                {assistantSubtitle}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center justify-center gap-6 px-6 pb-10 pt-4">
        <button
          type="button"
          onClick={handleToggleMute}
          className="flex h-13 w-13 items-center justify-center rounded-full border transition-all active:scale-95"
          style={{
            borderColor: muted ? 'var(--ink)' : 'var(--hairline)',
            backgroundColor: muted ? 'var(--ink)' : 'var(--surface)',
            color: muted ? 'var(--bg)' : 'var(--ink)',
          }}
          title={muted ? '取消静音' : '静音'}
        >
          {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>

        <button
          type="button"
          onClick={handleCenterAction}
          disabled={phase === 'connecting' || phase === 'transcribing' || phase === 'error'}
          className="flex h-15 items-center gap-2 rounded-full border px-6 text-[13.5px] font-medium transition-all active:scale-95 disabled:opacity-40"
          style={{
            borderColor: 'var(--hairline)',
            backgroundColor: 'var(--surface)',
            color: 'var(--ink)',
            boxShadow: 'var(--shadow)',
          }}
        >
          {phase === 'speaking' || phase === 'thinking' ? (
            <>
              <Hand className="h-4.5 w-4.5" />
              <span>打断</span>
            </>
          ) : (
            <>
              <Send className="h-4.5 w-4.5" />
              <span>说完发送</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={handleHangUp}
          className="flex h-13 w-13 items-center justify-center rounded-full transition-all active:scale-95"
          style={{
            backgroundColor: 'var(--destructive)',
            color: '#fff',
          }}
          title="挂断语音通话"
        >
          <PhoneOff className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
};
