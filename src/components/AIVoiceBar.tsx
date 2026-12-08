import React from 'react';
import {
  Volume2,
  VolumeX,
  Pause,
  Play,
  SkipForward,
  RotateCcw,
  Sparkles,
  EyeOff,
  Mic,
} from 'lucide-react';
import type { ActiveAISpeechInfo } from '@shared/types';
import { getAIVoiceProfile } from '@shared/voices';
import type { VoicePlaybackState } from '@/audio/voicePlayer';
import type { VoiceSettings } from '@/audio/voiceSettings';
import { PlayerAvatar } from './RoleArtwork';

interface AIVoiceBarProps {
  activeSpeech: ActiveAISpeechInfo | null | undefined;
  playback: VoicePlaybackState;
  voiceSettings: VoiceSettings;
  avatarId: number;
  canSkip: boolean;
  onPauseToggle: () => void;
  onSkip: () => void;
  onReplay: () => void;
  onUnlockOrPlay: () => void;
  onToggleVoiceEnabled: () => void;
  onToggleShowText: () => void;
}

export const AIVoiceBar: React.FC<AIVoiceBarProps> = ({
  activeSpeech,
  playback,
  voiceSettings,
  avatarId,
  canSkip,
  onPauseToggle,
  onSkip,
  onReplay,
  onUnlockOrPlay,
  onToggleVoiceEnabled,
  onToggleShowText,
}) => {
  if (!activeSpeech) return null;

  const isThinking = activeSpeech.status === 'thinking';
  const isPaused = activeSpeech.status === 'paused' || playback.status === 'paused';
  const isAutoplayBlocked = playback.status === 'autoplay_blocked';
  const isWaitingManual = playback.status === 'waiting_manual';

  const progressPct = isThinking
    ? 0
    : Math.round(Math.min(1, Math.max(0, playback.progress)) * 100);

  const remainingSec = isThinking
    ? Math.max(1, Math.ceil(activeSpeech.estimatedDurationMs / 1000))
    : Math.max(
        0,
        Math.ceil(((playback.durationMs || activeSpeech.estimatedDurationMs) - playback.elapsedMs) / 1000)
      );

  return (
    <div className="gothic-panel shimmer-gold-border rounded-2xl p-3.5 sm:p-4 space-y-3 border border-amber-500/40 bg-gradient-to-r from-[#1a1330]/95 via-[#130e24]/95 to-[#1c1125]/95">
      {/* Top Row: Avatar, Speaker Identity, Voice Style, Equalizer & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`relative rounded-full shrink-0 ${
              !isThinking && !isPaused ? 'voice-avatar-glow' : ''
            }`}
          >
            <PlayerAvatar avatarId={avatarId} size={44} />
          </div>

          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full bg-amber-400 text-[#08070d] text-[11px] font-extrabold">
                {activeSpeech.seat}號
              </span>
              <span className="text-sm font-bold text-slate-100 truncate">
                {activeSpeech.playerName}
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/35 text-[10px] font-medium text-violet-200">
                <Mic className="w-2.5 h-2.5" />
                {activeSpeech.voiceLabel || getAIVoiceProfile(activeSpeech.voiceId, activeSpeech.seat).label}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  isThinking
                    ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                    : isPaused
                      ? 'bg-slate-700/70 border-slate-500 text-slate-200'
                      : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                }`}
              >
                {isThinking
                  ? '思考整理發言中...'
                  : isPaused
                    ? '語音已暫停'
                    : isAutoplayBlocked
                      ? '需點擊開啟音效'
                      : isWaitingManual
                        ? '等待手動播放'
                        : 'AI 語音發言中'}
              </span>
            </div>

            {/* Live Equalizer Bars + Timer */}
            <div className="flex items-center gap-2.5 pt-0.5">
              <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
                {playback.levels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-100 ${
                      isThinking || isPaused || !voiceSettings.enabled
                        ? 'bg-slate-600'
                        : 'bg-gradient-to-t from-amber-500 to-amber-200'
                    }`}
                    style={{
                      height: `${
                        isThinking
                          ? 25
                          : isPaused
                            ? 20
                            : Math.round(Math.max(0.2, lvl) * 100)
                      }%`,
                    }}
                  />
                ))}
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {isThinking
                  ? '組織邏輯中'
                  : `${progressPct}% · 剩餘約 ${remainingSec}s`}
              </span>
              {playback.provider && !isThinking && (
                <span className="hidden sm:inline text-[10px] text-slate-500">
                  {playback.provider === 'neural'
                    ? '真人神經語音'
                    : playback.provider === 'browser'
                      ? '本地語音引擎'
                      : '閱讀節奏模式'}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Playback Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(isAutoplayBlocked || isWaitingManual) && !isThinking && (
            <button
              type="button"
              onClick={onUnlockOrPlay}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08070d] text-xs font-bold shadow animate-pulse"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {isAutoplayBlocked ? '啟用並播放語音' : '播放語音'}
            </button>
          )}

          {!isThinking && !isAutoplayBlocked && !isWaitingManual && (
            <button
              type="button"
              onClick={onPauseToggle}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-100"
              title={isPaused ? '繼續播放語音' : '暫停語音'}
            >
              {isPaused ? (
                <>
                  <Play className="w-3.5 h-3.5 text-emerald-300" />
                  繼續
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5 text-amber-300" />
                  暫停
                </>
              )}
            </button>
          )}

          {!isThinking && voiceSettings.enabled && (
            <button
              type="button"
              onClick={onReplay}
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 hover:text-amber-200"
              title="重聽此段發言"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleVoiceEnabled}
            className={`p-1.5 rounded-xl border transition-colors ${
              voiceSettings.enabled
                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                : 'bg-rose-950/50 border-rose-400/30 text-rose-300 hover:bg-rose-900/50'
            }`}
            title={voiceSettings.enabled ? '關閉 AI 語音朗讀' : '開啟 AI 語音朗讀'}
          >
            {voiceSettings.enabled ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
          </button>

          {!isThinking && canSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-bold text-amber-200"
              title="跳過目前發言，立刻換下一位"
            >
              <SkipForward className="w-3.5 h-3.5" />
              跳過發言
            </button>
          )}
        </div>
      </div>

      {/* Synchronized Speech Text */}
      {!isThinking && activeSpeech.content && (
        <div className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5">
          {voiceSettings.showSpeechText ? (
            <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
              「{activeSpeech.content}」
            </p>
          ) : (
            <button
              type="button"
              onClick={onToggleShowText}
              className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-200"
            >
              <EyeOff className="w-3.5 h-3.5" />
              已設定隱藏發言文字（點擊顯示字幕）
            </button>
          )}
        </div>
      )}

      {isThinking && (
        <div className="rounded-xl bg-black/35 border border-white/5 px-3.5 py-2 flex items-center gap-2 text-xs text-slate-400">
          <Sparkles className="w-3.5 h-3.5 text-amber-300 animate-spin" />
          {activeSpeech.seat} 號玩家正在結合場上發言與票型整理語句...
        </div>
      )}

      {/* Voice Progress Bar */}
      <div className="h-1.5 w-full rounded-full bg-black/60 overflow-hidden">
        <div
          className={`h-full transition-all duration-150 rounded-full ${
            isThinking
              ? 'w-1/3 bg-sky-400/70 animate-pulse'
              : isPaused
                ? 'bg-slate-400'
                : 'bg-gradient-to-r from-amber-600 via-amber-400 to-yellow-200'
          }`}
          style={!isThinking ? { width: `${Math.max(4, progressPct)}%` } : undefined}
        />
      </div>
    </div>
  );
};
