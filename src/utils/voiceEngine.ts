/**
 * Real-time voice call primitives for Xuyu Desktop:
 * - PCMStreamPlayer: gapless 24kHz Int16 mono PCM playback with instant barge-in cutoff + idle watchdog
 * - VoiceVADController: continuous Web Audio mic capture with AEC, adaptive noise floor,
 *   300ms pre-roll, peak-relative VAD, post-playback cooldown & barge-in
 */
import { downsample, encodeWAV } from './audioRecorder';

export class PCMStreamPlayer {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private streamFinished = false;
  private destroyed = false;
  private playbackGen = 0;
  private idleDispatched = true;
  private idleTimer: number | null = null;
  private onLevel?: (level: number) => void;
  private onIdle?: () => void;

  constructor(opts: { onLevel?: (level: number) => void; onIdle?: () => void } = {}) {
    this.onLevel = opts.onLevel;
    this.onIdle = opts.onIdle;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  beginStream(): void {
    this.stop();
    this.playbackGen += 1;
    this.idleDispatched = false;
    this.streamFinished = false;
    this.ensureContext();
  }

  private completeIfNeeded(gen: number): void {
    if (this.destroyed || this.playbackGen !== gen || this.idleDispatched) return;
    this.idleDispatched = true;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.streamFinished = false;
    this.onLevel?.(0);
    this.onIdle?.();
  }

  enqueue(pcm: Int16Array, sampleRate = 24000): void {
    if (this.destroyed || pcm.length === 0) return;
    const ctx = this.ensureContext();
    const gen = this.playbackGen;

    const floatData = new Float32Array(pcm.length);
    let sumSq = 0;
    for (let i = 0; i < pcm.length; i++) {
      const s = pcm[i] / 32768;
      floatData[i] = s;
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / pcm.length);
    this.onLevel?.(Math.min(1, rms * 4.5));

    const audioBuffer = ctx.createBuffer(1, floatData.length, sampleRate);
    audioBuffer.copyToChannel(floatData, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, this.nextStartTime);
    this.nextStartTime = startAt + audioBuffer.duration;
    this.activeSources.add(src);

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.playbackGen !== gen) return;
      if (this.activeSources.size === 0) {
        this.onLevel?.(0);
        if (this.streamFinished && !this.destroyed) {
          this.completeIfNeeded(gen);
        }
      }
    };

    src.start(startAt);
  }

  markStreamFinished(): void {
    this.streamFinished = true;
    const gen = this.playbackGen;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.activeSources.size === 0 && !this.destroyed) {
      this.completeIfNeeded(gen);
      return;
    }
    const remainingMs =
      this.ctx && this.ctx.state !== 'closed'
        ? Math.max(250, (this.nextStartTime - this.ctx.currentTime) * 1000 + 500)
        : 600;
    this.idleTimer = window.setTimeout(() => {
      this.completeIfNeeded(gen);
    }, remainingMs);
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  stop(): void {
    this.playbackGen += 1;
    this.idleDispatched = true;
    this.streamFinished = false;
    if (this.idleTimer !== null) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.ctx && this.ctx.state !== 'closed') {
      this.nextStartTime = this.ctx.currentTime;
    } else {
      this.nextStartTime = 0;
    }
    this.onLevel?.(0);
  }

  destroy(): void {
    this.destroyed = true;
    this.stop();
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

export interface VoiceVADCallbacks {
  onUtterance: (wavBytes: Uint8Array) => void;
  onBargeIn: () => void;
  onSpeechState?: (speaking: boolean) => void;
  onLevel?: (level: number) => void;
  onError?: (message: string) => void;
}

export class VoiceVADController {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sampleRate = 48000;

  private muted = false;
  private autoVAD = true;
  private bargeInMode = false;
  private capturingEnabled = true;
  private destroyed = false;

  // Adaptive speech state machine
  private inSpeech = false;
  private speechAccumMs = 0;
  private silenceAccumMs = 0;
  private utteranceMs = 0;
  private bargeAccumMs = 0;
  private cooldownRemainingMs = 0;
  private noiseFloor = 0.008;
  private peakUtteranceRMS = 0;

  private preRoll: Float32Array[] = [];
  private preRollSamples = 0;
  private utteranceChunks: Float32Array[] = [];
  private utteranceSamples = 0;

  private readonly callbacks: VoiceVADCallbacks;
  private readonly speechStartMs = 150;
  private readonly silenceEndMs = 850;
  private readonly bargeStartMs = 260;
  private readonly maxUtteranceMs = 30000;
  private readonly cooldownMs = 300;
  private readonly preRollMs = 300;

  constructor(callbacks: VoiceVADCallbacks) {
    this.callbacks = callbacks;
  }

  async start(): Promise<void> {
    if (this.destroyed) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不支持麦克风采集。');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.destroyed) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(2048, 1, 1);

    this.stream = stream;
    this.ctx = ctx;
    this.source = source;
    this.processor = processor;
    this.sampleRate = ctx.sampleRate;

    processor.onaudioprocess = (ev) => {
      if (this.destroyed) return;
      const input = ev.inputBuffer.getChannelData(0);
      this.handleBlock(input);
    };

    source.connect(processor);
    processor.connect(ctx.destination);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.resetUtterance();
      this.callbacks.onLevel?.(0);
    }
  }

  setAutoVAD(enabled: boolean): void {
    this.autoVAD = enabled;
    if (!enabled) {
      this.silenceAccumMs = 0;
    }
  }

  setCapturing(enabled: boolean): void {
    this.capturingEnabled = enabled;
    if (!enabled) {
      this.resetUtterance();
    }
  }

  setBargeInMode(active: boolean): void {
    this.bargeInMode = active;
    this.bargeAccumMs = 0;
    if (active) {
      this.resetUtterance();
    }
  }

  resumeListeningWithCooldown(): void {
    this.bargeInMode = false;
    this.bargeAccumMs = 0;
    this.capturingEnabled = true;
    this.cooldownRemainingMs = this.cooldownMs;
    this.resetUtterance();
    this.preRoll = [];
    this.preRollSamples = 0;
  }

  forceCommit(): void {
    if (this.inSpeech && this.utteranceSamples > 0) {
      this.commitUtterance();
    } else if (this.preRollSamples > 0 && !this.muted && this.capturingEnabled) {
      this.utteranceChunks = [...this.preRoll];
      this.utteranceSamples = this.preRollSamples;
      this.commitUtterance();
    }
  }

  private resetUtterance(): void {
    this.inSpeech = false;
    this.speechAccumMs = 0;
    this.silenceAccumMs = 0;
    this.utteranceMs = 0;
    this.peakUtteranceRMS = 0;
    this.utteranceChunks = [];
    this.utteranceSamples = 0;
    this.callbacks.onSpeechState?.(false);
  }

  private pushPreRoll(chunk: Float32Array): void {
    const maxSamples = Math.round((this.sampleRate * this.preRollMs) / 1000);
    this.preRoll.push(chunk);
    this.preRollSamples += chunk.length;
    while (this.preRollSamples > maxSamples && this.preRoll.length > 1) {
      const removed = this.preRoll.shift()!;
      this.preRollSamples -= removed.length;
    }
  }

  private commitUtterance(): void {
    if (this.utteranceSamples === 0) {
      this.resetUtterance();
      return;
    }
    const merged = new Float32Array(this.utteranceSamples);
    let off = 0;
    for (const c of this.utteranceChunks) {
      merged.set(c, off);
      off += c.length;
    }
    const sr = this.sampleRate;
    this.resetUtterance();
    this.preRoll = [];
    this.preRollSamples = 0;

    // 过滤极短杂音 (< 250ms)
    if (merged.length < sr * 0.25) return;
    const resampled = downsample(merged, sr, 16000);
    const wav = encodeWAV(resampled, 16000);
    this.callbacks.onUtterance(wav);
  }

  private handleBlock(input: Float32Array): void {
    const blockMs = (input.length / this.sampleRate) * 1000;
    if (this.muted) return;

    let sumSq = 0;
    for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
    const rms = Math.sqrt(sumSq / input.length);

    if (this.bargeInMode) {
      const copy = new Float32Array(input);
      this.pushPreRoll(copy);
      const bargeThreshold = Math.max(0.036, Math.min(0.09, this.noiseFloor * 2.8 + 0.014));
      if (rms >= bargeThreshold) {
        this.bargeAccumMs += blockMs;
        if (this.bargeAccumMs >= this.bargeStartMs) {
          this.bargeAccumMs = 0;
          this.bargeInMode = false;
          this.capturingEnabled = true;
          this.inSpeech = true;
          this.peakUtteranceRMS = Math.max(rms, bargeThreshold);
          this.utteranceChunks = [...this.preRoll];
          this.utteranceSamples = this.preRollSamples;
          this.utteranceMs = (this.preRollSamples / this.sampleRate) * 1000;
          this.silenceAccumMs = 0;
          this.callbacks.onBargeIn();
          this.callbacks.onSpeechState?.(true);
        }
      } else {
        this.bargeAccumMs = Math.max(0, this.bargeAccumMs - blockMs * 0.5);
      }
      return;
    }

    if (!this.capturingEnabled) return;

    if (this.cooldownRemainingMs > 0) {
      this.cooldownRemainingMs = Math.max(0, this.cooldownRemainingMs - blockMs);
      if (rms < 0.06) {
        const alpha = rms < this.noiseFloor ? 0.2 : 0.05;
        this.noiseFloor = Math.min(0.055, Math.max(0.002, this.noiseFloor * (1 - alpha) + rms * alpha));
      }
      this.callbacks.onLevel?.(0);
      return;
    }

    const speechStartThreshold = Math.max(0.014, Math.min(0.08, this.noiseFloor * 2.4 + 0.008));
    const silenceFloorThreshold = Math.max(0.008, Math.min(0.06, this.noiseFloor * 1.45 + 0.004));
    const normalized = Math.min(1, Math.max(0, (rms - this.noiseFloor * 0.8) * 10));
    this.callbacks.onLevel?.(normalized);

    const copy = new Float32Array(input);

    if (!this.inSpeech) {
      if (rms < speechStartThreshold) {
        const alpha = rms < this.noiseFloor ? 0.14 : 0.03;
        this.noiseFloor = Math.min(0.055, Math.max(0.002, this.noiseFloor * (1 - alpha) + rms * alpha));
      }
      this.pushPreRoll(copy);
      if (!this.autoVAD) return;
      if (rms >= speechStartThreshold) {
        this.speechAccumMs += blockMs;
        if (this.speechAccumMs >= this.speechStartMs) {
          this.inSpeech = true;
          this.speechAccumMs = 0;
          this.silenceAccumMs = 0;
          this.peakUtteranceRMS = Math.max(rms, speechStartThreshold);
          this.utteranceChunks = [...this.preRoll];
          this.utteranceSamples = this.preRollSamples;
          this.utteranceMs = (this.preRollSamples / this.sampleRate) * 1000;
          this.callbacks.onSpeechState?.(true);
        }
      } else {
        this.speechAccumMs = Math.max(0, this.speechAccumMs - blockMs * 0.5);
      }
      return;
    }

    this.utteranceChunks.push(copy);
    this.utteranceSamples += copy.length;
    this.utteranceMs += blockMs;
    this.peakUtteranceRMS = Math.max(this.peakUtteranceRMS * 0.995, rms);

    if (this.utteranceMs >= this.maxUtteranceMs) {
      this.commitUtterance();
      return;
    }

    if (!this.autoVAD) return;

    const dynamicSilenceThreshold = Math.max(silenceFloorThreshold, Math.min(0.055, this.peakUtteranceRMS * 0.3));
    if (rms < dynamicSilenceThreshold) {
      this.silenceAccumMs += blockMs;
      if (this.silenceAccumMs >= this.silenceEndMs) {
        this.commitUtterance();
      }
    } else {
      this.silenceAccumMs = 0;
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.resetUtterance();
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
    } catch {
      // ignore
    }
    this.processor = null;
    this.source = null;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}

export type VoiceWSEvent =
  | { type: 'ready'; conv_id: string; tts_enabled: boolean; streaming_asr: boolean; vad_enabled: boolean }
  | { type: 'vad'; speaking: boolean }
  | { type: 'user_partial'; text: string }
  | { type: 'user_final'; turn_id: number; conv_id: string; run_id: string; text: string; merged?: boolean }
  | { type: 'barge_in'; turn_id: number }
  | { type: 'progress'; turn_id: number; label: string; step_count: number }
  | { type: 'assistant_text'; turn_id: number; delta: string; full: string }
  | { type: 'audio'; turn_id: number; sample_rate: number; pcm: Int16Array }
  | { type: 'media'; commands: import('../types/xuyu').MediaCommand[] }
  | { type: 'assistant_done'; turn_id: number; run_id: string; conv_id: string; status: string; content: string; error?: string | null }
  | { type: 'error'; message: string }
  | { type: 'closed'; reason?: string };

function buildVoiceWSUrl(baseURL: string, token: string): string {
  let root = (baseURL || '').trim();
  if (!/^https?:\/\//i.test(root)) {
    root = `https://${root}`;
  }
  root = root.replace(/\/+$/, '');
  if (root.endsWith('/chat/completions')) root = root.slice(0, -'/chat/completions'.length);
  if (root.endsWith('/v1')) root = root.slice(0, -3);
  root = root.replace(/\/+$/, '');
  const wsRoot = root.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  return `${wsRoot}/v2/voice/ws?token=${encodeURIComponent(token.trim())}`;
}

export class VoiceWSClient {
  private ws: WebSocket | null = null;
  private closed = false;
  private readonly onEvent: (ev: VoiceWSEvent) => void;

  constructor(onEvent: (ev: VoiceWSEvent) => void) {
    this.onEvent = onEvent;
  }

  connect(baseURL: string, token: string): void {
    this.closed = false;
    const url = buildVoiceWSUrl(baseURL, token);
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    this.ws = ws;

    ws.onmessage = (msg) => {
      if (this.closed) return;
      if (msg.data instanceof ArrayBuffer) {
        if (msg.data.byteLength <= 8) return;
        const view = new DataView(msg.data);
        const turnId = view.getUint32(0, false);
        const sampleRate = Math.max(8000, view.getUint32(4, false));
        const pcmBytes = msg.data.byteLength - 8;
        const aligned = pcmBytes - (pcmBytes % 2);
        if (aligned < 2) return;
        const pcm = new Int16Array(msg.data.slice(8, 8 + aligned));
        this.onEvent({ type: 'audio', turn_id: turnId, sample_rate: sampleRate, pcm });
        return;
      }
      if (typeof msg.data === 'string') {
        try {
          const obj = JSON.parse(msg.data) as Record<string, unknown>;
          const type = String(obj.type || '');
          if (type && type !== 'pong') {
            this.onEvent(obj as unknown as VoiceWSEvent);
          }
        } catch {
          // ignore malformed frame
        }
      }
    };

    ws.onclose = (ev) => {
      if (this.closed) return;
      this.closed = true;
      this.onEvent({ type: 'closed', reason: ev.reason || undefined });
    };

    ws.onerror = () => {
      if (this.closed) return;
      this.onEvent({ type: 'error', message: '全双工语音连接异常，请检查网络。' });
    };
  }

  private sendJSON(payload: Record<string, unknown>): void {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(payload));
  }

  sendConfig(opts: {
    conv_id?: string;
    model?: string;
    voice?: string;
    auto_vad?: boolean;
    muted?: boolean;
    music_playing?: boolean;
    client_device?: string;
  }): void {
    this.sendJSON({ type: 'config', ...opts });
  }

  sendPCM(bytes: ArrayBuffer): void {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(bytes);
  }

  sendMute(muted: boolean): void {
    this.sendJSON({ type: 'mute', muted });
  }

  sendCommit(): void {
    this.sendJSON({ type: 'commit' });
  }

  sendInterrupt(): void {
    this.sendJSON({ type: 'interrupt' });
  }

  sendPlaybackDone(turnId: number): void {
    this.sendJSON({ type: 'playback_done', turn_id: turnId });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    try {
      this.ws?.close();
    } catch {
      // ignore
    }
    this.ws = null;
  }
}

export class FullDuplexMicStreamer {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private sampleRate = 48000;
  private muted = false;
  private destroyed = false;
  private outBuf: number[] = [];
  private readonly onPCMFrame: (buffer: ArrayBuffer) => void;
  private readonly onLevel?: (level: number) => void;

  constructor(opts: { onPCMFrame: (buffer: ArrayBuffer) => void; onLevel?: (level: number) => void }) {
    this.onPCMFrame = opts.onPCMFrame;
    this.onLevel = opts.onLevel;
  }

  async start(): Promise<void> {
    if (this.destroyed) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不支持麦克风采集。');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    if (this.destroyed) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    const processor = ctx.createScriptProcessor(2048, 1, 1);

    this.stream = stream;
    this.ctx = ctx;
    this.source = source;
    this.processor = processor;
    this.sampleRate = ctx.sampleRate;

    processor.onaudioprocess = (ev) => {
      if (this.destroyed || this.muted) return;
      const input = ev.inputBuffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < input.length; i++) sumSq += input[i] * input[i];
      const rms = Math.sqrt(sumSq / Math.max(1, input.length));
      this.onLevel?.(Math.min(1, Math.max(0, (rms - 0.004) * 10)));

      const ds = downsample(input, this.sampleRate, 16000);
      for (let i = 0; i < ds.length; i++) {
        const s = Math.max(-1, Math.min(1, ds[i]));
        this.outBuf.push(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff));
      }
      const frameSamples = 640; // 40ms @ 16kHz
      while (this.outBuf.length >= frameSamples) {
        const frame = new Int16Array(frameSamples);
        for (let i = 0; i < frameSamples; i++) {
          frame[i] = this.outBuf[i];
        }
        this.outBuf.splice(0, frameSamples);
        this.onPCMFrame(frame.buffer);
      }
    };

    source.connect(processor);
    processor.connect(ctx.destination);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.outBuf = [];
      this.onLevel?.(0);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.outBuf = [];
    try {
      this.processor?.disconnect();
      this.source?.disconnect();
    } catch {
      // ignore
    }
    this.processor = null;
    this.source = null;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
      this.stream = null;
    }
    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close().catch(() => {});
    }
    this.ctx = null;
  }
}
