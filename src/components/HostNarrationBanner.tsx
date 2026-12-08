import React from 'react';
import {
  Moon,
  Scale,
  Volume2,
  VolumeX,
  RotateCcw,
  SkipForward,
  Play,
  EyeOff,
  Radio,
} from 'lucide-react';
import type { HostNarrationCue, HostNarrationEventType } from '@shared/types';
import { getHostVoiceProfile } from '@shared/voices';
import type { HostVoiceSettings } from '@/audio/hostSettings';
import type { HostPlaybackState } from '@/audio/hostVoiceQueue';
import { PHASE_LABELS } from '@/utils/gameLabels';

const HOST_EVENT_LABELS: Record<HostNarrationEventType, string> = {
  GAME_STARTED: '序幕啟程',
  THIEF_STARTED: '盜賊登場',
  THIEF_COMPLETED: '盜賊落定',
  NIGHT_STARTED: '夜幕降臨',
  ROLE_ACTION_STARTED: '神狼行動',
  ROLE_ACTION_COMPLETED: '行動結束',
  DAWN_STARTED: '黎明破曉',
  DEATHS_REVEALED: '昨夜死訊',
  SHERIFF_ELECTION_STARTED: '警長競選',
  SHERIFF_SPEECH_STARTED: '警上發言',
  SHERIFF_VOTE_STARTED: '警長投票',
  SHERIFF_RESULT: '警徽歸屬',
  DAY_SPEECH_STARTED: '白天發言',
  PLAYER_SPEECH_STARTED: '玩家麥序',
  SPECIAL_SKILL_TRIGGERED: '特殊技能',
  VOTING_STARTED: '放逐公投',
  VOTING_COMPLETED: '公投結果',
  PLAYER_ELIMINATED: '放逐出局',
  GAME_ENDED: '終局宣告',
};

interface HostNarrationBannerProps {
  activeNarration: HostNarrationCue | null | undefined;
  narrationHistory?: HostNarrationCue[];
  hostSettings: HostVoiceSettings;
  hostPlayback: HostPlaybackState;
  canSkip: boolean;
  onReplayLast: () => void;
  onSkip: () => void;
  onUnlockOrPlay: () => void;
  onToggleEnabled: () => void;
  onToggleSubtitles: () => void;
}

export const HostNarrationBanner: React.FC<HostNarrationBannerProps> = ({
  activeNarration,
  narrationHistory,
  hostSettings,
  hostPlayback,
  canSkip,
  onReplayLast,
  onSkip,
  onUnlockOrPlay,
  onToggleEnabled,
  onToggleSubtitles,
}) => {
  const latestHistoryCue =
    narrationHistory && narrationHistory.length > 0
      ? narrationHistory[narrationHistory.length - 1]
      : null;
  const displayCue = activeNarration ?? latestHistoryCue;

  if (!displayCue) {
    return null;
  }

  const isActive = Boolean(activeNarration);
  const isPlaying = hostPlayback.status === 'playing';
  const isLoading = hostPlayback.status === 'loading';
  const isAutoplayBlocked = hostPlayback.status === 'autoplay_blocked';
  const isWaitingManual = hostPlayback.status === 'waiting_manual';

  const phaseMeta = PHASE_LABELS[displayCue.phase];
  const eventLabel = HOST_EVENT_LABELS[displayCue.eventType] ?? displayCue.eventType;
  const hostVoiceProfile = getHostVoiceProfile(hostSettings.hostVoiceId);

  const isReplayOrActive =
    isPlaying || isLoading || isAutoplayBlocked || isWaitingManual;

  const progressPct = isReplayOrActive
    ? Math.round(Math.min(1, Math.max(0, hostPlayback.progress)) * 100)
    : isActive
      ? 0
      : 100;

  const levels =
    hostPlayback.levels && hostPlayback.levels.length > 0
      ? hostPlayback.levels
      : [0.22, 0.28, 0.2, 0.3, 0.24, 0.28, 0.2, 0.22];

  const canReplay = hostPlayback.canReplayLast || Boolean(displayCue);

  return (
    <div
      className={`gothic-panel rounded-2xl p-3.5 sm:p-4 space-y-2.5 border transition-all ${
        isActive || isPlaying
          ? 'shimmer-gold-border border-amber-400/50 bg-gradient-to-r from-[#1d1534]/95 via-[#130e24]/95 to-[#211328]/95 shadow-[0_0_28px_rgba(212,175,55,0.16)]'
          : 'border-amber-500/25 bg-gradient-to-r from-[#151026]/90 via-[#100c1c]/90 to-[#161022]/90'
      }`}
    >
      {/* Top Row: Host Emblem, Title, Badges, Waveform & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* Host Moon / Scales Emblem */}
          <div
            className={`relative w-11 h-11 rounded-2xl shrink-0 flex items-center justify-center border border-amber-400/45 bg-gradient-to-br from-amber-500/20 via-violet-900/50 to-[#0c0916] ${
              isPlaying ? 'voice-avatar-glow' : ''
            }`}
          >
            <Moon className="w-5 h-5 text-amber-300 -translate-x-1 -translate-y-0.5" />
            <Scale className="w-3.5 h-3.5 text-amber-200 absolute bottom-1.5 right-1.5" />
          </div>

          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-serif font-bold text-amber-200 tracking-wide">
                法官主持播報
              </span>

              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  phaseMeta?.isNight
                    ? 'bg-violet-500/20 border-violet-400/40 text-violet-200'
                    : 'bg-amber-500/20 border-amber-400/45 text-amber-200'
                }`}
              >
                第 {displayCue.day} {phaseMeta?.isNight ? '夜' : '天'} · {phaseMeta?.label ?? displayCue.phase}
              </span>

              <span className="px-2 py-0.5 rounded-full bg-white/5 border border-white/15 text-[10px] font-medium text-slate-300">
                {eventLabel}
              </span>

              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                  !hostSettings.enabled
                    ? 'bg-rose-950/60 border-rose-400/35 text-rose-200'
                    : isAutoplayBlocked
                      ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                      : isWaitingManual
                        ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                        : isPlaying || isLoading
                          ? 'bg-amber-400/20 border-amber-300/60 text-amber-200'
                          : 'bg-slate-800/70 border-white/10 text-slate-400'
                }`}
              >
                <Radio className={`w-2.5 h-2.5 ${isPlaying ? 'animate-pulse text-amber-300' : ''}`} />
                {!hostSettings.enabled
                  ? '主持語音已靜音'
                  : isAutoplayBlocked
                    ? '需點擊開啟音效'
                    : isWaitingManual
                      ? '等待手動播放'
                      : isLoading
                        ? '載入語音中...'
                        : isPlaying
                          ? '播報進行中'
                          : '播報完成'}
              </span>
            </div>

            {/* Golden Waveform + Voice Label + Progress % */}
            <div className="flex items-center gap-2.5">
              <div className="flex items-end gap-0.5 h-4" aria-hidden="true">
                {levels.map((lvl, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-all duration-100 ${
                      isPlaying && hostSettings.enabled
                        ? 'bg-gradient-to-t from-amber-600 via-amber-400 to-yellow-200'
                        : 'bg-slate-600/80'
                    }`}
                    style={{
                      height: `${
                        isPlaying && hostSettings.enabled
                          ? Math.round(Math.max(0.2, lvl) * 100)
                          : 22
                      }%`,
                    }}
                  />
                ))}
              </div>
              <span className="text-[11px] font-mono text-amber-300/90">{progressPct}%</span>
              <span className="hidden sm:inline text-[11px] text-slate-400 truncate">
                {hostVoiceProfile.label}
              </span>
            </div>
          </div>
        </div>

        {/* Host Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(isAutoplayBlocked || isWaitingManual) && hostSettings.enabled && (
            <button
              type="button"
              onClick={onUnlockOrPlay}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08070d] text-xs font-bold shadow animate-pulse"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              {isAutoplayBlocked ? '啟用主持語音' : '播放主持語音'}
            </button>
          )}

          <button
            type="button"
            disabled={!canReplay}
            onClick={onReplayLast}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed border border-white/15 text-xs text-slate-200 hover:text-amber-200 transition-colors"
            title="重播上一句主持播報"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重播上一句</span>
          </button>

          <button
            type="button"
            onClick={onToggleEnabled}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
              hostSettings.enabled
                ? 'bg-amber-500/15 border-amber-400/35 text-amber-200 hover:bg-amber-500/25'
                : 'bg-rose-950/60 border-rose-400/35 text-rose-200 hover:bg-rose-900/60'
            }`}
            title={hostSettings.enabled ? '靜音主持語音' : '開啟主持語音'}
          >
            {hostSettings.enabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">靜音主持語音</span>
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5" />
                <span>開啟主持語音</span>
              </>
            )}
          </button>

          {isActive && canSkip && (
            <button
              type="button"
              onClick={onSkip}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/45 text-xs font-bold text-amber-200 transition-colors"
              title="跳過目前主持播報"
            >
              <SkipForward className="w-3.5 h-3.5" />
              跳過播報
            </button>
          )}
        </div>
      </div>

      {/* Synchronized Subtitle (respecting hostSettings.showSubtitles with click-to-reveal fallback) */}
      <div className="rounded-xl bg-black/45 border border-white/10 px-3.5 py-2.5">
        {hostSettings.showSubtitles ? (
          <p className="text-xs sm:text-sm text-amber-50/95 leading-relaxed font-medium">
            「{displayCue.text}」
          </p>
        ) : (
          <button
            type="button"
            onClick={onToggleSubtitles}
            className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-200 transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5" />
            已設定隱藏主持字幕（點擊顯示播報字幕）
          </button>
        )}
      </div>

      {/* Host Broadcast Progress Bar (0%..100%) */}
      <div className="h-1.5 w-full rounded-full bg-black/60 overflow-hidden">
        <div
          className={`h-full transition-all duration-150 rounded-full ${
            isLoading
              ? 'w-1/3 bg-amber-300/70 animate-pulse'
              : isPlaying && hostSettings.enabled
                ? 'bg-gradient-to-r from-amber-600 via-amber-400 to-yellow-200'
                : 'bg-amber-500/45'
          }`}
          style={!isLoading ? { width: `${progressPct}%` } : undefined}
        />
      </div>
    </div>
  );
};
