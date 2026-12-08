import type {
  AIView,
  PlayerPrivateContext,
  PublicGameContext,
  RoleId,
  SpeechClaim,
  SpeechMessage,
  StructuredGameHistory,
  TeamPrivateContext,
  VoteRoundRecord,
} from '../../shared/types';
import { getPriorSpeechesToday } from '../engine/GameHistoryLog';
import { isWolfRole } from '../engine/RoleEngine';
import type { AIMemory, AIMemorySnapshot } from './AIMemory';

/**
 * Pre-speech context summarizing recent game action before this player speaks:
 * prior speakers today, recent voting rounds, consistency between claims and votes,
 * and public death or skill events.
 */
export interface SpeechPreContext {
  todayPriorSpeeches: SpeechMessage[];
  priorSpeakerViews: Array<{
    seat: number;
    playerName: string;
    content: string;
    claimedRole?: RoleId;
    accusedSeats: number[];
    defendedSeats: number[];
    voteIntent?: number;
  }>;
  recentVotes: VoteRoundRecord[];
  claimsConsistency: Record<number, { consistent: boolean; note: string }>;
  publicDeathsToday: { seat: number; cause: string }[];
  publicSkillsToday: string[];
}

/**
 * Strict 4-layer reasoning context consumed by AutonomousReasoner,
 * AutonomousStrategy, and AutonomousDialogueEngine.
 *
 * Layer 1: publicState (only public game information + structured history)
 * Layer 2: playerPrivate (only this AI player's legal private role info)
 * Layer 3: teamPrivate (wolf teammates & wolf chat for wolves ONLY; strictly null otherwise)
 * Layer 4: memory (this AI's own evolving hypotheses, belief shifts, and past utterances)
 * Pre-context: preContext (chronological pre-speech context from prior speakers today)
 */
export interface AIReasoningContext {
  publicState: PublicGameContext;
  playerPrivate: PlayerPrivateContext;
  teamPrivate: TeamPrivateContext | null;
  memory: AIMemorySnapshot;
  preContext: SpeechPreContext;
}

export function cloneStructuredGameHistory(
  history?: StructuredGameHistory
): StructuredGameHistory {
  const speechesBySeat: Record<number, SpeechMessage[]> = {};
  const claimsBySeat: Record<
    number,
    { day: number; phase: import('../../shared/types').GamePhase; claim: SpeechClaim }[]
  > = {};
  const votesBySeat: Record<
    number,
    { day: number; phase: VoteRoundRecord['phase']; targetSeat: number | null }[]
  > = {};

  for (let s = 1; s <= 10; s++) {
    speechesBySeat[s] = [];
    claimsBySeat[s] = [];
    votesBySeat[s] = [];
  }

  if (!history) {
    return {
      entries: [],
      speechesBySeat,
      claimsBySeat,
      votesBySeat,
      publicDeaths: [],
    };
  }

  for (let s = 1; s <= 10; s++) {
    if (history.speechesBySeat && history.speechesBySeat[s]) {
      speechesBySeat[s] = history.speechesBySeat[s].map((sp) => ({
        ...sp,
        claim: sp.claim ? { ...sp.claim } : undefined,
      }));
    }
    if (history.claimsBySeat && history.claimsBySeat[s]) {
      claimsBySeat[s] = history.claimsBySeat[s].map((cl) => ({
        day: cl.day,
        phase: cl.phase,
        claim: { ...cl.claim },
      }));
    }
    if (history.votesBySeat && history.votesBySeat[s]) {
      votesBySeat[s] = history.votesBySeat[s].map((v) => ({ ...v }));
    }
  }

  return {
    entries: (history.entries || []).map((e) => ({
      ...e,
      targetSeats: e.targetSeats ? [...e.targetSeats] : undefined,
      speech: e.speech
        ? {
            ...e.speech,
            claim: e.speech.claim ? { ...e.speech.claim } : undefined,
          }
        : undefined,
      voteRound: e.voteRound
        ? {
            ...e.voteRound,
            votes: { ...e.voteRound.votes },
            tally: { ...e.voteRound.tally },
            tiedSeats: e.voteRound.tiedSeats ? [...e.voteRound.tiedSeats] : undefined,
          }
        : undefined,
      death: e.death ? { ...e.death } : undefined,
    })),
    speechesBySeat,
    claimsBySeat,
    votesBySeat,
    publicDeaths: (history.publicDeaths || []).map((d) => ({ ...d })),
  };
}

function clonePublicState(publicState: PublicGameContext): PublicGameContext {
  return {
    gameId: publicState.gameId,
    boardId: publicState.boardId,
    rules: { ...publicState.rules },
    phase: publicState.phase,
    day: publicState.day,
    players: publicState.players.map((p) => ({ ...p })),
    sheriffSeat: publicState.sheriffSeat,
    sheriffCandidates: [...publicState.sheriffCandidates],
    sheriffWithdrawn: [...publicState.sheriffWithdrawn],
    sheriffBadgeDestroyed: publicState.sheriffBadgeDestroyed,
    currentSpeakerSeat: publicState.currentSpeakerSeat,
    pkCandidates: [...publicState.pkCandidates],
    speeches: publicState.speeches.map((s) => ({
      ...s,
      claim: s.claim
        ? {
            ...s.claim,
            accusedSeats: s.claim.accusedSeats ? [...s.claim.accusedSeats] : undefined,
            defendedSeats: s.claim.defendedSeats ? [...s.claim.defendedSeats] : undefined,
          }
        : undefined,
    })),
    events: publicState.events.map((e) => ({
      ...e,
      involvedSeats: e.involvedSeats ? [...e.involvedSeats] : undefined,
    })),
    voteHistory: publicState.voteHistory.map((v) => ({
      ...v,
      votes: { ...v.votes },
      tally: { ...v.tally },
      tiedSeats: v.tiedSeats ? [...v.tiedSeats] : undefined,
    })),
    deathHistory: publicState.deathHistory.map((d) => ({ ...d })),
    history: cloneStructuredGameHistory(publicState.history),
  };
}

function clonePlayerPrivate(playerPrivate: PlayerPrivateContext): PlayerPrivateContext {
  return {
    mySeat: playerPrivate.mySeat,
    myRole: playerPrivate.myRole,
    myCamp: playerPrivate.myCamp,
    ...(playerPrivate.seerChecks
      ? { seerChecks: playerPrivate.seerChecks.map((c) => ({ ...c })) }
      : {}),
    ...(playerPrivate.witchState ? { witchState: { ...playerPrivate.witchState } } : {}),
    ...(playerPrivate.guardState ? { guardState: { ...playerPrivate.guardState } } : {}),
    ...(playerPrivate.wolfBeautyState
      ? { wolfBeautyState: { ...playerPrivate.wolfBeautyState } }
      : {}),
    ...(playerPrivate.thiefOptions !== undefined
      ? {
          thiefOptions: playerPrivate.thiefOptions
            ? ([...playerPrivate.thiefOptions] as [
                typeof playerPrivate.thiefOptions[0],
                typeof playerPrivate.thiefOptions[1],
              ])
            : null,
        }
      : {}),
    ...(playerPrivate.canUseSkill !== undefined
      ? { canUseSkill: playerPrivate.canUseSkill ? { ...playerPrivate.canUseSkill } : null }
      : {}),
    ...(playerPrivate.knightDuelAvailable !== undefined
      ? { knightDuelAvailable: playerPrivate.knightDuelAvailable }
      : {}),
    ...(playerPrivate.whiteWolfDestructAvailable !== undefined
      ? { whiteWolfDestructAvailable: playerPrivate.whiteWolfDestructAvailable }
      : {}),
  };
}

function cloneTeamPrivate(teamPrivate: TeamPrivateContext): TeamPrivateContext {
  return {
    wolfTeammates: teamPrivate.wolfTeammates.map((tm) => ({ ...tm })),
    wolfChat: teamPrivate.wolfChat.map((m) => ({ ...m })),
  };
}

/**
 * Builds chronological pre-speech context for the speaker.
 */
function buildPreContext(
  publicState: PublicGameContext,
  history: StructuredGameHistory
): SpeechPreContext {
  const currentSpeaker = publicState.currentSpeakerSeat ?? undefined;
  const todayPriorSpeeches = getPriorSpeechesToday(history, publicState.day, currentSpeaker);

  const priorSpeakerViews = todayPriorSpeeches.map((s) => ({
    seat: s.seat,
    playerName: s.playerName,
    content: s.content,
    claimedRole: s.claim?.claimedRole,
    accusedSeats: s.claim?.accusedSeats ? [...s.claim.accusedSeats] : [],
    defendedSeats: s.claim?.defendedSeats ? [...s.claim.defendedSeats] : [],
    voteIntent: s.claim?.voteIntent,
  }));

  const recentVotes = publicState.voteHistory.slice(-2).map((v) => ({
    ...v,
    votes: { ...v.votes },
    tally: { ...v.tally },
  }));

  const claimsConsistency: Record<number, { consistent: boolean; note: string }> = {};
  for (let seat = 1; seat <= 10; seat++) {
    const claims = history.claimsBySeat[seat] ?? [];
    const votes = history.votesBySeat[seat] ?? [];
    let consistent = true;
    let note = '言行尚稱一致';

    if (claims.length > 0 && votes.length > 0) {
      const lastClaim = claims[claims.length - 1];
      const lastVote = votes[votes.length - 1];

      if (lastClaim.claim.voteIntent !== undefined && lastVote.targetSeat !== null) {
        if (lastClaim.claim.voteIntent !== lastVote.targetSeat) {
          consistent = false;
          note = `發言宣告想投 ${lastClaim.claim.voteIntent}號，實際投票投給了 ${lastVote.targetSeat}號`;
        }
      } else if (
        lastClaim.claim.defendedSeats &&
        lastVote.targetSeat !== null &&
        lastClaim.claim.defendedSeats.includes(lastVote.targetSeat)
      ) {
        consistent = false;
        note = `發言保了 ${lastVote.targetSeat}號，實際投票卻投給了他`;
      }
    }
    claimsConsistency[seat] = { consistent, note };
  }

  const publicDeathsToday = publicState.deathHistory
    .filter((d) => d.day === publicState.day)
    .map((d) => ({ seat: d.seat, cause: d.cause }));

  const publicSkillsToday = publicState.events
    .filter((e) => e.isPublic && e.day === publicState.day && e.type === 'skill')
    .map((e) => e.text);

  return {
    todayPriorSpeeches,
    priorSpeakerViews,
    recentVotes,
    claimsConsistency,
    publicDeathsToday,
    publicSkillsToday,
  };
}

/**
 * Verifies strict 4-layer isolation invariants on an AIReasoningContext.
 */
export function assertStrictFourLayerIsolation(ctx: AIReasoningContext): void {
  const wolf = isWolfRole(ctx.playerPrivate.myRole);
  if (!wolf && ctx.teamPrivate !== null) {
    throw new Error(
      `資訊隔離檢查失敗：非狼人角色（${ctx.playerPrivate.myRole}）的 teamPrivate 必須為 null`
    );
  }
  if (!wolf && ctx.memory.privateFacts.wolfTeammates.size > 0) {
    throw new Error(
      `資訊隔離檢查失敗：非狼人角色（${ctx.playerPrivate.myRole}）不可記錄 wolfTeammates`
    );
  }
  if (ctx.publicState.phase !== 'GAME_OVER') {
    for (const ev of ctx.publicState.events) {
      if (!ev.isPublic) {
        throw new Error(`資訊隔離檢查失敗：publicState 包含非公開事件 (${ev.id})`);
      }
    }
  }
}

/**
 * Synchronizes AIMemory from AIView and constructs an isolated 4-layer AIReasoningContext
 * with pre-speech context.
 */
export function buildAIReasoningContext(
  view: AIView,
  memory: AIMemory
): AIReasoningContext {
  const wolf = isWolfRole(view.playerPrivate.myRole);
  if (!wolf && view.teamPrivate !== null) {
    throw new Error(
      `資訊隔離檢查失敗：非狼人角色（${view.playerPrivate.myRole}）的 AIView.teamPrivate 必須為 null`
    );
  }

  memory.syncFromView(view);

  const clonedPublic = clonePublicState(view.publicState);
  const hist = clonedPublic.history;
  const preContext = buildPreContext(clonedPublic, hist);

  const ctx: AIReasoningContext = {
    publicState: clonedPublic,
    playerPrivate: clonePlayerPrivate(view.playerPrivate),
    teamPrivate: wolf && view.teamPrivate ? cloneTeamPrivate(view.teamPrivate) : null,
    memory: memory.getSnapshot(),
    preContext,
  };

  assertStrictFourLayerIsolation(ctx);
  return ctx;
}
