const STORAGE_MUTE_KEY = 'sikka_sfx_muted';
const STORAGE_VOLUME_KEY = 'sikka_sfx_volume';
const STORAGE_HAPTICS_KEY = 'sikka_haptics_enabled';

type SfxListener = () => void;

class SfxEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean;
  private volume: number;
  private hapticsEnabled: boolean;
  private lastPegHapticAt = 0;
  private listeners = new Set<SfxListener>();

  constructor() {
    this.muted = this.readStoredMute();
    this.volume = this.readStoredVolume();
    this.hapticsEnabled = this.readStoredHaptics();
    this.attachGestureUnlock();
  }

  private readStoredMute(): boolean {
    try {
      return localStorage.getItem(STORAGE_MUTE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  private readStoredVolume(): number {
    try {
      const raw = localStorage.getItem(STORAGE_VOLUME_KEY);
      if (raw === null) return 0.65;
      const parsed = Number(raw);
      if (!Number.isFinite(parsed)) return 0.65;
      return Math.max(0, Math.min(1, parsed));
    } catch {
      return 0.65;
    }
  }

  private readStoredHaptics(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_HAPTICS_KEY);
      if (raw === null) return true;
      return raw !== 'false';
    } catch {
      return true;
    }
  }

  private attachGestureUnlock(): void {
    if (typeof window === 'undefined') return;
    const unlock = () => {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.5);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private syncGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const target = this.muted ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.015);
  }

  private notify(): void {
    this.listeners.forEach((fn) => fn());
  }

  subscribe(listener: SfxListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.volume;
  }

  isHapticsEnabled(): boolean {
    return this.hapticsEnabled;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    try {
      localStorage.setItem(STORAGE_MUTE_KEY, String(next));
    } catch {
      // ignore storage quota errors
    }
    this.syncGain();
    this.notify();
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setVolume(next: number): void {
    const clamped = Math.max(0, Math.min(1, next));
    this.volume = clamped;
    try {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(clamped));
    } catch {
      // ignore storage quota errors
    }
    if (clamped > 0 && this.muted) {
      this.muted = false;
      try {
        localStorage.setItem(STORAGE_MUTE_KEY, 'false');
      } catch {
        // ignore
      }
    }
    this.syncGain();
    this.notify();
  }

  setHapticsEnabled(next: boolean): void {
    this.hapticsEnabled = next;
    try {
      localStorage.setItem(STORAGE_HAPTICS_KEY, String(next));
    } catch {
      // ignore storage quota errors
    }
    if (next) {
      this.triggerHaptic(12);
    }
    this.notify();
  }

  toggleHaptics(): boolean {
    this.setHapticsEnabled(!this.hapticsEnabled);
    return this.hapticsEnabled;
  }

  triggerHaptic(pattern: number | number[]): void {
    if (!this.hapticsEnabled) return;
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Fail silently on unsupported or pre-gesture calls
    }
  }

  private playTone(
    freq: number,
    duration: number,
    options: {
      type?: OscillatorType;
      gain?: number;
      delay?: number;
      endFreq?: number;
      attack?: number;
    } = {},
  ): void {
    if (this.muted || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    const {
      type = 'sine',
      gain = 0.2,
      delay = 0,
      endFreq,
      attack = 0.005,
    } = options;

    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(this.masterGain);

    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  private playNoise(
    duration: number,
    options: {
      filterType?: BiquadFilterType;
      freq?: number;
      endFreq?: number;
      q?: number;
      gain?: number;
      delay?: number;
    } = {},
  ): void {
    if (this.muted || this.volume <= 0) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;

    const {
      filterType = 'bandpass',
      freq = 1800,
      endFreq,
      q = 1.4,
      gain = 0.16,
      delay = 0,
    } = options;

    const start = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, start);
    if (endFreq !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), start + duration);
    }
    filter.Q.setValueAtTime(q, start);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.linearRampToValueAtTime(gain, start + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    src.connect(filter);
    filter.connect(amp);
    amp.connect(this.masterGain);

    src.start(start);
    src.stop(start + duration + 0.02);
  }

  /** Subtle mechanical UI tap */
  click(): void {
    this.triggerHaptic(8);
    this.playTone(950, 0.032, { type: 'triangle', gain: 0.12, endFreq: 420, attack: 0.002 });
    this.playNoise(0.018, { filterType: 'highpass', freq: 2400, gain: 0.06 });
  }

  /** Bright layered metallic coin cascade */
  coinClaim(): void {
    this.triggerHaptic([20, 40, 20, 40, 45]);
    const coins = [1567.98, 2093.0, 2637.02, 3135.96, 3520.0];
    coins.forEach((freq, i) => {
      const delay = i * 0.055;
      this.playTone(freq, 0.22, { type: 'sine', gain: 0.16, delay, attack: 0.003 });
      this.playTone(freq * 1.5, 0.16, { type: 'triangle', gain: 0.07, delay, attack: 0.003 });
    });
  }

  /** Heavy low mechanical latch + metallic chime */
  vaultLock(): void {
    this.triggerHaptic([25, 30, 15]);
    this.playTone(135, 0.16, { type: 'triangle', gain: 0.34, endFreq: 55, attack: 0.003 });
    this.playNoise(0.05, { filterType: 'lowpass', freq: 500, gain: 0.2 });
    this.playTone(620, 0.18, { type: 'sine', gain: 0.15, delay: 0.07, endFreq: 440 });
    this.playTone(880, 0.24, { type: 'sine', gain: 0.12, delay: 0.11 });
  }

  /** Heavy low mechanical latch + ascending metallic release chime */
  vaultUnlock(): void {
    this.triggerHaptic([25, 30, 15]);
    this.playTone(110, 0.14, { type: 'triangle', gain: 0.3, endFreq: 180, attack: 0.003 });
    this.playNoise(0.045, { filterType: 'bandpass', freq: 900, gain: 0.14 });
    this.playTone(659.25, 0.16, { type: 'sine', gain: 0.15, delay: 0.06 });
    this.playTone(987.77, 0.26, { type: 'sine', gain: 0.16, delay: 0.12 });
  }

  /** Crisp chip thud */
  betPlace(): void {
    this.triggerHaptic(15);
    this.playTone(185, 0.085, { type: 'sine', gain: 0.32, endFreq: 68, attack: 0.002 });
    this.playTone(1420, 0.035, { type: 'triangle', gain: 0.1, endFreq: 980, attack: 0.002 });
  }

  /** Harmonic ascending gold arpeggio (compact win) */
  winSmall(): void {
    this.triggerHaptic([15, 35, 20]);
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      this.playTone(freq, 0.22, {
        type: 'triangle',
        gain: 0.18,
        delay: i * 0.055,
        attack: 0.004,
      });
    });
  }

  /** Rich harmonic ascending gold arpeggio + high shimmer */
  winBig(): void {
    this.triggerHaptic([20, 40, 20, 40, 45]);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98, 2093.0];
    notes.forEach((freq, i) => {
      const delay = i * 0.06;
      this.playTone(freq, 0.38, { type: 'triangle', gain: 0.2, delay, attack: 0.005 });
      this.playTone(freq * 2, 0.28, { type: 'sine', gain: 0.08, delay, attack: 0.005 });
    });
  }

  /** Pitch-escalating crystal chime for Mines */
  gemReveal(step = 0): void {
    const safeStep = Math.max(0, Math.min(24, step));
    this.triggerHaptic(Math.min(28, 10 + safeStep * 2));
    const baseFreq = 587.33 * Math.pow(1.065, safeStep);
    this.playTone(baseFreq, 0.22, { type: 'sine', gain: 0.2, attack: 0.003 });
    this.playTone(baseFreq * 1.5, 0.18, { type: 'sine', gain: 0.1, delay: 0.015, attack: 0.003 });
  }

  /** Punchy low-pass sub-boom + crackle */
  mineExplode(): void {
    this.triggerHaptic([60, 35, 90]);
    this.playTone(130, 0.42, { type: 'sawtooth', gain: 0.34, endFreq: 28, attack: 0.002 });
    this.playNoise(0.36, {
      filterType: 'lowpass',
      freq: 1400,
      endFreq: 180,
      q: 0.8,
      gain: 0.32,
    });
  }

  /** Crisp micro wood/glass tick */
  plinkoPeg(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastPegHapticAt >= 65) {
      this.lastPegHapticAt = now;
      this.triggerHaptic(6);
    }
    const jitter = 0.96 + Math.random() * 0.08;
    this.playTone(2100 * jitter, 0.025, { type: 'sine', gain: 0.12, endFreq: 1200 * jitter, attack: 0.001 });
  }

  /** Filtered white-noise paper whoosh */
  cardDeal(): void {
    this.triggerHaptic(10);
    this.playNoise(0.085, {
      filterType: 'bandpass',
      freq: 1300,
      endFreq: 3200,
      q: 1.8,
      gain: 0.22,
    });
  }

  /** Crisp filtered paper snap/flip */
  cardFlip(): void {
    this.triggerHaptic(10);
    this.playNoise(0.065, {
      filterType: 'bandpass',
      freq: 2600,
      endFreq: 1200,
      q: 2.2,
      gain: 0.2,
    });
    this.playTone(620, 0.03, { type: 'triangle', gain: 0.08, endFreq: 380, attack: 0.001 });
  }

  /** Short muted low buzz */
  error(): void {
    this.triggerHaptic([30, 40, 30]);
    this.playTone(145, 0.14, { type: 'sawtooth', gain: 0.16, endFreq: 110, attack: 0.004 });
    this.playTone(138, 0.14, { type: 'square', gain: 0.08, delay: 0.08, endFreq: 98, attack: 0.004 });
  }
}

export const sfx = new SfxEngine();
