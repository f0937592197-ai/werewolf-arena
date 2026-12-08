import type { ActiveAISpeechInfo, AIVoiceId } from '@shared/types';
import { estimateSpeechDurationMs, getAIVoiceProfile } from '@shared/voices';
import type { VoiceSettings } from './voiceSettings';

export type VoicePlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'waiting_manual'
  | 'autoplay_blocked'
  | 'completed';

export type ActiveVoiceProvider = 'neural' | 'browser' | 'reading_timer' | null;

export interface VoicePlaybackState {
  speechId: string | null;
  seat: number | null;
  status: VoicePlaybackStatus;
  progress: number;
  elapsedMs: number;
  durationMs: number;
  provider: ActiveVoiceProvider;
  voiceLabel: string;
  levels: number[];
}

const IDLE_LEVELS = [0.2, 0.25, 0.2, 0.25, 0.2, 0.25, 0.2, 0.2];

function makeInitialState(): VoicePlaybackState {
  return {
    speechId: null,
    seat: null,
    status: 'idle',
    progress: 0,
    elapsedMs: 0,
    durationMs: 0,
    provider: null,
    voiceLabel: '',
    levels: [...IDLE_LEVELS],
  };
}

function generateWaveformLevels(phase: number, active: boolean): number[] {
  if (!active) return [...IDLE_LEVELS];
  return Array.from({ length: 8 }, (_, idx) => {
    const wave =
      Math.abs(Math.sin(phase * 0.24 + idx * 0.85)) * 0.65 +
      Math.abs(Math.cos(phase * 0.17 - idx * 0.5)) * 0.25;
    return Number(Math.min(1, Math.max(0.18, wave + 0.12)).toFixed(2));
  });
}

class VoicePlayerController {
  private state: VoicePlaybackState = makeInitialState();
  private listeners = new Set<(state: VoicePlaybackState) => void>();
  private completedSpeechIds = new Set<string>();
  private generation = 0;

  private audioEl: HTMLAudioElement | null = null;
  private progressTimer: number | null = null;
  private readingTimerRemainingMs = 0;
  private readingTimerLastTick = 0;
  private currentSpeech: ActiveAISpeechInfo | null = null;
  private currentSettings: VoiceSettings | null = null;
  private currentOnComplete: ((speechId: string) => void) | null = null;
  private beforePreviewHook: (() => void) | null = null;
  private waveTick = 0;

  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private browserStartedAt = 0;
  private browserElapsedBeforePause = 0;
  private browserEstimatedMs = 3000;

  public subscribe(listener: (state: VoicePlaybackState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): VoicePlaybackState {
    return this.state;
  }

  public setBeforePreviewHook(hook: (() => void) | null): void {
    this.beforePreviewHook = hook;
  }

  public getAvailableBrowserVoices(): SpeechSynthesisVoice[] {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return [];
    }
    const all = window.speechSynthesis.getVoices();
    // Strictly prioritize Taiwan Mandarin voices: zh-TW, zh_TW, Taiwan, Meijia
    const tw = all.filter((v) => {
      const lang = v.lang.toLowerCase();
      const name = v.name.toLowerCase();
      return (
        lang.includes('zh-tw') ||
        lang.includes('zh_tw') ||
        lang.includes('cmn-tw') ||
        name.includes('taiwan') ||
        name.includes('meijia')
      );
    });
    if (tw.length > 0) return tw;
    const chinese = all.filter((v) => v.lang.toLowerCase().startsWith('zh'));
    return chinese.length > 0 ? chinese : all;
  }

  public play(
    speech: ActiveAISpeechInfo,
    settings: VoiceSettings,
    onComplete: (speechId: string) => void,
    options?: { forceReplay?: boolean }
  ): void {
    const forceReplay = Boolean(options?.forceReplay);
    if (!forceReplay && this.completedSpeechIds.has(speech.speechId)) {
      return;
    }
    if (!forceReplay && this.state.speechId === speech.speechId && this.state.status !== 'idle') {
      return;
    }

    if (forceReplay) {
      this.completedSpeechIds.delete(speech.speechId);
    }

    this.teardownActiveMedia(false);
    const gen = ++this.generation;
    this.currentSpeech = speech;
    this.currentSettings = settings;
    this.currentOnComplete = onComplete;

    if (!settings.enabled) {
      this.startReadingTimer(speech, settings, gen);
      return;
    }

    if (!settings.autoPlay && !forceReplay) {
      this.updateState({
        speechId: speech.speechId,
        seat: speech.seat,
        status: 'waiting_manual',
        progress: 0,
        elapsedMs: 0,
        durationMs: Math.round(speech.estimatedDurationMs / settings.rate),
        provider: null,
        voiceLabel: speech.voiceLabel,
        levels: [...IDLE_LEVELS],
      });
      return;
    }

    this.startPlaybackCascade(speech, settings, gen);
  }

  public replay(
    speech: ActiveAISpeechInfo,
    settings: VoiceSettings,
    onComplete: (speechId: string) => void
  ): void {
    this.play(speech, { ...settings, enabled: true, autoPlay: true }, onComplete, {
      forceReplay: true,
    });
  }

  public unlockAndPlay(): void {
    if (!this.currentSpeech || !this.currentSettings || !this.currentOnComplete) return;
    const speech = this.currentSpeech;
    const settings = this.currentSettings;
    this.teardownActiveMedia(false);
    const gen = ++this.generation;
    this.startPlaybackCascade(speech, { ...settings, autoPlay: true }, gen);
  }

  public pause(): void {
    if (this.state.status !== 'playing') return;

    if (this.audioEl) {
      this.audioEl.pause();
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
          window.speechSynthesis.pause();
        }
      } catch {
        // ignore unsupported browser pause
      }
    }
    if (this.state.provider === 'browser') {
      this.browserElapsedBeforePause += Date.now() - this.browserStartedAt;
    }
    if (this.state.provider === 'reading_timer') {
      const dt = Date.now() - this.readingTimerLastTick;
      this.readingTimerRemainingMs = Math.max(200, this.readingTimerRemainingMs - dt);
    }

    this.clearProgressTimer();
    this.updateState({
      ...this.state,
      status: 'paused',
      levels: [...IDLE_LEVELS],
    });
  }

  public resume(): void {
    if (this.state.status !== 'paused' || !this.currentSpeech || !this.currentSettings) return;
    const gen = this.generation;

    if (this.state.provider === 'neural' && this.audioEl) {
      this.audioEl.play().catch(() => {
        this.updateState({ ...this.state, status: 'autoplay_blocked' });
      });
      this.startAudioProgressTracker(gen);
      this.updateState({ ...this.state, status: 'playing' });
      return;
    }

    if (this.state.provider === 'browser') {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.resume();
        } catch {
          // ignore
        }
      }
      this.browserStartedAt = Date.now();
      this.startBrowserProgressTracker(gen);
      this.updateState({ ...this.state, status: 'playing' });
      return;
    }

    if (this.state.provider === 'reading_timer') {
      this.resumeReadingTimer(gen);
    }
  }

  public skip(onSkip?: (speechId: string) => void): void {
    const activeId = this.state.speechId;
    if (activeId) {
      this.completedSpeechIds.add(activeId);
    }
    this.teardownActiveMedia(true);
    if (activeId && onSkip) {
      onSkip(activeId);
    }
  }

  public stop(): void {
    this.teardownActiveMedia(true);
  }

  public updateLiveSettings(settings: VoiceSettings): void {
    this.currentSettings = settings;
    if (this.audioEl) {
      this.audioEl.volume = settings.enabled ? settings.volume : 0;
      this.audioEl.playbackRate = settings.rate;
    }
  }

  public async previewVoice(
    voiceId: AIVoiceId,
    settings: VoiceSettings
  ): Promise<void> {
    const profile = getAIVoiceProfile(voiceId);
    this.beforePreviewHook?.();
    this.teardownActiveMedia(true);
    const gen = ++this.generation;

    if (settings.voiceEngine !== 'browser') {
      try {
        const res = await fetch('/api/tts/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            voiceId,
            text: profile.sampleText,
            taiwanOnly: settings.voiceStyleMode === 'taiwan_only',
            rateMultiplier: settings.rate,
          }),
        });
        if (gen !== this.generation) return;
        if (res.ok) {
          const data = (await res.json()) as { audioUrl?: string | null };
          if (data.audioUrl) {
            await this.playAudioUrlPreview(data.audioUrl, settings, gen);
            return;
          }
        }
      } catch {
        // Fallback to browser TTS preview
      }
    }

    if (gen !== this.generation) return;
    this.playBrowserUtteranceOnly(profile.sampleText, profile.id, 1, settings);
  }

  // ==========================================================================
  // Internal Playback Implementations
  // ==========================================================================

  private startPlaybackCascade(
    speech: ActiveAISpeechInfo,
    settings: VoiceSettings,
    gen: number
  ): void {
    const canTryNeural = settings.voiceEngine !== 'browser' && Boolean(speech.audioUrl);
    if (canTryNeural && speech.audioUrl) {
      this.playNeuralAudio(speech, speech.audioUrl, settings, gen);
      return;
    }

    this.playWithBrowserSpeech(speech, settings, gen);
  }

  private playNeuralAudio(
    speech: ActiveAISpeechInfo,
    audioUrl: string,
    settings: VoiceSettings,
    gen: number
  ): void {
    const audio = new Audio(audioUrl);
    audio.volume = settings.volume;
    audio.playbackRate = settings.rate;
    this.audioEl = audio;

    const estDuration = Math.round(speech.estimatedDurationMs / settings.rate);
    this.updateState({
      speechId: speech.speechId,
      seat: speech.seat,
      status: 'loading',
      progress: 0,
      elapsedMs: 0,
      durationMs: estDuration,
      provider: 'neural',
      voiceLabel: speech.voiceLabel,
      levels: [...IDLE_LEVELS],
    });

    let settled = false;

    let loadTimeoutTimer: number | null = window.setTimeout(() => {
      loadTimeoutTimer = null;
      if (!settled && gen === this.generation) {
        fallbackToBrowser();
      }
    }, 6000);

    const clearLoadTimer = () => {
      if (loadTimeoutTimer !== null) {
        window.clearTimeout(loadTimeoutTimer);
        loadTimeoutTimer = null;
      }
    };

    const fallbackToBrowser = () => {
      if (settled || gen !== this.generation) return;
      settled = true;
      clearLoadTimer();
      this.cleanupAudioElement();
      this.playWithBrowserSpeech(speech, settings, gen);
    };

    audio.onended = () => {
      if (settled || gen !== this.generation) return;
      clearLoadTimer();
      if (Number.isFinite(audio.duration) && audio.duration < 0.35 && estDuration >= 1500) {
        fallbackToBrowser();
        return;
      }
      settled = true;
      this.finishPlayback(speech.speechId, gen);
    };

    audio.onerror = () => {
      clearLoadTimer();
      fallbackToBrowser();
    };

    audio.onloadedmetadata = () => {
      if (gen !== this.generation) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        this.updateState({
          ...this.state,
          durationMs: Math.round((audio.duration * 1000) / settings.rate),
        });
      }
    };

    audio
      .play()
      .then(() => {
        if (settled || gen !== this.generation) return;
        clearLoadTimer();
        this.updateState({
          ...this.state,
          status: 'playing',
        });
        this.startAudioProgressTracker(gen);
      })
      .catch((err: unknown) => {
        if (settled || gen !== this.generation) return;
        clearLoadTimer();
        const errName = err instanceof DOMException ? err.name : '';
        if (errName === 'NotAllowedError') {
          settled = true;
          this.cleanupAudioElement();
          this.updateState({
            speechId: speech.speechId,
            seat: speech.seat,
            status: 'autoplay_blocked',
            progress: 0,
            elapsedMs: 0,
            durationMs: estDuration,
            provider: 'neural',
            voiceLabel: speech.voiceLabel,
            levels: [...IDLE_LEVELS],
          });
          return;
        }
        fallbackToBrowser();
      });
  }

  private startAudioProgressTracker(gen: number): void {
    this.clearProgressTimer();
    this.progressTimer = window.setInterval(() => {
      if (gen !== this.generation || !this.audioEl) {
        this.clearProgressTimer();
        return;
      }
      this.waveTick++;
      const durationSec =
        Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0
          ? this.audioEl.duration
          : this.state.durationMs / 1000;
      const currentSec = this.audioEl.currentTime || 0;
      const progress = durationSec > 0 ? Math.min(1, Math.max(0, currentSec / durationSec)) : 0;

      this.updateState({
        ...this.state,
        status: 'playing',
        progress,
        elapsedMs: Math.round(currentSec * 1000),
        durationMs: Math.round(durationSec * 1000),
        levels: generateWaveformLevels(this.waveTick, true),
      });
    }, 100);
  }

  private playWithBrowserSpeech(
    speech: ActiveAISpeechInfo,
    settings: VoiceSettings,
    gen: number
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.startReadingTimer(speech, settings, gen);
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const profile = getAIVoiceProfile(speech.voiceId, speech.seat);
    const effectiveRate = Number(
      Math.max(0.65, Math.min(1.65, profile.browserRate * settings.rate)).toFixed(2)
    );
    const estDuration = estimateSpeechDurationMs(speech.content, effectiveRate);

    const utterance = new SpeechSynthesisUtterance(speech.content);
    utterance.lang = 'zh-TW';
    utterance.volume = settings.volume;
    utterance.rate = effectiveRate;
    utterance.pitch = profile.browserPitch;

    const chosenVoice = this.pickBrowserVoice(speech.seat, settings);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    }

    this.currentUtterance = utterance;
    this.browserEstimatedMs = estDuration;
    this.browserElapsedBeforePause = 0;
    this.browserStartedAt = Date.now();

    let settled = false;
    const finishOrFallback = () => {
      if (settled || gen !== this.generation) return;
      settled = true;
      this.currentUtterance = null;
      this.finishPlayback(speech.speechId, gen);
    };

    utterance.onend = () => {
      if (settled || gen !== this.generation) return;
      const elapsed = this.browserElapsedBeforePause + (Date.now() - this.browserStartedAt);
      // Guard against headless/silent SpeechSynthesis engines that drop utterances instantly
      if (elapsed < Math.min(1200, estDuration * 0.25) && estDuration >= 1800) {
        settled = true;
        this.currentUtterance = null;
        this.clearProgressTimer();
        this.readingTimerRemainingMs = Math.max(1500, estDuration - elapsed);
        this.updateState({
          ...this.state,
          provider: 'reading_timer',
          durationMs: estDuration,
          elapsedMs: elapsed,
          progress: Math.min(0.95, elapsed / Math.max(1000, estDuration)),
        });
        this.resumeReadingTimer(gen);
        return;
      }
      finishOrFallback();
    };
    utterance.onerror = () => {
      if (settled || gen !== this.generation) return;
      settled = true;
      this.currentUtterance = null;
      this.startReadingTimer(speech, settings, gen);
    };

    this.updateState({
      speechId: speech.speechId,
      seat: speech.seat,
      status: 'playing',
      progress: 0,
      elapsedMs: 0,
      durationMs: estDuration,
      provider: 'browser',
      voiceLabel: speech.voiceLabel,
      levels: generateWaveformLevels(0, true),
    });

    this.startBrowserProgressTracker(gen, () => finishOrFallback());

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      if (!settled && gen === this.generation) {
        settled = true;
        this.startReadingTimer(speech, settings, gen);
      }
    }
  }

  private startBrowserProgressTracker(gen: number, onMaxTimeout?: () => void): void {
    this.clearProgressTimer();
    const maxTimeoutMs = this.browserEstimatedMs + 5000;
    this.progressTimer = window.setInterval(() => {
      if (gen !== this.generation || this.state.status !== 'playing') {
        this.clearProgressTimer();
        return;
      }
      this.waveTick++;
      const elapsed = this.browserElapsedBeforePause + (Date.now() - this.browserStartedAt);
      const progress = Math.min(0.98, elapsed / Math.max(1000, this.browserEstimatedMs));

      this.updateState({
        ...this.state,
        elapsedMs: elapsed,
        progress,
        levels: generateWaveformLevels(this.waveTick, true),
      });

      if (elapsed >= maxTimeoutMs && onMaxTimeout) {
        onMaxTimeout();
      }
    }, 100);
  }

  private startReadingTimer(
    speech: ActiveAISpeechInfo,
    settings: VoiceSettings,
    gen: number
  ): void {
    const durationMs = Math.max(
      1800,
      Math.min(12000, Math.round(speech.estimatedDurationMs / Math.max(0.7, settings.rate)))
    );
    this.readingTimerRemainingMs = durationMs;
    this.readingTimerLastTick = Date.now();

    this.updateState({
      speechId: speech.speechId,
      seat: speech.seat,
      status: 'playing',
      progress: 0,
      elapsedMs: 0,
      durationMs,
      provider: 'reading_timer',
      voiceLabel: speech.voiceLabel,
      levels: [...IDLE_LEVELS],
    });

    this.resumeReadingTimer(gen);
  }

  private resumeReadingTimer(gen: number): void {
    this.clearProgressTimer();
    this.readingTimerLastTick = Date.now();
    const total = Math.max(1000, this.state.durationMs);

    this.updateState({
      ...this.state,
      status: 'playing',
    });

    this.progressTimer = window.setInterval(() => {
      if (gen !== this.generation || this.state.status !== 'playing') {
        this.clearProgressTimer();
        return;
      }
      const now = Date.now();
      const dt = now - this.readingTimerLastTick;
      this.readingTimerLastTick = now;
      this.readingTimerRemainingMs = Math.max(0, this.readingTimerRemainingMs - dt);
      const elapsedMs = total - this.readingTimerRemainingMs;
      const progress = Math.min(1, elapsedMs / total);

      this.waveTick++;
      this.updateState({
        ...this.state,
        elapsedMs,
        progress,
        levels: this.currentSettings?.enabled
          ? generateWaveformLevels(this.waveTick, true)
          : [...IDLE_LEVELS],
      });

      if (this.readingTimerRemainingMs <= 0) {
        const sid = this.state.speechId;
        if (sid) {
          this.finishPlayback(sid, gen);
        }
      }
    }, 100);
  }

  private finishPlayback(speechId: string, gen: number): void {
    if (gen !== this.generation) return;
    if (this.completedSpeechIds.has(speechId)) return;

    this.completedSpeechIds.add(speechId);
    while (this.completedSpeechIds.size > 200) {
      const oldest = this.completedSpeechIds.values().next().value;
      if (!oldest) break;
      this.completedSpeechIds.delete(oldest);
    }

    const onComplete = this.currentOnComplete;
    this.clearProgressTimer();
    this.cleanupAudioElement();
    this.currentUtterance = null;

    this.updateState({
      ...this.state,
      status: 'completed',
      elapsedMs: this.state.durationMs,
      progress: 1,
      levels: [...IDLE_LEVELS],
    });

    if (onComplete) {
      onComplete(speechId);
    }
  }

  private pickBrowserVoice(
    seat: number,
    settings: VoiceSettings
  ): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return null;
    }
    const all = window.speechSynthesis.getVoices();
    if (all.length === 0) return null;

    if (settings.voiceStyleMode === 'custom_browser' && settings.customBrowserVoiceURI) {
      const matched = all.find((v) => v.voiceURI === settings.customBrowserVoiceURI);
      if (matched) return matched;
    }

    // 1. Strict priority for zh-TW / Taiwan / Meijia voices
    const twVoices = all.filter((v) => {
      const lang = v.lang.toLowerCase();
      const name = v.name.toLowerCase();
      return (
        lang.includes('zh-tw') ||
        lang.includes('zh_tw') ||
        lang.includes('cmn-tw') ||
        name.includes('taiwan') ||
        name.includes('meijia')
      );
    });

    if (twVoices.length > 0) {
      return twVoices[Math.abs(seat) % twVoices.length];
    }

    // 2. Secondary fallback: only if no Taiwan voice is installed on client system
    const otherZh = all.filter((v) => v.lang.toLowerCase().startsWith('zh'));
    if (otherZh.length > 0) {
      return otherZh[Math.abs(seat) % otherZh.length];
    }

    return all[0] ?? null;
  }

  private async playAudioUrlPreview(
    audioUrl: string,
    settings: VoiceSettings,
    gen: number
  ): Promise<void> {
    const audio = new Audio(audioUrl);
    audio.volume = settings.volume;
    audio.playbackRate = settings.rate;
    this.audioEl = audio;
    audio.onended = () => {
      if (gen === this.generation) {
        this.cleanupAudioElement();
      }
    };
    await audio.play();
  }

  private playBrowserUtteranceOnly(
    text: string,
    voiceId: AIVoiceId,
    seat: number,
    settings: VoiceSettings
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const profile = getAIVoiceProfile(voiceId, seat);
    const u = new SpeechSynthesisUtterance(text);
    u.volume = settings.volume;
    u.rate = Math.max(0.65, Math.min(1.65, profile.browserRate * settings.rate));
    u.pitch = profile.browserPitch;
    const voice = this.pickBrowserVoice(seat, settings);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    } else {
      u.lang = 'zh-TW';
    }
    window.speechSynthesis.speak(u);
  }

  private teardownActiveMedia(resetState: boolean): void {
    this.generation++;
    this.clearProgressTimer();
    this.cleanupAudioElement();
    this.currentUtterance = null;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    if (resetState) {
      this.currentSpeech = null;
      this.currentOnComplete = null;
      this.updateState(makeInitialState());
    }
  }

  private cleanupAudioElement(): void {
    if (this.audioEl) {
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      this.audioEl.onloadedmetadata = null;
      try {
        this.audioEl.pause();
        this.audioEl.src = '';
      } catch {
        // ignore
      }
      this.audioEl = null;
    }
  }

  private clearProgressTimer(): void {
    if (this.progressTimer !== null) {
      window.clearInterval(this.progressTimer);
      this.progressTimer = null;
    }
  }

  private updateState(next: VoicePlaybackState): void {
    this.state = next;
    this.listeners.forEach((cb) => cb(this.state));
  }
}

export const voicePlayer = new VoicePlayerController();
