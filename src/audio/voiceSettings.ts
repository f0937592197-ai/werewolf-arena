import type { VoiceEngineMode, VoiceStyleMode } from '@shared/types';

export interface VoiceSettings {
  enabled: boolean;
  volume: number; // 0..1
  rate: number; // 0.7..1.5
  autoPlay: boolean;
  showSpeechText: boolean;
  voiceEngine: VoiceEngineMode;
  voiceStyleMode: VoiceStyleMode;
  customBrowserVoiceURI: string;
}

const VOICE_SETTINGS_KEY = 'werewolf_arena_voice_settings';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  enabled: true,
  volume: 0.9,
  rate: 1.0,
  autoPlay: true,
  showSpeechText: true,
  voiceEngine: 'auto',
  voiceStyleMode: 'diverse',
  customBrowserVoiceURI: '',
};

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(VOICE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_VOICE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<VoiceSettings> & { voiceStyleMode?: string };
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_VOICE_SETTINGS.enabled,
      volume:
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : DEFAULT_VOICE_SETTINGS.volume,
      rate:
        typeof parsed.rate === 'number' && Number.isFinite(parsed.rate)
          ? Math.max(0.7, Math.min(1.5, parsed.rate))
          : DEFAULT_VOICE_SETTINGS.rate,
      autoPlay:
        typeof parsed.autoPlay === 'boolean' ? parsed.autoPlay : DEFAULT_VOICE_SETTINGS.autoPlay,
      showSpeechText:
        typeof parsed.showSpeechText === 'boolean'
          ? parsed.showSpeechText
          : DEFAULT_VOICE_SETTINGS.showSpeechText,
      voiceEngine:
        parsed.voiceEngine === 'auto' ||
        parsed.voiceEngine === 'neural' ||
        parsed.voiceEngine === 'browser'
          ? parsed.voiceEngine
          : DEFAULT_VOICE_SETTINGS.voiceEngine,
      voiceStyleMode:
        parsed.voiceStyleMode === 'diverse' ||
        parsed.voiceStyleMode === 'taiwan_only' ||
        parsed.voiceStyleMode === 'custom_browser'
          ? parsed.voiceStyleMode
          : DEFAULT_VOICE_SETTINGS.voiceStyleMode,
      customBrowserVoiceURI:
        typeof parsed.customBrowserVoiceURI === 'string' ? parsed.customBrowserVoiceURI : '',
    };
  } catch {
    return { ...DEFAULT_VOICE_SETTINGS };
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  try {
    localStorage.setItem(VOICE_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage restrictions
  }
}
