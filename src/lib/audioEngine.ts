/**
 * Low-latency Web Audio engine:
 * - Captures microphone via ScriptProcessorNode (buffer 2048), downsampled to 16kHz PCM16.
 * - Plays Gemini Live 24kHz PCM16 audio gaplessly at 1.2x playbackRate.
 * - Synthesizes optional ambient/background instrumental music via Web Audio.
 */
export class EvAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private nextPlayTime = 0;
  private activeSources = new Set<AudioBufferSourceNode>();
  private speakingDecayTimer: number | null = null;

  // Ambient music nodes
  private ambientGain: GainNode | null = null;
  private ambientOscs: OscillatorNode[] = [];
  private ambientPlaying = false;

  public onAmplitude: (amp: number) => void = () => {};
  public onSpeakingChange: (speaking: boolean) => void = () => {};

  private floatToPcm16Base64(input: Float32Array, sourceRate: number): string {
    const targetRate = 16000;
    let samples = input;
    if (sourceRate !== targetRate && sourceRate > targetRate) {
      const ratio = sourceRate / targetRate;
      const outLen = Math.floor(input.length / ratio);
      const down = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        down[i] = input[Math.floor(i * ratio)];
      }
      samples = down;
    }

    const pcm = new Int16Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }

    const bytes = new Uint8Array(pcm.buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private base64ToFloat32(b64: string): Float32Array<ArrayBuffer> {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const int16 = new Int16Array(bytes.buffer);
    const float32: Float32Array<ArrayBuffer> = new Float32Array(new ArrayBuffer(int16.length * 4));
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 0x8000;
    }
    return float32;
  }

  async ensureOutputContext(): Promise<void> {
    if (!this.outputCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.outputCtx = new AudioCtx({ sampleRate: 24000 });
    }
    if (this.outputCtx.state === 'suspended') {
      await this.outputCtx.resume();
    }
  }

  async startMic(onChunk: (base64Pcm: string) => void, isMutedRef: { current: boolean }): Promise<boolean> {
    try {
      await this.ensureOutputContext();
      if (this.micStream) return true;

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      this.micStream = stream;

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
      if (this.inputCtx.state === 'suspended') {
        await this.inputCtx.resume();
      }

      this.micSource = this.inputCtx.createMediaStreamSource(stream);
      // Buffer size 2048 for low latency voice streaming
      this.processor = this.inputCtx.createScriptProcessor(2048, 1, 1);

      this.processor.onaudioprocess = (event) => {
        if (isMutedRef.current) return;
        const data = event.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) sumSq += data[i] * data[i];
        const rms = Math.sqrt(sumSq / data.length);
        if (this.activeSources.size === 0) {
          this.onAmplitude(Math.min(1, rms * 3.8));
        }
        onChunk(this.floatToPcm16Base64(data, this.inputCtx?.sampleRate || 16000));
      };

      this.micSource.connect(this.processor);
      this.processor.connect(this.inputCtx.destination);
      return true;
    } catch {
      return false;
    }
  }

  playPcm24k(base64Pcm: string, playbackRate = 1.2): void {
    void this.ensureOutputContext().then(() => {
      const ctx = this.outputCtx;
      if (!ctx) return;

      const samples = this.base64ToFloat32(base64Pcm);
      if (samples.length === 0) return;

      // Compute output RMS for orb plasma core animation
      let sumSq = 0;
      for (let i = 0; i < samples.length; i += 2) sumSq += samples[i] * samples[i];
      const rms = Math.sqrt(sumSq / Math.max(1, samples.length / 2));
      this.onAmplitude(Math.min(1, rms * 4.2));

      const buffer = ctx.createBuffer(1, samples.length, 24000);
      buffer.copyToChannel(samples, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(ctx.destination);

      const now = ctx.currentTime;
      if (this.nextPlayTime < now + 0.02) {
        this.nextPlayTime = now + 0.03;
      }

      const startAt = this.nextPlayTime;
      const effectiveDuration = buffer.duration / playbackRate;
      this.nextPlayTime = startAt + effectiveDuration;

      this.activeSources.add(source);
      this.onSpeakingChange(true);
      if (this.speakingDecayTimer !== null) {
        window.clearTimeout(this.speakingDecayTimer);
        this.speakingDecayTimer = null;
      }

      source.onended = () => {
        this.activeSources.delete(source);
        if (this.activeSources.size === 0) {
          this.speakingDecayTimer = window.setTimeout(() => {
            if (this.activeSources.size === 0) {
              this.onSpeakingChange(false);
              this.onAmplitude(0);
            }
          }, 140);
        }
      };

      source.start(startAt);
    });
  }

  interrupt(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextPlayTime = this.outputCtx.currentTime;
    }
    this.onSpeakingChange(false);
    this.onAmplitude(0);
  }

  setAmbient(action: 'play' | 'stop' | 'toggle', mood: 'calm' | 'focus' | 'space' = 'space'): boolean {
    const shouldPlay = action === 'toggle' ? !this.ambientPlaying : action === 'play';
    if (!shouldPlay) {
      this.stopAmbient();
      return false;
    }
    void this.startAmbient(mood);
    return true;
  }

  private async startAmbient(mood: 'calm' | 'focus' | 'space'): Promise<void> {
    this.stopAmbient();
    await this.ensureOutputContext();
    const ctx = this.outputCtx;
    if (!ctx) return;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.045, ctx.currentTime + 1.8);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = mood === 'focus' ? 520 : mood === 'calm' ? 420 : 340;
    filter.connect(gain);
    gain.connect(ctx.destination);

    const freqs =
      mood === 'focus'
        ? [110, 164.81, 220, 329.63]
        : mood === 'calm'
          ? [130.81, 196.0, 246.94, 293.66]
          : [98.0, 146.83, 196.0, 293.66];

    this.ambientOscs = freqs.map((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      osc.detune.value = (idx - 1.5) * 4;
      osc.connect(filter);
      osc.start();
      return osc;
    });

    this.ambientGain = gain;
    this.ambientPlaying = true;
  }

  private stopAmbient(): void {
    if (this.ambientGain && this.outputCtx) {
      try {
        const now = this.outputCtx.currentTime;
        this.ambientGain.gain.cancelScheduledValues(now);
        this.ambientGain.gain.setValueAtTime(Math.max(0.0001, this.ambientGain.gain.value), now);
        this.ambientGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      } catch {
        // ignore
      }
    }
    const oscs = this.ambientOscs;
    this.ambientOscs = [];
    this.ambientPlaying = false;
    window.setTimeout(() => {
      for (const osc of oscs) {
        try {
          osc.stop();
        } catch {
          // ignore
        }
      }
    }, 500);
  }

  dispose(): void {
    this.interrupt();
    this.stopAmbient();
    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }
    if (this.micSource) {
      this.micSource.disconnect();
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    void this.inputCtx?.close();
    void this.outputCtx?.close();
    this.inputCtx = null;
    this.outputCtx = null;
  }
}
