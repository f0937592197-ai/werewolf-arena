import React, { useEffect, useMemo, useState } from 'react';
import { Moon, Sun, FastForward, Users, Eye, Sparkles } from 'lucide-react';
import type {
  ClientGameState,
  DeathSkillPayload,
  NightActionPayload,
} from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { getBoardConfig } from '@shared/boards';
import { PHASE_LABELS } from '@/utils/gameLabels';
import type { VoicePlaybackState } from '@/audio/voicePlayer';
import type { VoiceSettings } from '@/audio/voiceSettings';
import type { HostVoiceSettings } from '@/audio/hostSettings';
import type { HostPlaybackState } from '@/audio/hostVoiceQueue';
import { PlayerSeat, type SeatVoiceState } from './PlayerSeat';
import { VotingPanel } from './VotingPanel';
import { SidePanel } from './SidePanel';
import { ActionBar } from './ActionBar';
import { AIVoiceBar } from './AIVoiceBar';
import { HostNarrationBanner } from './HostNarrationBanner';
import { RoleEmblem } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface GameArenaProps {
  gameState: ClientGameState;
  isHost: boolean;
  isSoloAI: boolean;
  voiceSettings: VoiceSettings;
  voicePlayback: VoicePlaybackState;
  onVoicePauseToggle: () => void;
  onVoiceSkip: () => void;
  onVoiceReplay: () => void;
  onVoiceUnlockOrPlay: () => void;
  onToggleVoiceEnabled: () => void;
  onToggleShowSpeechText: () => void;
  hostSettings: HostVoiceSettings;
  hostPlayback: HostPlaybackState;
  onHostReplayLast: () => void;
  onHostSkip: () => void;
  onHostUnlockOrPlay: () => void;
  onToggleHostEnabled: () => void;
  onToggleHostSubtitles: () => void;
  onNightAction: (payload: NightActionPayload) => Promise<void>;
  onSendWolfChat: (content: string) => Promise<void>;
  onSheriffSignup: (join: boolean) => Promise<void>;
  onSheriffWithdraw: () => Promise<void>;
  onSpeak: (content: string, endTurn?: boolean) => Promise<void>;
  onEndSpeech: () => Promise<void>;
  onVote: (targetSeat: number | null) => Promise<void>;
  onDeathSkill: (payload: DeathSkillPayload) => Promise<void>;
  onWhiteWolfDestruct: (targetSeat: number) => Promise<void>;
  onKnightDuel: (targetSeat: number) => Promise<void>;
  onToggleFastWatch: (enabled: boolean) => void;
  onOpenRoleModal: () => void;
  onOpenThiefModal: () => void;
}

// Desktop elliptical coordinates (% around center table) for seats 1..10
const DESKTOP_SEAT_POSITIONS: Record<number, { left: string; top: string }> = {
  1: { left: '50%', top: '12%' },
  2: { left: '75%', top: '20%' },
  3: { left: '87%', top: '39%' },
  4: { left: '87%', top: '61%' },
  5: { left: '75%', top: '80%' },
  6: { left: '50%', top: '88%' },
  7: { left: '25%', top: '80%' },
  8: { left: '13%', top: '61%' },
  9: { left: '13%', top: '39%' },
  10: { left: '25%', top: '20%' },
};

export const GameArena: React.FC<GameArenaProps> = ({
  gameState,
  isHost,
  isSoloAI,
  voiceSettings,
  voicePlayback,
  onVoicePauseToggle,
  onVoiceSkip,
  onVoiceReplay,
  onVoiceUnlockOrPlay,
  onToggleVoiceEnabled,
  onToggleShowSpeechText,
  hostSettings,
  hostPlayback,
  onHostReplayLast,
  onHostSkip,
  onHostUnlockOrPlay,
  onToggleHostEnabled,
  onToggleHostSubtitles,
  onNightAction,
  onSendWolfChat,
  onSheriffSignup,
  onSheriffWithdraw,
  onSpeak,
  onEndSpeech,
  onVote,
  onDeathSkill,
  onWhiteWolfDestruct,
  onKnightDuel,
  onToggleFastWatch,
  onOpenRoleModal,
  onOpenThiefModal,
}) => {
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const [fastWatch, setFastWatch] = useState(false);

  // Clear selected seat on phase changes
  useEffect(() => {
    setSelectedSeat(null);
  }, [gameState.phase, gameState.day]);

  const priv = gameState.privateInfo;
  const mySeat = priv?.mySeat ?? 0;
  const myPlayer = gameState.players.find((p) => p.seat === mySeat);
  const isMeAlive = myPlayer?.isAlive ?? false;
  const myRoleDef = priv ? getRoleDef(priv.myRole) : null;
  const board = getBoardConfig(gameState.boardId);
  const phaseMeta = PHASE_LABELS[gameState.phase];
  const aliveCount = gameState.players.filter((p) => p.isAlive).length;

  // Latest speech preview or event for center altar
  const latestSpeech = gameState.speeches[gameState.speeches.length - 1];
  const latestEvent = gameState.events[gameState.events.length - 1];

  // Determine which seats are currently selectable
  const canSelectTarget = useMemo(() => {
    if (!priv) return false;
    const p = gameState.phase;
    if (p === 'NIGHT_WOLF' && priv.myCamp === 'wolf' && isMeAlive && !gameState.myNightActionSubmitted)
      return true;
    if (
      p === 'NIGHT_WOLF_BEAUTY' &&
      priv.myRole === 'wolf_beauty' &&
      isMeAlive &&
      !gameState.myNightActionSubmitted
    )
      return true;
    if (p === 'NIGHT_SEER' && priv.myRole === 'seer' && isMeAlive && !gameState.myNightActionSubmitted)
      return true;
    if (
      p === 'NIGHT_WITCH' &&
      priv.myRole === 'witch' &&
      isMeAlive &&
      !gameState.myNightActionSubmitted &&
      priv.witchState?.hasPoison
    )
      return true;
    if (p === 'NIGHT_GUARD' && priv.myRole === 'guard' && isMeAlive && !gameState.myNightActionSubmitted)
      return true;
    if ((p === 'DAY_VOTE' || p === 'DAY_PK_VOTE') && isMeAlive && myPlayer?.canVote && !gameState.myVoteSubmitted) {
      if (p === 'DAY_PK_VOTE') {
        const hasNonPkVoters = gameState.players.some(
          (pl) => pl.isAlive && pl.canVote && !gameState.pkCandidates.includes(pl.seat)
        );
        if (hasNonPkVoters && gameState.pkCandidates.includes(mySeat)) return false;
      }
      return true;
    }
    if ((p === 'SHERIFF_VOTE' || p === 'SHERIFF_PK_VOTE') && isMeAlive && !gameState.myVoteSubmitted) {
      const candidates = p === 'SHERIFF_PK_VOTE' ? gameState.pkCandidates : gameState.sheriffCandidates;
      if (candidates.includes(mySeat) && candidates.length < aliveCount) return false;
      return true;
    }
    if (
      (p === 'NIGHT_DEATH_SKILL' || p === 'DAY_DEATH_SKILL' || p === 'SHERIFF_HANDOVER') &&
      priv.canUseSkill
    )
      return true;
    if (
      (p === 'DAY_SPEECH' || p === 'SHERIFF_SPEECH' || p === 'SHERIFF_PK_SPEECH') &&
      isMeAlive &&
      (priv.whiteWolfDestructAvailable || (p === 'DAY_SPEECH' && priv.knightDuelAvailable))
    )
      return true;

    return false;
  }, [
    priv,
    gameState.phase,
    gameState.players,
    gameState.pkCandidates,
    gameState.sheriffCandidates,
    isMeAlive,
    mySeat,
    aliveCount,
    myPlayer?.canVote,
    gameState.myNightActionSubmitted,
    gameState.myVoteSubmitted,
  ]);

  const isSeatSelectable = (seat: number, seatAlive: boolean): boolean => {
    if (!canSelectTarget || !seatAlive) return false;
    const p = gameState.phase;
    if (
      (p === 'SHERIFF_VOTE' || p === 'SHERIFF_PK_VOTE') &&
      !(p === 'SHERIFF_PK_VOTE' ? gameState.pkCandidates : gameState.sheriffCandidates).includes(seat)
    ) {
      return false;
    }
    if (p === 'DAY_PK_VOTE' && !gameState.pkCandidates.includes(seat)) {
      return false;
    }
    if (
      (p === 'NIGHT_SEER' ||
        p === 'NIGHT_WOLF_BEAUTY' ||
        p === 'NIGHT_WITCH' ||
        p === 'SHERIFF_HANDOVER' ||
        p === 'NIGHT_DEATH_SKILL' ||
        p === 'DAY_DEATH_SKILL' ||
        p === 'DAY_SPEECH' ||
        p === 'SHERIFF_SPEECH' ||
        p === 'SHERIFF_PK_SPEECH') &&
      seat === mySeat
    ) {
      return false;
    }
    return true;
  };

  const renderSeatCard = (player: ClientGameState['players'][number]) => {
    const wolfMate = priv?.wolfTeammates?.find((w) => w.seat === player.seat);
    const seerCheck = priv?.seerChecks?.find((c) => c.targetSeat === player.seat);
    const isSheriffPhase =
      gameState.phase === 'SHERIFF_SIGNUP' ||
      gameState.phase === 'SHERIFF_SPEECH' ||
      gameState.phase === 'SHERIFF_VOTE' ||
      gameState.phase === 'SHERIFF_PK_SPEECH' ||
      gameState.phase === 'SHERIFF_PK_VOTE';

    const activeSpeech = gameState.activeSpeech;
    let seatVoiceState: SeatVoiceState | null = null;
    if (activeSpeech && activeSpeech.seat === player.seat) {
      seatVoiceState = {
        status:
          activeSpeech.status === 'thinking'
            ? 'thinking'
            : activeSpeech.status === 'paused' || voicePlayback.status === 'paused'
              ? 'paused'
              : 'playing',
        progress:
          voicePlayback.speechId === activeSpeech.speechId ? voicePlayback.progress : 0,
        voiceLabel: activeSpeech.voiceLabel,
        levels:
          voicePlayback.speechId === activeSpeech.speechId
            ? voicePlayback.levels
            : undefined,
      };
    }

    let seatVoteStatus: 'voted' | 'pending' | null = null;
    if (gameState.votingState?.isVotingPhase) {
      if (gameState.votingState.votedSeats?.includes(player.seat)) {
        seatVoteStatus = 'voted';
      } else if (gameState.votingState.pendingSeats?.includes(player.seat)) {
        seatVoteStatus = 'pending';
      }
    }

    const liveVoteCount = gameState.votingState?.liveTally?.[player.seat];

    return (
      <PlayerSeat
        key={player.seat}
        player={player}
        isMe={player.seat === mySeat}
        isSpeaking={gameState.currentSpeakerSeat === player.seat}
        isSelectable={isSeatSelectable(player.seat, player.isAlive)}
        isSelected={selectedSeat === player.seat}
        isSheriffCandidate={
          isSheriffPhase &&
          gameState.sheriffCandidates.includes(player.seat) &&
          !gameState.sheriffWithdrawn.includes(player.seat)
        }
        wolfTeammateRole={wolfMate?.role ?? null}
        seerCheckCamp={seerCheck?.camp ?? null}
        voteCount={liveVoteCount}
        voteStatus={seatVoteStatus}
        voiceState={seatVoiceState}
        onSelect={(s) => {
          soundEngine.playClick();
          setSelectedSeat((prev) => (prev === s ? null : s));
        }}
      />
    );
  };

  return (
    <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 space-y-4">
      {/* Top Status Strip */}
      <div className="gothic-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-4">
          {/* Day Counter */}
          <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-black/40 border border-amber-500/30">
            {phaseMeta?.isNight ? (
              <Moon className="w-4 h-4 text-violet-300" />
            ) : (
              <Sun className="w-4 h-4 text-amber-300" />
            )}
            <span className="text-xs sm:text-sm font-serif font-bold text-amber-200">
              第 {gameState.day} {phaseMeta?.isNight ? '夜' : '天'}
            </span>
          </div>

          {/* Current Phase Badge */}
          <span
            className={`px-3 py-1 rounded-xl text-xs font-bold border ${
              phaseMeta?.isNight
                ? 'bg-violet-950/70 border-violet-400/40 text-violet-200'
                : 'bg-amber-500/20 border-amber-400/45 text-amber-200'
            }`}
          >
            {phaseMeta?.label ?? gameState.phase}
          </span>

          {/* Alive Count */}
          <span className="flex items-center gap-1.5 text-xs text-slate-300">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            存活 {aliveCount}/10
          </span>

          {/* Board Name & Room Code */}
          <span className="hidden md:inline text-xs text-slate-400">
            {board.name} · 房號{' '}
            <span className="font-mono text-amber-300">{gameState.roomCode}</span>
          </span>
        </div>

        {/* Right Controls: My Role Pill, FastWatch */}
        <div className="flex flex-wrap items-center gap-2.5">
          {myRoleDef && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playCardFlip();
                onOpenRoleModal();
              }}
              className="flex items-center gap-2 px-3 py-1 rounded-xl bg-white/5 hover:bg-white/10 border border-amber-400/35 text-xs transition-colors"
              title="點擊查看我的底牌詳情"
            >
              <RoleEmblem roleId={myRoleDef.id} size={22} />
              <span className="text-slate-300">我的底牌：</span>
              <span className="font-bold text-amber-300">{myRoleDef.name}</span>
              <Eye className="w-3.5 h-3.5 text-slate-400" />
            </button>
          )}

          {/* Fast-Watch Toggle when human is dead */}
          {!isMeAlive && gameState.phase !== 'GAME_OVER' && (
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                const next = !fastWatch;
                setFastWatch(next);
                onToggleFastWatch(next);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                fastWatch
                  ? 'bg-amber-500 text-[#08070d] border-amber-300'
                  : 'bg-white/5 text-slate-300 border-white/15 hover:border-amber-400/40'
              }`}
            >
              <FastForward className="w-3.5 h-3.5" />
              {fastWatch ? '加速觀戰中' : '加速觀戰'}
            </button>
          )}
        </div>
      </div>

      {/* Prominent Host Narration Broadcast Panel */}
      <HostNarrationBanner
        activeNarration={gameState.activeHostNarration}
        narrationHistory={gameState.hostNarrationHistory}
        hostSettings={hostSettings}
        hostPlayback={hostPlayback}
        canSkip={
          isSoloAI ||
          isHost ||
          gameState.players.filter((p) => !p.isAI && p.isConnected).length <= 1
        }
        onReplayLast={onHostReplayLast}
        onSkip={onHostSkip}
        onUnlockOrPlay={onHostUnlockOrPlay}
        onToggleEnabled={onToggleHostEnabled}
        onToggleSubtitles={onToggleHostSubtitles}
      />

      {/* Private Host Whisper Pill (ONLY visible to the authorized night role, e.g. Witch) */}
      {gameState.privateHostCue && (
        <div className="rounded-2xl px-4 py-3 bg-gradient-to-r from-fuchsia-950/85 via-violet-950/85 to-[#160f28]/95 border border-fuchsia-400/50 shadow-[0_0_24px_rgba(192,132,252,0.2)] flex items-start sm:items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-fuchsia-500/20 border border-fuchsia-400/40 flex items-center justify-center shrink-0">
            <Eye className="w-4 h-4 text-fuchsia-300" />
          </div>
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full bg-fuchsia-500/25 border border-fuchsia-300/40 text-[10px] font-bold text-fuchsia-200">
                法官密語提示 · 僅你可見
              </span>
              <span className="text-[11px] text-fuchsia-300/80">
                第 {gameState.privateHostCue.day} 夜 ·{' '}
                {PHASE_LABELS[gameState.privateHostCue.phase]?.label ?? gameState.privateHostCue.phase}
              </span>
            </div>
            <p className="text-xs sm:text-sm font-medium text-fuchsia-100 leading-relaxed">
              {gameState.privateHostCue.text}
            </p>
          </div>
        </div>
      )}

      {/* Main Arena + SidePanel Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Center Table */}
        <div className="lg:col-span-8 space-y-4">
          {/* Active / Recent Settlement Voting Status Panel */}
          <VotingPanel
            votingState={gameState.votingState}
            players={gameState.players}
            mySeat={mySeat}
          />

          {/* Desktop Elliptical Ring (lg+) */}
          <div className="hidden lg:block relative w-full h-[680px] gothic-panel rounded-[36px] overflow-visible">
            {/* Clipped Decorative Table Rings & Radial Glow */}
            <div className="absolute inset-0 rounded-[36px] overflow-hidden moonlit-radial pointer-events-none">
              <div className="absolute inset-[13%] rounded-[999px] border border-amber-500/20 bg-gradient-to-b from-[#161029]/75 to-[#0b0816]/85 shadow-[inset_0_0_80px_rgba(0,0,0,0.8)]" />
              <div className="absolute inset-[15%] rounded-[999px] border border-dashed border-amber-500/15" />
            </div>

            {/* Central Altar */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[310px] text-center space-y-3 z-10 pointer-events-none">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/35 text-[11px] font-semibold text-amber-200">
                <Sparkles className="w-3 h-3" />
                {phaseMeta?.label}
              </div>

              <h2 className="text-base font-serif font-bold text-slate-100 leading-snug px-2">
                {gameState.phasePrompt}
              </h2>

              {selectedSeat && (
                <div className="inline-block px-3 py-1 rounded-lg bg-rose-950/80 border border-rose-400/50 text-xs font-bold text-rose-200">
                  已鎖定目標：{selectedSeat} 號玩家
                </div>
              )}

              {/* Latest Speech or Night Event Bubble */}
              {gameState.currentSpeakerSeat && latestSpeech && latestSpeech.seat === gameState.currentSpeakerSeat ? (
                <div className="p-3 rounded-2xl bg-black/60 border border-amber-500/30 text-left space-y-1 backdrop-blur-md">
                  <div className="text-[11px] font-bold text-amber-300">
                    {latestSpeech.seat} 號 · {latestSpeech.playerName}
                  </div>
                  <p className="text-xs text-slate-200 line-clamp-3 leading-relaxed">
                    {voiceSettings.showSpeechText
                      ? `「${latestSpeech.content}」`
                      : '（正在語音發言，已隱藏字幕）'}
                  </p>
                </div>
              ) : latestEvent ? (
                <div className="p-2.5 rounded-xl bg-black/45 border border-white/10 text-xs text-slate-300 line-clamp-2">
                  {latestEvent.text}
                </div>
              ) : null}
            </div>

            {/* 10 Elliptical Seats */}
            {gameState.players.map((player) => {
              const pos = DESKTOP_SEAT_POSITIONS[player.seat] ?? { left: '50%', top: '50%' };
              return (
                <div
                  key={player.seat}
                  className="absolute -translate-x-1/2 -translate-y-1/2 w-[148px] xl:w-[164px] z-20"
                  style={{ left: pos.left, top: pos.top }}
                >
                  {renderSeatCard(player)}
                </div>
              );
            })}
          </div>

          {/* Mobile / Tablet Responsive Altar + 2-Column 5+5 Grid */}
          <div className="lg:hidden space-y-3">
            <div className="gothic-panel rounded-2xl p-4 text-center space-y-2">
              <div className="text-[11px] font-semibold text-amber-300">{phaseMeta?.label}</div>
              <div className="text-sm font-serif font-bold text-slate-100">
                {gameState.phasePrompt}
              </div>
              {latestSpeech && (
                <div className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-left text-xs text-slate-300">
                  <span className="text-amber-300 font-bold">{latestSpeech.seat}號：</span>
                  {latestSpeech.content}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {gameState.players.map((player) => renderSeatCard(player))}
            </div>
          </div>

          {/* Live AI Voice Broadcast Strip */}
          {gameState.activeSpeech && (
            <AIVoiceBar
              activeSpeech={gameState.activeSpeech}
              playback={voicePlayback}
              voiceSettings={voiceSettings}
              avatarId={
                gameState.players.find((p) => p.seat === gameState.activeSpeech?.seat)?.avatarId ??
                1
              }
              canSkip={
                isSoloAI ||
                isHost ||
                gameState.players.filter((p) => !p.isAI && p.isConnected).length <= 1
              }
              onPauseToggle={onVoicePauseToggle}
              onSkip={onVoiceSkip}
              onReplay={onVoiceReplay}
              onUnlockOrPlay={onVoiceUnlockOrPlay}
              onToggleVoiceEnabled={onToggleVoiceEnabled}
              onToggleShowText={onToggleShowSpeechText}
            />
          )}

          {/* Context-Sensitive Action Bar */}
          <ActionBar
            gameState={gameState}
            selectedSeat={selectedSeat}
            onClearSelection={() => setSelectedSeat(null)}
            onNightAction={onNightAction}
            onSendWolfChat={onSendWolfChat}
            onSheriffSignup={onSheriffSignup}
            onSheriffWithdraw={onSheriffWithdraw}
            onSpeak={onSpeak}
            onEndSpeech={onEndSpeech}
            onVote={onVote}
            onDeathSkill={onDeathSkill}
            onWhiteWolfDestruct={onWhiteWolfDestruct}
            onKnightDuel={onKnightDuel}
            onOpenThiefModal={onOpenThiefModal}
          />
        </div>

        {/* Right SidePanel */}
        <div className="lg:col-span-4">
          <SidePanel gameState={gameState} />
        </div>
      </div>
    </div>
  );
};
