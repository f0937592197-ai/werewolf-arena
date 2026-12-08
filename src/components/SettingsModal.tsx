import React, { useEffect, useState } from 'react';
import {
  X,
  Volume2,
  VolumeX,
  User,
  Bot,
  Mic,
  Play,
  Pause,
  SkipForward,
  Subtitles,
  Moon,
  RotateCcw,
} from 'lucide-react';
import type {
  ActiveAISpeechInfo,
  AISpeed,
  AIVoiceId,
  HostNarrationCue,
  HostVoiceId,
  VoiceEngineMode,
  VoiceStyleMode,
} from '@shared/types';
import { AI_VOICE_LIST, HOST_VOICE_LIST } from '@shared/voices';
import { AI_SPEED_LABELS } from '@/utils/gameLabels';
import { soundEngine } from '@/audio/soundEngine';
import type { VoiceSettings } from '@/audio/voiceSettings';
import { voicePlayer, type VoicePlaybackState } from '@/audio/voicePlayer';
import type { HostVoiceSettings } from '@/audio/hostSettings';
import { hostVoicePlayer, type HostPlaybackState } from '@/audio/hostVoiceQueue';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  isMuted: boolean;
  volume: number;
  onToggleMute: () => void;
  onChangeVolume: (val: number) => void;
  playerName: string;
  onChangePlayerName: (name: string) => void;
  defaultAISpeed: AISpeed;
  onChangeDefaultAISpeed: (speed: AISpeed) => void;
  voiceSettings: VoiceSettings;
  onChangeVoiceSettings: (next: VoiceSettings) => void;
  hostSettings: HostVoiceSettings;
  onChangeHostSettings: (next: HostVoiceSettings) => void;
  hostPlayback?: HostPlaybackState;
  activeHostNarration?: HostNarrationCue | null;
  canSkipHostNarration?: boolean;
  onHostReplayLast?: () => void;
  onHostSkip?: () => void;
  activeSpeech?: ActiveAISpeechInfo | null;
  voicePlayback?: VoicePlaybackState;
  canSkipActiveSpeech?: boolean;
  onPauseToggleSpeech?: () => void;
  onSkipActiveSpeech?: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  isMuted,
  volume,
  onToggleMute,
  onChangeVolume,
  playerName,
  onChangePlayerName,
  defaultAISpeed,
  onChangeDefaultAISpeed,
  voiceSettings,
  onChangeVoiceSettings,
  hostSettings,
  onChangeHostSettings,
  hostPlayback,
  activeHostNarration,
  canSkipHostNarration = false,
  onHostReplayLast,
  onHostSkip,
  activeSpeech,
  voicePlayback,
  canSkipActiveSpeech = false,
  onPauseToggleSpeech,
  onSkipActiveSpeech,
}) => {
  const [previewVoiceId, setPreviewVoiceId] = useState<AIVoiceId>('voice_1');
  const [browserVoices, setBrowserVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [hostPreviewBusy, setHostPreviewBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const refreshVoices = () => {
      setBrowserVoices(voicePlayer.getAvailableBrowserVoices());
    };
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      };
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const updateVoice = (patch: Partial<VoiceSettings>) => {
    onChangeVoiceSettings({ ...voiceSettings, ...patch });
  };

  const updateHost = (patch: Partial<HostVoiceSettings>) => {
    onChangeHostSettings({ ...hostSettings, ...patch });
  };

  const isSpeakingNow = Boolean(activeSpeech && activeSpeech.status !== 'thinking');
  const isPausedNow =
    activeSpeech?.status === 'paused' || voicePlayback?.status === 'paused';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="gothic-panel shimmer-gold-border rounded-3xl max-w-xl w-full p-6 space-y-5 max-h-[90vh] overflow-y-auto my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-3">
          <h2 className="text-lg font-serif font-bold text-amber-200">系統與語音主持設定</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg bg-white/5 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Nickname */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
            <User className="w-4 h-4 text-amber-300" />
            預設玩家暱稱
          </label>
          <input
            type="text"
            maxLength={14}
            value={playerName}
            onChange={(e) => onChangePlayerName(e.target.value)}
            placeholder="輸入暱稱"
            className="w-full px-3.5 py-2.5 rounded-xl bg-[#110d20] border border-white/15 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
          />
        </div>

        {/* Host Narration Voice Settings */}
        <div className="space-y-4 p-4 rounded-2xl bg-amber-950/15 border border-amber-400/30">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <Moon className="w-4 h-4 text-amber-300" />
              <span>主持人語音設定</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={hostSettings.enabled}
              aria-label="主持人語音開關"
              onClick={() => updateHost({ enabled: !hostSettings.enabled })}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                hostSettings.enabled ? 'bg-amber-500' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                  hostSettings.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Quick Host Narration Playback Controls */}
          {(hostPlayback?.canReplayLast || activeHostNarration) && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-black/40 border border-amber-400/25">
              <span className="text-xs text-amber-200 font-medium">
                {activeHostNarration ? '目前主持播報進行中' : '快速控制主持播報'}
              </span>
              <div className="flex items-center gap-1.5">
                {onHostReplayLast && (
                  <button
                    type="button"
                    disabled={!hostPlayback?.canReplayLast}
                    onClick={onHostReplayLast}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 text-xs text-slate-100"
                  >
                    <RotateCcw className="w-3 h-3 text-amber-300" />
                    重播上一句
                  </button>
                )}
                {activeHostNarration && canSkipHostNarration && onHostSkip && (
                  <button
                    type="button"
                    onClick={onHostSkip}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs text-amber-200 font-bold"
                  >
                    <SkipForward className="w-3 h-3" />
                    跳過目前播報
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Auto-play & Subtitles Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/30 border border-white/10 cursor-pointer">
              <span className="text-xs text-slate-200">自動播報</span>
              <input
                type="checkbox"
                checked={hostSettings.autoPlay}
                onChange={(e) => updateHost({ autoPlay: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/30 border border-white/10 cursor-pointer">
              <span className="flex items-center gap-1.5 text-xs text-slate-200">
                <Subtitles className="w-3.5 h-3.5 text-amber-300" />
                播報字幕顯示
              </span>
              <input
                type="checkbox"
                checked={hostSettings.showSubtitles}
                onChange={(e) => updateHost({ showSubtitles: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
          </div>

          {/* Host Volume & Speech Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>主持人音量</span>
                <span className="font-mono text-amber-300">
                  {Math.round(hostSettings.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={hostSettings.volume}
                onChange={(e) => updateHost({ volume: parseFloat(e.target.value) })}
                className="w-full gothic-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>主持人語速</span>
                <span className="font-mono text-amber-300">{hostSettings.rate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={hostSettings.rate}
                onChange={(e) => updateHost({ rate: parseFloat(e.target.value) })}
                className="w-full gothic-slider"
              />
            </div>
          </div>

          {/* Host Voice Selection & Preview */}
          <div className="space-y-2 pt-1 border-t border-white/10">
            <div className="text-xs font-semibold text-slate-300">主持人聲線選擇</div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={hostSettings.hostVoiceId}
                onChange={(e) => updateHost({ hostVoiceId: e.target.value as HostVoiceId })}
                className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#110d20] border border-white/15 text-xs text-slate-100"
              >
                {HOST_VOICE_LIST.map((hv) => (
                  <option key={hv.id} value={hv.id}>
                    {hv.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={hostPreviewBusy}
                onClick={async () => {
                  setHostPreviewBusy(true);
                  try {
                    await hostVoicePlayer.previewHostVoice(
                      hostSettings.hostVoiceId,
                      hostSettings
                    );
                  } finally {
                    setHostPreviewBusy(false);
                  }
                }}
                className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-bold text-amber-200 flex items-center gap-1.5"
              >
                <Play className="w-3.5 h-3.5" />
                {hostPreviewBusy ? '生成中...' : '試聽主持人聲線'}
              </button>
            </div>
          </div>
        </div>

        {/* AI Voice System Settings */}
        <div className="space-y-4 p-4 rounded-2xl bg-violet-950/20 border border-violet-400/25">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <Mic className="w-4 h-4 text-amber-300" />
              <span>AI 語音設定</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={voiceSettings.enabled}
              onClick={() => updateVoice({ enabled: !voiceSettings.enabled })}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                voiceSettings.enabled ? 'bg-amber-500' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                  voiceSettings.enabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          {/* Live Playback Controls if AI is currently speaking */}
          {isSpeakingNow && activeSpeech && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-black/40 border border-amber-400/30">
              <span className="text-xs text-amber-200 font-medium">
                目前發言：{activeSpeech.seat} 號 {activeSpeech.playerName}
              </span>
              <div className="flex items-center gap-1.5">
                {onPauseToggleSpeech && (
                  <button
                    type="button"
                    onClick={onPauseToggleSpeech}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-100"
                  >
                    {isPausedNow ? (
                      <>
                        <Play className="w-3 h-3 text-emerald-300" />
                        繼續播放
                      </>
                    ) : (
                      <>
                        <Pause className="w-3 h-3 text-amber-300" />
                        暫停語音
                      </>
                    )}
                  </button>
                )}
                {canSkipActiveSpeech && onSkipActiveSpeech && (
                  <button
                    type="button"
                    onClick={onSkipActiveSpeech}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs text-amber-200 font-bold"
                  >
                    <SkipForward className="w-3 h-3" />
                    跳過發言
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Auto-play & Show Speech Text Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/30 border border-white/10 cursor-pointer">
              <span className="text-xs text-slate-200">自動播放語音</span>
              <input
                type="checkbox"
                checked={voiceSettings.autoPlay}
                onChange={(e) => updateVoice({ autoPlay: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>

            <label className="flex items-center justify-between p-2.5 rounded-xl bg-black/30 border border-white/10 cursor-pointer">
              <span className="flex items-center gap-1.5 text-xs text-slate-200">
                <Subtitles className="w-3.5 h-3.5 text-sky-300" />
                同步顯示發言文字
              </span>
              <input
                type="checkbox"
                checked={voiceSettings.showSpeechText}
                onChange={(e) => updateVoice({ showSpeechText: e.target.checked })}
                className="accent-amber-400 w-4 h-4"
              />
            </label>
          </div>

          {/* Voice Volume & Speech Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>語音音量</span>
                <span className="font-mono text-amber-300">
                  {Math.round(voiceSettings.volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={voiceSettings.volume}
                onChange={(e) => updateVoice({ volume: parseFloat(e.target.value) })}
                className="w-full gothic-slider"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>朗讀語速</span>
                <span className="font-mono text-amber-300">{voiceSettings.rate.toFixed(2)}x</span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.45}
                step={0.05}
                value={voiceSettings.rate}
                onChange={(e) => updateVoice({ rate: parseFloat(e.target.value) })}
                className="w-full gothic-slider"
              />
            </div>
          </div>

          {/* Voice Engine & Style Choice */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">語音引擎模式</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'auto', label: '智慧優先' },
                  { id: 'neural', label: '神經語音優先' },
                  { id: 'browser', label: '瀏覽器語音' },
                ] as { id: VoiceEngineMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateVoice({ voiceEngine: opt.id })}
                  className={`py-1.5 px-2 rounded-xl text-xs border transition-colors ${
                    voiceSettings.voiceEngine === opt.id
                      ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-semibold'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-300">AI 語音聲線配置</div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'diverse', label: '10種自然聲線' },
                  { id: 'taiwan_only', label: '純台灣口音' },
                  { id: 'custom_browser', label: '自訂瀏覽器聲線' },
                ] as { id: VoiceStyleMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => updateVoice({ voiceStyleMode: opt.id })}
                  className={`py-1.5 px-2 rounded-xl text-xs border transition-colors ${
                    voiceSettings.voiceStyleMode === opt.id
                      ? 'bg-violet-500/25 border-violet-400 text-violet-100 font-semibold'
                      : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {voiceSettings.voiceStyleMode === 'custom_browser' && (
              <select
                value={voiceSettings.customBrowserVoiceURI}
                onChange={(e) => updateVoice({ customBrowserVoiceURI: e.target.value })}
                className="w-full px-3 py-2 rounded-xl bg-[#110d20] border border-white/15 text-xs text-slate-100"
              >
                <option value="">自動依座位切換中文聲線</option>
                {browserVoices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Voice Preview */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/10">
            <select
              value={previewVoiceId}
              onChange={(e) => setPreviewVoiceId(e.target.value as AIVoiceId)}
              className="flex-1 min-w-[160px] px-3 py-1.5 rounded-xl bg-[#110d20] border border-white/15 text-xs text-slate-100"
            >
              {AI_VOICE_LIST.map((vp) => (
                <option key={vp.id} value={vp.id}>
                  {vp.label}（{vp.description.slice(0, 14)}...）
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={previewBusy}
              onClick={async () => {
                setPreviewBusy(true);
                try {
                  await voicePlayer.previewVoice(previewVoiceId, voiceSettings);
                } finally {
                  setPreviewBusy(false);
                }
              }}
              className="px-3.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-xs font-bold text-amber-200 flex items-center gap-1.5"
            >
              <Play className="w-3.5 h-3.5" />
              {previewBusy ? '生成中...' : '試聽 AI 聲線'}
            </button>
          </div>
        </div>

        {/* SFX Toggle & Volume */}
        <div className="space-y-3 p-4 rounded-2xl bg-white/[0.03] border border-white/10">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
              {isMuted ? (
                <VolumeX className="w-4 h-4 text-rose-400" />
              ) : (
                <Volume2 className="w-4 h-4 text-amber-300" />
              )}
              <span>Web Audio 遊戲音效</span>
            </div>
            <button
              type="button"
              onClick={onToggleMute}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                !isMuted ? 'bg-amber-500' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                  !isMuted ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>音效音量</span>
              <span className="font-mono text-amber-300">{Math.round(volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
              className="w-full gothic-slider"
            />
          </div>

          <button
            type="button"
            onClick={() => soundEngine.playSheriffFanfare()}
            className="text-xs text-amber-300 hover:text-amber-200 underline underline-offset-4"
          >
            試聽音效（警長號角）
          </button>
        </div>

        {/* AI Speed */}
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
            <Bot className="w-4 h-4 text-sky-300" />
            AI 發言思考與節奏速度
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(['fast', 'normal', 'slow'] as AISpeed[]).map((spd) => (
              <button
                key={spd}
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onChangeDefaultAISpeed(spd);
                }}
                className={`py-2 px-3 rounded-xl text-xs font-medium border transition-colors ${
                  defaultAISpeed === spd
                    ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                    : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                {AI_SPEED_LABELS[spd].label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-400">{AI_SPEED_LABELS[defaultAISpeed].desc}</p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08070d] font-bold text-sm"
        >
          儲存並關閉
        </button>
      </div>
    </div>
  );
};
