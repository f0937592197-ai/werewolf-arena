import React from 'react';
import { Bot, User, Skull, Eye, Check, Mic } from 'lucide-react';
import type { Camp, PublicPlayerView, RoleId } from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { DEATH_CAUSE_LABELS } from '@/utils/gameLabels';
import { PlayerAvatar, SheriffCrest } from './RoleArtwork';

export interface SeatVoiceState {
  status: 'thinking' | 'playing' | 'paused';
  progress: number;
  voiceLabel?: string;
  levels?: number[];
}

interface PlayerSeatProps {
  player: PublicPlayerView;
  isMe: boolean;
  isSpeaking: boolean;
  isSelectable: boolean;
  isSelected: boolean;
  isSheriffCandidate?: boolean;
  wolfTeammateRole?: RoleId | null;
  seerCheckCamp?: Camp | null;
  voteCount?: number;
  voteStatus?: 'voted' | 'pending' | null;
  voiceState?: SeatVoiceState | null;
  onSelect?: (seat: number) => void;
}

export const PlayerSeat: React.FC<PlayerSeatProps> = ({
  player,
  isMe,
  isSpeaking,
  isSelectable,
  isSelected,
  isSheriffCandidate = false,
  wolfTeammateRole = null,
  seerCheckCamp = null,
  voteCount,
  voteStatus = null,
  voiceState = null,
  onSelect,
}) => {
  const deathMeta = player.deathCause ? DEATH_CAUSE_LABELS[player.deathCause] : null;
  const revealedDef = player.revealedRole ? getRoleDef(player.revealedRole) : null;
  const wolfMateDef = wolfTeammateRole ? getRoleDef(wolfTeammateRole) : null;

  return (
    <button
      type="button"
      disabled={!isSelectable}
      onClick={() => isSelectable && onSelect?.(player.seat)}
      className={`group relative w-full text-left rounded-2xl p-2.5 sm:p-3 transition-all duration-200 border ${
        isSelected
          ? 'bg-rose-950/75 border-rose-400 ring-2 ring-rose-400 shadow-[0_0_24px_rgba(244,63,94,0.5)] scale-[1.03]'
          : isSpeaking
            ? 'bg-[#1d1633]/95 border-amber-400 speaking-ring'
            : isMe
              ? 'bg-[#1a1530]/95 border-amber-500/60 shadow-[0_0_16px_rgba(212,175,55,0.2)]'
              : player.isAlive
                ? 'bg-[#120e21]/90 border-white/15'
                : 'bg-[#0b0912]/80 border-white/5 opacity-75'
      } ${
        isSelectable && !isSelected
          ? 'cursor-pointer hover:border-rose-400/80 target-selectable-ring'
          : isSelectable
            ? 'cursor-pointer'
            : 'cursor-default'
      }`}
    >
      {/* Sheriff Crest Top-Right */}
      {player.isSheriff && (
        <div
          className="absolute -top-2.5 -right-2.5 z-10 drop-shadow-[0_0_8px_rgba(212,175,55,0.75)]"
          title="現任警長（1.5票權重）"
        >
          <SheriffCrest size={28} />
        </div>
      )}

      {/* Vote Count Badge */}
      {typeof voteCount === 'number' && voteCount > 0 && (
        <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10 px-2 py-0.5 rounded-full bg-amber-400 text-[#08070d] text-[10px] font-extrabold shadow-md">
          {voteCount} 票
        </div>
      )}

      {/* Speaking Wave Indicator */}
      {isSpeaking && (
        <div
          className={`absolute -top-2.5 left-2 z-10 flex items-center gap-1 px-2 py-0.5 rounded-full text-[#08070d] text-[10px] font-bold shadow ${
            voiceState?.status === 'thinking'
              ? 'bg-sky-300'
              : voiceState?.status === 'paused'
                ? 'bg-slate-300'
                : 'bg-amber-400'
          }`}
        >
          {voiceState?.status === 'playing' && voiceState.levels ? (
            <span className="flex items-end gap-[2px] h-2.5" aria-hidden="true">
              {voiceState.levels.slice(0, 4).map((lvl, idx) => (
                <span
                  key={idx}
                  className="w-[2px] rounded-full bg-[#08070d]"
                  style={{ height: `${Math.round(Math.max(0.25, lvl) * 100)}%` }}
                />
              ))}
            </span>
          ) : (
            <Mic className="w-3 h-3 animate-pulse" />
          )}
          {voiceState?.status === 'thinking'
            ? '思考中'
            : voiceState?.status === 'paused'
              ? '已暫停'
              : voiceState
                ? '語音中'
                : '發言中'}
        </div>
      )}

      {/* Selected Target Checkmark */}
      {isSelected && (
        <div className="absolute bottom-2 right-2 z-10 w-5 h-5 rounded-full bg-rose-500 text-white flex items-center justify-center shadow">
          <Check className="w-3.5 h-3.5 stroke-[3]" />
        </div>
      )}

      {/* Header Row: Seat + Type Badge */}
      <div className="flex items-center justify-between gap-1 mb-1.5">
        <span
          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
            isMe
              ? 'bg-amber-400 text-[#08070d]'
              : 'bg-black/50 text-amber-300 border border-amber-500/25'
          }`}
        >
          {player.seat}號{isMe ? ' · 我' : ''}
        </span>

        <span
          className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md ${
            player.isAI
              ? 'bg-sky-500/15 text-sky-300 border border-sky-400/25'
              : 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/25'
          }`}
        >
          {player.isAI ? <Bot className="w-2.5 h-2.5" /> : <User className="w-2.5 h-2.5" />}
          {player.isAI ? 'AI' : '真人'}
        </span>
      </div>

      {/* Main Row: Avatar + Name & Tags */}
      <div className="flex items-center gap-2.5">
        <div
          className={`relative shrink-0 rounded-full ${
            voiceState?.status === 'playing' ? 'voice-avatar-glow' : ''
          }`}
        >
          <PlayerAvatar avatarId={player.avatarId} size={42} isDead={!player.isAlive} />
          {!player.isAlive && (
            <div className="absolute inset-0 rounded-full bg-black/55 flex items-center justify-center">
              <Skull className="w-4 h-4 text-rose-400" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-0.5">
          <div
            className={`text-xs font-semibold truncate ${
              player.isAlive ? 'text-slate-100' : 'text-slate-400 line-through'
            }`}
          >
            {player.name}
          </div>

          {/* Neutral AI / Human Status Tag */}
          {!player.isConnected && !player.isAI ? (
            <div className="text-[10px] text-rose-400">斷線中</div>
          ) : player.isAI ? (
            <div className="text-[10px] text-slate-400">AI 玩家</div>
          ) : (
            <div className="text-[10px] text-slate-500">連線玩家</div>
          )}
        </div>
      </div>

      {/* Status Pills Row */}
      <div className="mt-2 flex flex-wrap gap-1 min-h-[18px]">
        {/* Death Cause Badge */}
        {!player.isAlive && deathMeta && (
          <span
            className="text-[10px] px-1.5 py-0.5 rounded-md font-medium border"
            style={{
              color: deathMeta.color,
              borderColor: `${deathMeta.color}55`,
              backgroundColor: `${deathMeta.color}1a`,
            }}
            title={deathMeta.label}
          >
            D{player.deathDay ?? '?'} {deathMeta.short}
          </span>
        )}

        {/* Revealed Public Role Pill (Idiot, Knight, WWK, Hunter, BWK, etc.) */}
        {revealedDef && (
          <span
            className="text-[10px] px-1.5 py-0.5 rounded-md font-bold border"
            style={{
              color: revealedDef.color,
              borderColor: `${revealedDef.color}66`,
              backgroundColor: `${revealedDef.color}20`,
            }}
          >
            明牌：{revealedDef.name}
          </span>
        )}

        {/* Wolf Teammate Crimson Fang Badge (ONLY visible to wolves) */}
        {wolfMateDef && !revealedDef && (
          <span
            className="text-[10px] px-1.5 py-0.5 rounded-md font-semibold bg-rose-900/60 border border-rose-500/50 text-rose-200"
            title="狼隊同伴"
          >
            🐺 {wolfMateDef.name}
          </span>
        )}

        {/* Seer Check Mark */}
        {seerCheckCamp && (
          <span
            className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md font-semibold border ${
              seerCheckCamp === 'wolf'
                ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
                : 'bg-sky-500/20 border-sky-400/50 text-sky-200'
            }`}
          >
            <Eye className="w-2.5 h-2.5" />
            {seerCheckCamp === 'wolf' ? '指認狼人' : '認證好人'}
          </span>
        )}

        {/* Voting Phase Status Pill */}
        {voteStatus && (
          <span
            className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md font-semibold border ${
              voteStatus === 'voted'
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                : 'bg-amber-500/20 border-amber-400/40 text-amber-300 animate-pulse'
            }`}
          >
            {voteStatus === 'voted' ? '已投票' : '待投票'}
          </span>
        )}

        {/* Sheriff Candidate Badge */}
        {isSheriffCandidate && player.isAlive && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/40 text-amber-200">
            競選上警
          </span>
        )}

        {/* Cannot Vote (Flipped Idiot) */}
        {player.isAlive && !player.canVote && (
          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-teal-500/15 border border-teal-400/35 text-teal-300">
            失投票權
          </span>
        )}
      </div>

      {/* Hover Selection Cue */}
      {isSelectable && !isSelected && (
        <div className="mt-1 text-[10px] text-rose-300/80 opacity-0 group-hover:opacity-100 transition-opacity">
          點擊選擇 {player.seat} 號為目標
        </div>
      )}

      {/* Inline AI Voice Progress Bar */}
      {voiceState && (
        <div className="mt-1.5 h-1 w-full rounded-full bg-black/55 overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${
              voiceState.status === 'thinking'
                ? 'w-1/3 bg-sky-400 animate-pulse'
                : voiceState.status === 'paused'
                  ? 'bg-slate-400'
                  : 'bg-gradient-to-r from-amber-500 to-yellow-200'
            }`}
            style={
              voiceState.status !== 'thinking'
                ? { width: `${Math.round(Math.min(1, Math.max(0.05, voiceState.progress)) * 100)}%` }
                : undefined
            }
          />
        </div>
      )}
    </button>
  );
};
