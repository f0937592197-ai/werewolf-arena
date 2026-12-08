import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import {
  AI_VOICE_LIST,
  HOST_VOICE_LIST,
  type AIVoiceProfile,
  type HostVoiceProfile,
  type VoiceSynthesisProfile,
} from '../../shared/voices';

const execFileAsync = promisify(execFile);

export type TtsProvider = 'openai' | 'edge-neural' | 'macos-say' | 'browser-fallback';

export interface TtsSynthesisResult {
  speechId: string;
  audioUrl: string | null;
  provider: TtsProvider;
  mimeType?: string;
}

export interface TtsSynthesisOptions {
  taiwanOnly?: boolean;
  rateMultiplier?: number;
  timeoutMs?: number;
}

interface CachedAudioEntry {
  buffer: Buffer;
  mimeType: string;
  createdAt: number;
}

const MAX_CACHE_ENTRIES = 160;
const EDGE_COOLDOWN_MS = 60_000;
const MIN_AUDIO_BYTES = 1024;

function sanitizeSpeechText(text: string): string {
  return text
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 420);
}

function adjustRateString(baseRate: string, multiplier = 1): string {
  const numeric = Number.parseInt(baseRate.replace('%', ''), 10) || 0;
  const extra = Math.round((multiplier - 1) * 100);
  const total = Math.max(-35, Math.min(50, numeric + extra));
  return `${total >= 0 ? '+' : ''}${total}%`;
}

function adjustMacRate(baseRate: number, multiplier = 1): number {
  const wpm = Math.round(188 * baseRate * multiplier);
  return Math.max(135, Math.min(265, wpm));
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`TTS timeout after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class TtsService {
  private readonly cache = new Map<string, CachedAudioEntry>();
  private edgeCooldownUntil = 0;

  public getCachedAudio(speechId: string): CachedAudioEntry | null {
    const entry = this.cache.get(speechId);
    if (!entry) return null;
    // Refresh LRU order
    this.cache.delete(speechId);
    this.cache.set(speechId, entry);
    return entry;
  }

  public getStatus(): {
    neuralAvailable: boolean;
    macosAvailable: boolean;
    openaiConfigured: boolean;
    aiVoices: AIVoiceProfile[];
    hostVoices: HostVoiceProfile[];
  } {
    return {
      neuralAvailable: Date.now() >= this.edgeCooldownUntil,
      macosAvailable: process.platform === 'darwin',
      openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
      aiVoices: AI_VOICE_LIST,
      hostVoices: HOST_VOICE_LIST,
    };
  }

  public async synthesizeSpeech(
    speechId: string,
    rawText: string,
    aiProfile: VoiceSynthesisProfile | AIVoiceProfile,
    options?: TtsSynthesisOptions
  ): Promise<TtsSynthesisResult> {
    return this.synthesizeProfileAudio(speechId, rawText, aiProfile, options);
  }

  public async synthesizeHostNarration(
    narrationId: string,
    rawText: string,
    hostProfile: VoiceSynthesisProfile | HostVoiceProfile,
    options?: TtsSynthesisOptions
  ): Promise<TtsSynthesisResult> {
    return this.synthesizeProfileAudio(narrationId, rawText, hostProfile, options);
  }

  private async synthesizeProfileAudio(
    audioId: string,
    rawText: string,
    profile: VoiceSynthesisProfile,
    options?: TtsSynthesisOptions
  ): Promise<TtsSynthesisResult> {
    try {
      const text = sanitizeSpeechText(rawText);
      if (!text) {
        return { speechId: audioId, audioUrl: null, provider: 'browser-fallback' };
      }

      const timeoutMs = options?.timeoutMs ?? 4200;

      // Tier 1: Optional OpenAI TTS if explicitly configured
      if (process.env.OPENAI_API_KEY && process.env.TTS_PROVIDER === 'openai') {
        try {
          const buffer = await withTimeout(this.synthesizeWithOpenAI(text, profile), timeoutMs);
          if (buffer.length >= MIN_AUDIO_BYTES) {
            this.putCache(audioId, buffer, 'audio/mpeg');
            return {
              speechId: audioId,
              audioUrl: `/api/tts/${encodeURIComponent(audioId)}`,
              provider: 'openai',
              mimeType: 'audio/mpeg',
            };
          }
        } catch {
          // Fall through to Edge Neural TTS
        }
      }

      // Tier 2: Edge Neural TTS (high-quality zh-TW voices, zero cost, no API key required)
      if (Date.now() >= this.edgeCooldownUntil) {
        try {
          const buffer = await withTimeout(
            this.synthesizeWithEdgeNeural(text, profile, options),
            timeoutMs
          );
          if (buffer.length >= MIN_AUDIO_BYTES) {
            this.putCache(audioId, buffer, 'audio/mpeg');
            return {
              speechId: audioId,
              audioUrl: `/api/tts/${encodeURIComponent(audioId)}`,
              provider: 'edge-neural',
              mimeType: 'audio/mpeg',
            };
          }
        } catch {
          // Avoid repeated hangs if offline / blocked
          this.edgeCooldownUntil = Date.now() + EDGE_COOLDOWN_MS;
        }
      }

      // Tier 3: Offline macOS native `say` fallback (strictly darwin only)
      if (process.platform === 'darwin') {
        try {
          const buffer = await withTimeout(
            this.synthesizeWithMacSay(text, profile, options?.rateMultiplier),
            timeoutMs
          );
          if (buffer.length >= MIN_AUDIO_BYTES) {
            this.putCache(audioId, buffer, 'audio/mp4');
            return {
              speechId: audioId,
              audioUrl: `/api/tts/${encodeURIComponent(audioId)}`,
              provider: 'macos-say',
              mimeType: 'audio/mp4',
            };
          }
        } catch {
          // Fall through to client Web SpeechSynthesis fallback
        }
      }

      // Tier 4: Browser Web SpeechSynthesis fallback
      return {
        speechId: audioId,
        audioUrl: null,
        provider: 'browser-fallback',
      };
    } catch {
      return {
        speechId: audioId,
        audioUrl: null,
        provider: 'browser-fallback',
      };
    }
  }

  private putCache(audioId: string, buffer: Buffer, mimeType: string): void {
    if (this.cache.has(audioId)) {
      this.cache.delete(audioId);
    }
    this.cache.set(audioId, {
      buffer,
      mimeType,
      createdAt: Date.now(),
    });
    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (!oldestKey) break;
      this.cache.delete(oldestKey);
    }
  }

  private async synthesizeWithOpenAI(
    text: string,
    profile: VoiceSynthesisProfile
  ): Promise<Buffer> {
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'tts-1',
        voice: profile.openaiVoice,
        input: text,
        response_format: 'mp3',
      }),
    });
    if (!res.ok) {
      throw new Error(`OpenAI TTS HTTP ${res.status}`);
    }
    const arr = await res.arrayBuffer();
    return Buffer.from(arr);
  }

  private async synthesizeWithEdgeNeural(
    text: string,
    profile: VoiceSynthesisProfile,
    options?: { taiwanOnly?: boolean; rateMultiplier?: number }
  ): Promise<Buffer> {
    const tts = new MsEdgeTTS({
      connectionTimeoutMs: 3200,
      synthesisTimeoutMs: 4000,
    });
    try {
      // Prioritize zh-TW voices strictly; never allow zh-CN fallback
      let voiceName = options?.taiwanOnly ? profile.taiwanVoice : profile.neuralVoice;
      if (!voiceName || voiceName.startsWith('zh-CN')) {
        voiceName = profile.taiwanVoice || 'zh-TW-YunJheNeural';
      }
      await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);

      const rate = adjustRateString(profile.neuralRate, options?.rateMultiplier ?? 1);
      const { audioStream } = tts.toStream(text, {
        rate,
        pitch: profile.neuralPitch,
      });

      return await new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        audioStream.on('data', (chunk: Buffer) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        });
        audioStream.on('end', () => {
          try {
            tts.close();
          } catch {
            // ignore
          }
          resolve(Buffer.concat(chunks));
        });
        audioStream.on('error', (err) => {
          try {
            tts.close();
          } catch {
            // ignore
          }
          reject(err);
        });
      });
    } catch (err) {
      try {
        tts.close();
      } catch {
        // ignore
      }
      throw err;
    }
  }

  private async synthesizeWithMacSay(
    text: string,
    profile: VoiceSynthesisProfile,
    rateMultiplier = 1
  ): Promise<Buffer> {
    if (process.platform !== 'darwin') {
      throw new Error('macOS say is only supported on darwin platform');
    }
    const macVoice = profile.macosVoice === 'Meijia' || profile.macosVoice === 'Sinji' ? profile.macosVoice : 'Meijia';
    const tmpPath = path.join(
      os.tmpdir(),
      `werewolf-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.m4a`
    );
    try {
      const wpm = adjustMacRate(profile.browserRate, rateMultiplier);
      await execFileAsync(
        '/usr/bin/say',
        ['-v', macVoice, '-r', String(wpm), '-o', tmpPath, '--data-format=aac', text],
        { timeout: 3800 }
      );
      return await fs.readFile(tmpPath);
    } finally {
      await fs.unlink(tmpPath).catch(() => undefined);
    }
  }
}

export const ttsService = new TtsService();
