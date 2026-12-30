/**
 * Real-time voice call primitives for Xuyu Desktop:
 * - PCMStreamPlayer: gapless 24kHz Int16 mono PCM playback with instant barge-in cutoff
 * - VoiceVADController: continuous Web Audio mic capture with AEC, 300ms pre-roll, VAD & barge-in
 */
import { downsample, encodeWAV } from './audioRecorder';

export class PCMStreamPlayer {
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private streamFinished = false;
  private destroyed = false;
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
    this.streamFinished = false;
    this.ensureContext();
  }

  enqueue(pcm: Int16Array, sampleRate = 24000): void {
    if (this.destroyed || pcm.length === 0) return;
    const ctx = this.ensureContext();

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
      if (this.activeSources.size === 0) {
        this.onLevel?.(0);
        if (this.streamFinished && !this.destroyed) {
          this.onIdle?.();
        }
      }
    };

    src.start(startAt);
  }

  markStreamFinished(): void {
    this.streamFinished = true;
    if (this.activeSources.size === 0 && !this.destroyed) {
      this.onLevel?.(0);
      this.onIdle?.();
    }
  }

  isPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  stop(): void {
    this.streamFinished = false;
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

  // Speech state machine
  private inSpeech = false;
  private speechAccumMs = 0;
  private silenceAccumMs = 0;
  private utteranceMs = 0;
  private bargeAccumMs = 0;

  private preRoll: Float32Array[] = [];
  private preRollSamples = 0;
  private utteranceChunks: Float32Array[] = [];
  private utteranceSamples = 0;

  private readonly callbacks: VoiceVADCallbacks;
  private readonly speechThreshold = 0.018;
  private readonly silenceThreshold = 0.012;
  private readonly bargeInThreshold = 0.042;
  private readonly speechStartMs = 180;
  private readonly silenceEndMs = 950;
  private readonly bargeStartMs = 280;
  private readonly maxUtteranceMs = 45000;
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
      if (rms >= this.bargeInThreshold) {
        this.bargeAccumMs += blockMs;
        if (this.bargeAccumMs >= this.bargeStartMs) {
          this.bargeAccumMs = 0;
          this.bargeInMode = false;
          this.capturingEnabled = true;
          this.inSpeech = true;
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

    this.callbacks.onLevel?.(Math.min(1, rms * 8.0));
    const copy = new Float32Array(input);

    if (!this.inSpeech) {
      this.pushPreRoll(copy);
      if (!this.autoVAD) return;
      if (rms >= this.speechThreshold) {
        this.speechAccumMs += blockMs;
        if (this.speechAccumMs >= this.speechStartMs) {
          this.inSpeech = true;
          this.speechAccumMs = 0;
          this.silenceAccumMs = 0;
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

    if (this.utteranceMs >= this.maxUtteranceMs) {
      this.commitUtterance();
      return;
    }

    if (!this.autoVAD) return;

    if (rms < this.silenceThreshold) {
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
