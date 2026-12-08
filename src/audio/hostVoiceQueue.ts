import type { HostNarrationCue, HostVoiceId } from '@shared/types';
import { estimateSpeechDurationMs, getHostVoiceProfile } from '@shared/voices';
import type { HostVoiceSettings } from './hostSettings';
import { voicePlayer } from './voicePlayer';

export type HostPlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'waiting_manual'
  | 'autoplay_blocked'
  | 'completed';

export type ActiveHostProvider = 'neural' | 'browser' | 'reading_timer' | null;

export interface HostPlaybackState {
  narrationId: string | null;
  status: HostPlaybackStatus;
  progress: number;
  elapsedMs: number;
  durationMs: number;
  provider: ActiveHostProvider;
  levels: number[];
  canReplayLast: boolean;
}

interface QueuedHostCue {
  cue: HostNarrationCue;
  settings: HostVoiceSettings;
  onComplete: (narrationId: string) => void;
}

const IDLE_LEVELS = [0.18, 0.22, 0.18, 0.22, 0.18, 0.22, 0.18, 0.18];

function makeInitialState(canReplayLast = false): HostPlaybackState {
  return {
    narrationId: null,
    status: 'idle',
    progress: 0,
    elapsedMs: 0,
    durationMs: 0,
    provider: null,
    levels: [...IDLE_LEVELS],
    canReplayLast,
  };
}

function generateWaveformLevels(phase: number, active: boolean): number[] {
  if (!active) return [...IDLE_LEVELS];
  return Array.from({ length: 8 }, (_, idx) => {
    const wave =
      Math.abs(Math.sin(phase * 0.21 + idx * 0.78)) * 0.62 +
      Math.abs(Math.cos(phase * 0.15 - idx * 0.45)) * 0.28;
    return Number(Math.min(1, Math.max(0.18, wave + 0.12)).toFixed(2));
  });
}

class HostVoiceQueueController {
  private state: HostPlaybackState = makeInitialState(false);
  private listeners = new Set<(state: HostPlaybackState) => void>();
  private completedNarrationIds = new Set<string>();
  private pendingQueue: QueuedHostCue[] = [];
  private activeCueId: string | null = null;
  private lastPlayedCue: HostNarrationCue | null = null;
  private generation = 0;

  private audioEl: HTMLAudioElement | null = null;
  private progressTimer: number | null = null;
  private readingTimerRemainingMs = 0;
  private readingTimerLastTick = 0;
  private currentCue: HostNarrationCue | null = null;
  private currentSettings: HostVoiceSettings | null = null;
  private currentOnComplete: ((narrationId: string) => void) | null = null;
  private isReplayOnly = false;
  private waveTick = 0;

  private currentUtterance: SpeechSynthesisUtterance | null = null;
  private browserStartedAt = 0;
  private browserEstimatedMs = 2600;

  constructor() {
    voicePlayer.setBeforePreviewHook(() => {
      this.stop();
    });
  }

  public subscribe(listener: (state: HostPlaybackState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): HostPlaybackState {
    return this.state;
  }

  public getLastPlayedCue(): HostNarrationCue | null {
    return this.lastPlayedCue;
  }

  public enqueueAndPlay(
    cue: HostNarrationCue,
    settings: HostVoiceSettings,
    onComplete: (narrationId: string) => void
  ): void {
    // Strict deduplication: the same narrationId must never play twice
    if (this.completedNarrationIds.has(cue.id)) {
      return;
    }
    if (this.activeCueId === cue.id) {
      return;
    }
    if (this.pendingQueue.some((item) => item.cue.id === cue.id)) {
      return;
    }

    if (
      this.activeCueId !== null &&
      this.state.status !== 'idle' &&
      this.state.status !== 'completed'
    ) {
      this.pendingQueue.push({ cue, settings, onComplete });
      return;
    }

    this.startCuePlayback(cue, settings, onComplete, false);
  }

  public replayLast(settings: HostVoiceSettings): void {
    const cue = this.lastPlayedCue;
    if (!cue) return;

    // Ensure AI speech audio does not overlap with Host replay
    voicePlayer.stop();

    const keepExistingCompletion =
      this.activeCueId === cue.id &&
      this.state.status !== 'idle' &&
      this.state.status !== 'completed' &&
      this.currentOnComplete !== null;
    const onComplete = keepExistingCompletion ? this.currentOnComplete! : () => {};

    this.startCuePlayback(
      cue,
      { ...settings, enabled: true, autoPlay: true },
      onComplete,
      !keepExistingCompletion
    );
  }

  public unlockAndPlay(): void {
    if (!this.currentCue || !this.currentSettings) return;
    const cue = this.currentCue;
    const settings = this.currentSettings;
    const onComplete = this.currentOnComplete ?? (() => {});

    voicePlayer.stop();
    this.teardownActiveMedia(false);
    const gen = ++this.generation;
    this.currentOnComplete = onComplete;
    this.startPlaybackCascade(cue, { ...settings, enabled: true, autoPlay: true }, gen);
  }

  public skip(onSkip?: (narrationId: string) => void): void {
    const activeId = this.activeCueId ?? this.state.narrationId;
    if (activeId) {
      this.markCompleted(activeId);
    }

    this.teardownActiveMedia(true);

    if (activeId && onSkip) {
      onSkip(activeId);
    }

    this.drainNextQueuedCue();
  }

  public stop(): void {
    this.pendingQueue = [];
    this.teardownActiveMedia(true);
  }

  public reset(): void {
    this.completedNarrationIds.clear();
    this.lastPlayedCue = null;
    this.stop();
  }

  public updateLiveSettings(settings: HostVoiceSettings): void {
    this.currentSettings = settings;
    if (this.audioEl) {
      this.audioEl.volume = settings.enabled ? settings.volume : 0;
      this.audioEl.playbackRate = settings.rate;
    }
  }

  public async previewHostVoice(
    hostVoiceId: HostVoiceId,
    settings: HostVoiceSettings
  ): Promise<void> {
    const profile = getHostVoiceProfile(hostVoiceId);
    voicePlayer.stop();
    this.pendingQueue = [];
    this.teardownActiveMedia(true);
    const gen = ++this.generation;

    try {
      const res = await fetch('/api/tts/host-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostVoiceId,
          text: profile.sampleText,
          rateMultiplier: settings.rate,
        }),
      });
      if (gen !== this.generation) return;
      if (res.ok) {
        const data = (await res.json()) as { audioUrl?: string | null };
        if (data.audioUrl) {
          await this.playAudioUrlPreview(data.audioUrl, settings, hostVoiceId, profile.sampleText, gen);
          return;
        }
      }
    } catch {
      // Fall back to browser SpeechSynthesis preview
    }

    if (gen !== this.generation) return;
    this.playBrowserUtteranceOnly(profile.sampleText, hostVoiceId, settings);
  }

  // ==========================================================================
  // Internal Queue & Playback Implementations
  // ==========================================================================

  private startCuePlayback(
    cue: HostNarrationCue,
    settings: HostVoiceSettings,
    onComplete: (narrationId: string) => void,
    replayOnly: boolean
  ): void {
    // Coordinate with AI voicePlayer: stop any stale AI speech before Host speaks
    voicePlayer.stop();

    this.teardownActiveMedia(false);
    const gen = ++this.generation;
    this.activeCueId = cue.id;
    this.currentCue = cue;
    this.currentSettings = settings;
    this.currentOnComplete = onComplete;
    this.isReplayOnly = replayOnly;
    this.lastPlayedCue = cue;

    if (!settings.enabled) {
      if (!settings.showSubtitles) {
        this.finishPlayback(cue.id, gen);
        return;
      }
      const mutedDuration = Math.min(
        2600,
        Math.max(900, Math.round(cue.estimatedDurationMs * 0.45))
      );
      this.startReadingTimer(cue, settings, gen, mutedDuration);
      return;
    }

    if (!settings.autoPlay && !replayOnly) {
      this.updateState({
        narrationId: cue.id,
        status: 'waiting_manual',
        progress: 0,
        elapsedMs: 0,
        durationMs: Math.round(cue.estimatedDurationMs / settings.rate),
        provider: null,
        levels: [...IDLE_LEVELS],
        canReplayLast: true,
      });
      return;
    }

    this.startPlaybackCascade(cue, settings, gen);
  }

  private startPlaybackCascade(
    cue: HostNarrationCue,
    settings: HostVoiceSettings,
    gen: number
  ): void {
    if (cue.audioUrl) {
      this.playNeuralAudio(cue, cue.audioUrl, settings, gen);
      return;
    }
    this.playWithBrowserSpeech(cue, settings, gen);
  }

  private playNeuralAudio(
    cue: HostNarrationCue,
    audioUrl: string,
    settings: HostVoiceSettings,
    gen: number
  ): void {
    const audio = new Audio(audioUrl);
    audio.volume = settings.volume;
    audio.playbackRate = settings.rate;
    this.audioEl = audio;

    const estDuration = Math.round(cue.estimatedDurationMs / settings.rate);
    this.updateState({
      narrationId: cue.id,
      status: 'loading',
      progress: 0,
      elapsedMs: 0,
      durationMs: estDuration,
      provider: 'neural',
      levels: [...IDLE_LEVELS],
      canReplayLast: this.lastPlayedCue !== null,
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
      this.playWithBrowserSpeech(cue, settings, gen);
    };

    audio.onended = () => {
      if (settled || gen !== this.generation) return;
      clearLoadTimer();
      if (Number.isFinite(audio.duration) && audio.duration < 0.25 && estDuration >= 1200) {
        fallbackToBrowser();
        return;
      }
      settled = true;
      this.finishPlayback(cue.id, gen);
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
            narrationId: cue.id,
            status: 'autoplay_blocked',
            progress: 0,
            elapsedMs: 0,
            durationMs: estDuration,
            provider: 'neural',
            levels: [...IDLE_LEVELS],
            canReplayLast: this.lastPlayedCue !== null,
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
    cue: HostNarrationCue,
    settings: HostVoiceSettings,
    gen: number
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.startReadingTimer(cue, settings, gen);
      return;
    }

    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }

    const profile = getHostVoiceProfile(settings.hostVoiceId);
    const effectiveRate = Number(
      Math.max(0.65, Math.min(1.65, profile.browserRate * settings.rate)).toFixed(2)
    );
    const estDuration = estimateSpeechDurationMs(cue.text, effectiveRate);

    const utterance = new SpeechSynthesisUtterance(cue.text);
    utterance.lang = 'zh-TW';
    utterance.volume = settings.volume;
    utterance.rate = effectiveRate;
    utterance.pitch = profile.browserPitch;

    const chosenVoice = this.pickHostBrowserVoice();
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    }

    this.currentUtterance = utterance;
    this.browserEstimatedMs = estDuration;
    this.browserStartedAt = Date.now();

    let settled = false;
    const finishOrFallback = () => {
      if (settled || gen !== this.generation) return;
      settled = true;
      this.currentUtterance = null;
      this.finishPlayback(cue.id, gen);
    };

    utterance.onend = () => {
      if (settled || gen !== this.generation) return;
      const elapsed = Date.now() - this.browserStartedAt;
      // Guard against headless/silent SpeechSynthesis engines that drop utterances instantly
      if (elapsed < Math.min(1000, estDuration * 0.25) && estDuration >= 1500) {
        settled = true;
        this.currentUtterance = null;
        this.clearProgressTimer();
        this.readingTimerRemainingMs = Math.max(1200, estDuration - elapsed);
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
      this.startReadingTimer(cue, settings, gen);
    };

    this.updateState({
      narrationId: cue.id,
      status: 'playing',
      progress: 0,
      elapsedMs: 0,
      durationMs: estDuration,
      provider: 'browser',
      levels: generateWaveformLevels(0, true),
      canReplayLast: this.lastPlayedCue !== null,
    });

    this.startBrowserProgressTracker(gen, () => finishOrFallback());

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      if (!settled && gen === this.generation) {
        settled = true;
        this.startReadingTimer(cue, settings, gen);
      }
    }
  }

  private startBrowserProgressTracker(gen: number, onMaxTimeout: () => void): void {
    this.clearProgressTimer();
    const maxTimeoutMs = this.browserEstimatedMs + 5000;
    this.progressTimer = window.setInterval(() => {
      if (gen !== this.generation || this.state.status !== 'playing') {
        this.clearProgressTimer();
        return;
      }
      this.waveTick++;
      const elapsed = Date.now() - this.browserStartedAt;
      const progress = Math.min(0.98, elapsed / Math.max(1000, this.browserEstimatedMs));

      this.updateState({
        ...this.state,
        elapsedMs: elapsed,
        progress,
        levels: generateWaveformLevels(this.waveTick, true),
      });

      if (elapsed >= maxTimeoutMs) {
        onMaxTimeout();
      }
    }, 100);
  }

  private startReadingTimer(
    cue: HostNarrationCue,
    settings: HostVoiceSettings,
    gen: number,
    overrideDurationMs?: number
  ): void {
    const durationMs =
      overrideDurationMs ??
      Math.max(
        1500,
        Math.min(10000, Math.round(cue.estimatedDurationMs / Math.max(0.7, settings.rate)))
      );
    this.readingTimerRemainingMs = durationMs;
    this.readingTimerLastTick = Date.now();

    this.updateState({
      narrationId: cue.id,
      status: 'playing',
      progress: 0,
      elapsedMs: 0,
      durationMs,
      provider: 'reading_timer',
      levels: [...IDLE_LEVELS],
      canReplayLast: this.lastPlayedCue !== null,
    });

    this.resumeReadingTimer(gen);
  }

  private resumeReadingTimer(gen: number): void {
    this.clearProgressTimer();
    this.readingTimerLastTick = Date.now();
    const total = Math.max(800, this.state.durationMs);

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
        const nid = this.activeCueId ?? this.state.narrationId;
        if (nid) {
          this.finishPlayback(nid, gen);
        }
      }
    }, 100);
  }

  private finishPlayback(narrationId: string, gen: number): void {
    if (gen !== this.generation) return;

    const wasReplayOnly = this.isReplayOnly;
    if (!wasReplayOnly && this.completedNarrationIds.has(narrationId)) return;

    if (!wasReplayOnly) {
      this.markCompleted(narrationId);
    }

    const onComplete = this.currentOnComplete;
    this.activeCueId = null;
    this.currentCue = null;
    this.currentOnComplete = null;
    this.isReplayOnly = false;
    this.clearProgressTimer();
    this.cleanupAudioElement();
    this.currentUtterance = null;

    this.updateState({
      ...this.state,
      status: 'completed',
      elapsedMs: this.state.durationMs,
      progress: 1,
      levels: [...IDLE_LEVELS],
      canReplayLast: this.lastPlayedCue !== null,
    });

    if (!wasReplayOnly && onComplete) {
      onComplete(narrationId);
    }

    this.drainNextQueuedCue();
  }

  private drainNextQueuedCue(): void {
    while (this.pendingQueue.length > 0) {
      const next = this.pendingQueue.shift()!;
      if (this.completedNarrationIds.has(next.cue.id)) {
        continue;
      }
      const effectiveSettings = this.currentSettings ?? next.settings;
      this.startCuePlayback(next.cue, effectiveSettings, next.onComplete, false);
      break;
    }
  }

  private markCompleted(narrationId: string): void {
    this.completedNarrationIds.add(narrationId);
    while (this.completedNarrationIds.size > 300) {
      const oldest = this.completedNarrationIds.values().next().value;
      if (!oldest) break;
      this.completedNarrationIds.delete(oldest);
    }
  }

  private pickHostBrowserVoice(): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return null;
    }
    const all = window.speechSynthesis.getVoices();
    // 1. Strict priority for zh-TW / Taiwan / Meijia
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
    if (tw.length > 0) return tw[0];

    // 2. Fall back to other Chinese voices only if no Taiwan voice exists
    const zh = all.filter((v) => v.lang.toLowerCase().startsWith('zh'));
    return zh[0] ?? all[0] ?? null;
  }

  private async playAudioUrlPreview(
    audioUrl: string,
    settings: HostVoiceSettings,
    hostVoiceId: HostVoiceId,
    fallbackText: string,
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
    audio.onerror = () => {
      if (gen === this.generation) {
        this.cleanupAudioElement();
        this.playBrowserUtteranceOnly(fallbackText, hostVoiceId, settings);
      }
    };
    try {
      await audio.play();
    } catch {
      if (gen === this.generation) {
        this.cleanupAudioElement();
        this.playBrowserUtteranceOnly(fallbackText, hostVoiceId, settings);
      }
    }
  }

  private playBrowserUtteranceOnly(
    text: string,
    hostVoiceId: HostVoiceId,
    settings: HostVoiceSettings
  ): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    const profile = getHostVoiceProfile(hostVoiceId);
    const u = new SpeechSynthesisUtterance(text);
    u.volume = settings.volume;
    u.rate = Math.max(0.65, Math.min(1.65, profile.browserRate * settings.rate));
    u.pitch = profile.browserPitch;
    const voice = this.pickHostBrowserVoice();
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
      this.activeCueId = null;
      this.currentCue = null;
      this.currentOnComplete = null;
      this.isReplayOnly = false;
      this.updateState(makeInitialState(this.lastPlayedCue !== null));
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

  private updateState(next: HostPlaybackState): void {
    this.state = {
      ...next,
      canReplayLast: this.lastPlayedCue !== null,
    };
    this.listeners.forEach((cb) => cb(this.state));
  }
}

export const hostVoicePlayer = new HostVoiceQueueController();
