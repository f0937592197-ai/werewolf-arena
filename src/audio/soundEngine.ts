// ============================================================================
// Web Audio API Synthesizer for Werewolf Arena (Dark-Fantasy Atmospheric SFX)
// Zero external audio assets required; safe against browser autoplay blocks.
// ============================================================================

const STORAGE_MUTED_KEY = 'werewolf_arena_muted';
const STORAGE_VOLUME_KEY = 'werewolf_arena_volume';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private _isMuted: boolean = false;
  private _volume: number = 0.65;

  constructor() {
    if (typeof window !== 'undefined') {
      try {
        const savedMuted = localStorage.getItem(STORAGE_MUTED_KEY);
        if (savedMuted !== null) {
          this._isMuted = savedMuted === 'true';
        }
        const savedVol = localStorage.getItem(STORAGE_VOLUME_KEY);
        if (savedVol !== null) {
          const parsed = parseFloat(savedVol);
          if (!Number.isNaN(parsed)) {
            this._volume = Math.max(0, Math.min(1, parsed));
          }
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  get isMuted(): boolean {
    return this._isMuted;
  }

  get volume(): number {
    return this._volume;
  }

  toggleMute(): boolean {
    this._isMuted = !this._isMuted;
    try {
      localStorage.setItem(STORAGE_MUTED_KEY, String(this._isMuted));
    } catch {
      // ignore
    }
    return this._isMuted;
  }

  setVolume(val: number): void {
    this._volume = Math.max(0, Math.min(1, val));
    try {
      localStorage.setItem(STORAGE_VOLUME_KEY, String(this._volume));
    } catch {
      // ignore
    }
  }

  private ensureContext(): AudioContext | null {
    if (this._isMuted || this._volume <= 0) return null;
    if (typeof window === 'undefined') return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Autoplay policy blocked before user gesture
      });
    }
    return this.ctx;
  }

  private masterGain(ctx: AudioContext, scale = 1): GainNode {
    const gain = ctx.createGain();
    gain.gain.value = this._volume * scale;
    gain.connect(ctx.destination);
    return gain;
  }

  private playTone(
    ctx: AudioContext,
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainLevel: number,
    delay = 0
  ): void {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainLevel * this._volume, now + Math.min(0.03, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playNoiseBurst(ctx: AudioContext, duration: number, filterFreq: number, gainLevel: number): void {
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + duration);

    const gain = this.masterGain(ctx, gainLevel);
    gain.gain.setValueAtTime(gainLevel * this._volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    noise.start();
  }

  /** Deep ominous nocturnal bell + wind sweep */
  playNightFall(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 196, 98, 1.35, 'sine', 0.28, 0);
    this.playTone(ctx, 293.66, 146.83, 1.15, 'triangle', 0.14, 0.05);
    this.playTone(ctx, 73.42, 55, 1.5, 'sine', 0.25, 0.12);
    this.playNoiseBurst(ctx, 0.9, 450, 0.08);
  }

  /** Ethereal dawn chime chord */
  playDawn(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [392.0, 493.88, 587.33, 783.99];
    notes.forEach((freq, idx) => {
      this.playTone(ctx, freq, freq * 1.005, 0.85, 'triangle', 0.15, idx * 0.09);
    });
  }

  /** Crisp tarot card flip whoosh + chime */
  playCardFlip(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playNoiseBurst(ctx, 0.14, 1800, 0.12);
    this.playTone(ctx, 440, 660, 0.22, 'triangle', 0.16, 0.04);
    this.playTone(ctx, 880, 1174.66, 0.28, 'sine', 0.1, 0.08);
  }

  /** Wooden ballot gavel stamp */
  playVote(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 210, 85, 0.16, 'triangle', 0.26, 0);
    this.playTone(ctx, 520, 420, 0.12, 'sine', 0.12, 0.02);
  }

  /** Sharp dramatic gunshot (Hunter / Black Wolf King) */
  playGunshot(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playNoiseBurst(ctx, 0.42, 3200, 0.45);
    this.playTone(ctx, 180, 38, 0.35, 'sawtooth', 0.25, 0);
  }

  /** Wolf howl + slash impact */
  playWolfKill(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playNoiseBurst(ctx, 0.22, 2400, 0.24);
    this.playTone(ctx, 260, 420, 0.4, 'sawtooth', 0.12, 0.02);
    this.playTone(ctx, 420, 195, 0.65, 'sine', 0.16, 0.42);
  }

  /** Golden Sheriff trumpet fanfare */
  playSheriffFanfare(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const sequence = [
      { f: 440, d: 0.14, t: 0 },
      { f: 554.37, d: 0.14, t: 0.13 },
      { f: 659.25, d: 0.16, t: 0.26 },
      { f: 880, d: 0.55, t: 0.4 },
    ];
    sequence.forEach((n) => {
      this.playTone(ctx, n.f, n.f, n.d, 'triangle', 0.22, n.t);
    });
  }

  /** Triumphant golden chord progression */
  playVictory(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [392.0, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((freq, i) => {
      this.playTone(ctx, freq, freq, 0.9, 'triangle', 0.18, i * 0.11);
    });
  }

  /** Somber descending minor toll */
  playDefeat(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const notes = [329.63, 293.66, 261.63, 196.0];
    notes.forEach((freq, i) => {
      this.playTone(ctx, freq, freq * 0.96, 0.75, 'sawtooth', 0.1, i * 0.18);
    });
  }

  /** Subtle tactile UI click */
  playClick(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.playTone(ctx, 640, 420, 0.05, 'sine', 0.1, 0);
  }
}

export const soundEngine = new SoundEngine();
