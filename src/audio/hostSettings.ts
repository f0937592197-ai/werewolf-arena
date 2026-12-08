import type { HostVoiceId } from '@shared/types';
import { HOST_VOICE_PROFILES } from '@shared/voices';

export interface HostVoiceSettings {
  enabled: boolean;
  volume: number; // 0..1
  rate: number; // 0.75..1.45
  hostVoiceId: HostVoiceId;
  autoPlay: boolean;
  showSubtitles: boolean;
}

const HOST_SETTINGS_KEY = 'werewolf_arena_host_settings';

export const DEFAULT_HOST_SETTINGS: HostVoiceSettings = {
  enabled: true,
  volume: 0.95,
  rate: 1.0,
  hostVoiceId: 'host_classic_taiwan',
  autoPlay: true,
  showSubtitles: true,
};

function isValidHostVoiceId(value: unknown): value is HostVoiceId {
  return typeof value === 'string' && value in HOST_VOICE_PROFILES;
}

export function loadHostSettings(): HostVoiceSettings {
  try {
    const raw = localStorage.getItem(HOST_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_HOST_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<HostVoiceSettings>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_HOST_SETTINGS.enabled,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_HOST_SETTINGS.volume,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.75, Math.min(1.45, parsed.rate))
          : DEFAULT_HOST_SETTINGS.rate,
      hostVoiceId: isValidHostVoiceId(parsed.hostVoiceId)
        ? parsed.hostVoiceId
        : DEFAULT_HOST_SETTINGS.hostVoiceId,
      autoPlay:
        typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : DEFAULT_HOST_SETTINGS.autoPlay,
      showSubtitles:
        typeof parsed.showSubtitles === 'boolean'
          ? parsed.showSubtitles
          : DEFAULT_HOST_SETTINGS.showSubtitles,
    };
  } catch {
    return { ...DEFAULT_HOST_SETTINGS };
  }
}

export function saveHostSettings(settings: HostVoiceSettings): void {
  try {
    localStorage.setItem(HOST_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage restrictions
  }
}
