import { getRoleDef } from '../../shared/roles';
import type {
  AIView,
  ClientGameState,
  PlayerPrivateContext,
  PrivateHostCue,
  PrivatePlayerInfo,
  PublicGameContext,
  PublicPlayerView,
  RoleId,
  ServerPlayer,
  TeamPrivateContext,
  VoteDisclosureMode,
  VotingStateView,
} from '../../shared/types';
import type { GameState } from './GameEngine';
import { buildStructuredGameHistory } from './GameHistoryLog';
import { canWitchSelfSave, getCamp, isWolfRole } from './RoleEngine';
import { tallySheriffVotes } from './SheriffEngine';
import { resolveDayVotes } from './VotingResolver';

function projectPublicPlayers(players: ServerPlayer[], isGameOver: boolean): PublicPlayerView[] {
  return players.map((p) => {
    const revealedRole = isGameOver ? p.role : p.revealedRole;
    const revealedCamp = revealedRole ? getCamp(revealedRole) : undefined;

    return {
      id: p.id,
      seat: p.seat,
      name: p.name,
      avatarId: p.avatarId,
      isAI: p.isAI,
      voiceId: p.voiceId,
      isConnected: p.isConnected,
      isReady: p.isReady,
      isHost: p.isHost,
      isAlive: p.isAlive,
      deathCause: p.deathCause,
      deathDay: p.deathDay,
      isSheriff: p.isSheriff,
      canVote: p.canVote,
      revealedRole,
      revealedCamp,
    };
  });
}

function buildPlayerPrivateContext(state: GameState, me: ServerPlayer): PlayerPrivateContext {
  const ctx: PlayerPrivateContext = {
    mySeat: me.seat,
    myRole: me.role,
    myCamp: me.camp,
  };

  if (me.role === 'seer') {
    ctx.seerChecks = state.seerChecks.map((c) => ({ ...c }));
  }

  if (me.role === 'witch') {
    const inNightWindow = state.phase === 'NIGHT_WITCH' || state.phase === 'NIGHT_GUARD';
    const tonightVictimSeat =
      state.witchHasAntidote && inNightWindow ? state.currentNightWolfTarget : null;
    const canSaveTonightVictim =
      state.phase === 'NIGHT_WITCH' &&
      state.witchHasAntidote &&
      state.currentNightWolfTarget !== null &&
      (state.currentNightWolfTarget !== me.seat || canWitchSelfSave(state.day, state.rules));

    ctx.witchState = {
      hasAntidote: state.witchHasAntidote,
      hasPoison: state.witchHasPoison,
      tonightVictimSeat,
      canSaveTonightVictim,
    };
  }

  if (me.role === 'guard') {
    ctx.guardState = {
      lastGuardedSeat: state.guardLastGuardedSeat,
    };
  }

  if (me.role === 'wolf_beauty') {
    ctx.wolfBeautyState = {
      lastCharmedSeat: state.wolfBeautyLastCharmedSeat,
    };
  }

  if (
    me.role === 'thief' &&
    state.thiefInfo &&
    state.thiefInfo.thiefSeat === me.seat &&
    state.phase === 'THIEF_SELECTION'
  ) {
    ctx.thiefOptions = [...state.thiefInfo.options] as [RoleId, RoleId];
  } else {
    ctx.thiefOptions = null;
  }

  if (state.pendingSkill && state.pendingSkill.seat === me.seat) {
    ctx.canUseSkill = { ...state.pendingSkill };
  } else {
    ctx.canUseSkill = null;
  }

  if (me.role === 'knight') {
    ctx.knightDuelAvailable =
      me.isAlive &&
      !me.hasUsedKnightDuel &&
      state.rules.knightCanDuel &&
      state.phase === 'DAY_SPEECH';
  }

  if (me.role === 'white_wolf_king') {
    ctx.whiteWolfDestructAvailable =
      me.isAlive &&
      state.rules.whiteWolfKingSelfDestruct &&
      (state.phase === 'DAY_SPEECH' ||
        state.phase === 'SHERIFF_SPEECH' ||
        state.phase === 'SHERIFF_PK_SPEECH');
  }

  return ctx;
}

function buildTeamPrivateContext(state: GameState, me: ServerPlayer): TeamPrivateContext | null {
  if (!isWolfRole(me.role)) {
    return null;
  }

  return {
    wolfTeammates: state.players
      .filter((p) => p.seat !== me.seat && isWolfRole(p.role))
      .map((p) => ({ seat: p.seat, role: p.role })),
    wolfChat: state.wolfChat.map((m) => ({ ...m })),
  };
}

function buildPrivateInfo(state: GameState, me: ServerPlayer): PrivatePlayerInfo {
  const playerPrivate = buildPlayerPrivateContext(state, me);
  const teamPrivate = buildTeamPrivateContext(state, me);

  const info: PrivatePlayerInfo = {
    ...playerPrivate,
  };

  if (teamPrivate) {
    info.wolfTeammates = teamPrivate.wolfTeammates;
  }

  return info;
}

function buildPrivateHostCue(state: GameState, me: ServerPlayer | null): PrivateHostCue | null {
  if (!me || !me.isAlive) {
    return null;
  }

  let text: string | null = null;

  switch (state.phase) {
    case 'THIEF_SELECTION': {
      if (me.role === 'thief' && state.thiefInfo && state.thiefInfo.thiefSeat === me.seat) {
        const [opt0, opt1] = state.thiefInfo.options;
        text = `盜賊請睜眼。你的兩張底牌為【${getRoleDef(opt0).name}】與【${getRoleDef(opt1).name}】，請選擇其中一張作為本局身分。`;
      }
      break;
    }

    case 'NIGHT_WOLF': {
      if (isWolfRole(me.role)) {
        text = '狼人請睜眼，請與同伴確認彼此身分並選擇今晚襲擊目標。';
      }
      break;
    }

    case 'NIGHT_WOLF_BEAUTY': {
      if (me.role === 'wolf_beauty') {
        text = '狼美人請睜眼，請選擇今晚要魅惑的存活玩家（不可連續兩晚魅惑同一人）。';
      }
      break;
    }

    case 'NIGHT_SEER': {
      if (me.role === 'seer') {
        text = '預言家請睜眼，請選擇今晚要查驗的存活玩家。';
      }
      break;
    }

    case 'NIGHT_WITCH': {
      if (me.role === 'witch') {
        if (state.witchHasAntidote) {
          if (state.currentNightWolfTarget !== null) {
            text = `女巫請睜眼。今晚被狼人襲擊的是 ${state.currentNightWolfTarget} 號玩家，你要使用解藥嗎？或要使用毒藥？`;
          } else {
            text = '女巫請睜眼。今晚無人倒牌，是否要使用毒藥？';
          }
        } else {
          text = '女巫請睜眼。你的解藥已使用完畢，今晚是否要使用毒藥？';
        }
      }
      break;
    }

    case 'NIGHT_GUARD': {
      if (me.role === 'guard') {
        text = '守衛請睜眼，請選擇今晚要守護的玩家（不可連續兩晚守護同一人）。';
      }
      break;
    }

    default:
      break;
  }

  if (!text) {
    return null;
  }

  return {
    id: `private_host_${state.gameId}_d${state.day}_${state.phase}_s${me.seat}`,
    text,
    phase: state.phase,
    day: state.day,
  };
}

function getPhasePrompt(state: GameState): string {
  const speaker = state.currentSpeakerSeat;
  switch (state.phase) {
    case 'WAITING':
      return '等待所有玩家準備就緒...';
    case 'ROLE_ASSIGNMENT':
      return '遊戲開始！請確認你的底牌身分';
    case 'THIEF_SELECTION':
      return '盜賊請睜眼，正在檢視並選擇底牌...';
    case 'NIGHT_START':
      return `第 ${state.day} 夜降臨，所有玩家請閉眼`;
    case 'NIGHT_WOLF':
      return `第 ${state.day} 夜｜狼人請睜眼，討論並選擇今晚襲擊目標`;
    case 'NIGHT_WOLF_BEAUTY':
      return `第 ${state.day} 夜｜狼美人請睜眼，選擇今晚魅惑目標`;
    case 'NIGHT_SEER':
      return `第 ${state.day} 夜｜預言家請睜眼，選擇查驗對象`;
    case 'NIGHT_WITCH':
      return `第 ${state.day} 夜｜女巫請睜眼，決定是否使用藥水`;
    case 'NIGHT_GUARD':
      return `第 ${state.day} 夜｜守衛請睜眼，選擇今晚守護對象`;
    case 'NIGHT_RESOLVE':
      return '正在結算夜間行動...';
    case 'SHERIFF_SIGNUP':
      return '警長競選報名中，請選擇是否上警';
    case 'SHERIFF_SPEECH':
      return speaker !== null ? `警上競選發言｜輪到 ${speaker} 號玩家發言` : '警上競選發言中';
    case 'SHERIFF_VOTE':
      return '警上發言結束，請警下玩家投票選出警長';
    case 'SHERIFF_PK_SPEECH':
      return speaker !== null ? `警長平票 PK｜輪到 ${speaker} 號玩家發言` : '警長平票 PK 發言中';
    case 'SHERIFF_PK_VOTE':
      return '警長平票 PK 投票中，請投票選出警長';
    case 'DAY_ANNOUNCE':
      return '天亮了，正在公布昨晚結果...';
    case 'NIGHT_DEATH_SKILL':
      return state.pendingSkill
        ? `等待 ${state.pendingSkill.seat} 號玩家發動出局技能...`
        : '等待出局技能結算...';
    case 'LAST_WORDS':
      return speaker !== null ? `遺言階段｜輪到 ${speaker} 號玩家發表遺言` : '遺言階段';
    case 'SHERIFF_HANDOVER':
      return state.pendingSkill
        ? `警長出局｜等待 ${state.pendingSkill.seat} 號玩家決定警徽流向`
        : '警徽移交中...';
    case 'DAY_SPEECH':
      return speaker !== null
        ? `第 ${state.day} 天白天｜輪到 ${speaker} 號玩家發言`
        : `第 ${state.day} 天白天自由發言中`;
    case 'DAY_VOTE':
      return `第 ${state.day} 天｜放逐投票中，請投給懷疑的對象`;
    case 'DAY_PK_SPEECH':
      return speaker !== null ? `放逐平票 PK｜輪到 ${speaker} 號玩家發言` : '放逐平票 PK 發言中';
    case 'DAY_PK_VOTE':
      return '放逐平票 PK 投票中，請選擇要放逐的玩家';
    case 'DAY_VOTE_RESULT':
      return '正在結算放逐投票結果...';
    case 'DAY_DEATH_SKILL':
      return state.pendingSkill
        ? `等待 ${state.pendingSkill.seat} 號玩家發動出局技能...`
        : '等待出局技能結算...';
    case 'GAME_OVER':
      return state.winReason || '遊戲結束！';
  }
}

function hasSubmittedVote(state: GameState, seat: number): boolean {
  if (
    state.phase === 'SHERIFF_VOTE' ||
    state.phase === 'SHERIFF_PK_VOTE' ||
    state.phase === 'DAY_VOTE' ||
    state.phase === 'DAY_PK_VOTE'
  ) {
    return seat in state.currentVotes;
  }
  return false;
}

function hasSubmittedNightAction(state: GameState, me: ServerPlayer): boolean {
  switch (state.phase) {
    case 'NIGHT_WOLF':
      return isWolfRole(me.role) && me.seat in state.nightWolfVotes;
    case 'NIGHT_WOLF_BEAUTY':
      return me.role === 'wolf_beauty' && state.nightWolfBeautyActed;
    case 'NIGHT_SEER':
      return me.role === 'seer' && state.nightSeerTarget !== null;
    case 'NIGHT_WITCH':
      return me.role === 'witch' && state.nightWitchActed;
    case 'NIGHT_GUARD':
      return me.role === 'guard' && state.nightGuardActed;
    default:
      return false;
  }
}

export function buildVotingStateView(state: GameState, me: ServerPlayer | null): VotingStateView {
  const votingPhase: 'SHERIFF_VOTE' | 'SHERIFF_PK_VOTE' | 'DAY_VOTE' | 'DAY_PK_VOTE' | null =
    state.phase === 'SHERIFF_VOTE' ||
    state.phase === 'SHERIFF_PK_VOTE' ||
    state.phase === 'DAY_VOTE' ||
    state.phase === 'DAY_PK_VOTE'
      ? state.phase
      : null;
  const isVotingPhase = votingPhase !== null;

  const disclosureMode: VoteDisclosureMode = state.rules.voteDisclosureMode ?? 'live_public';
  const sheriffSeat = state.sheriffSeat;
  const sheriffVoteWeight = state.rules.sheriffVoteWeight ?? 1.5;
  const lastResult =
    state.voteHistory.length > 0
      ? { ...state.voteHistory[state.voteHistory.length - 1] }
      : null;

  if (!isVotingPhase || !votingPhase) {
    return {
      isVotingPhase: false,
      phase: null,
      day: state.day,
      disclosureMode,
      eligibleVoters: [],
      votedSeats: [],
      pendingSeats: [],
      totalEligible: 0,
      votedCount: 0,
      completed: false,
      sheriffSeat,
      sheriffVoteWeight,
      myVoteTarget: undefined,
      lastResult,
    };
  }

  // Calculate eligible voters exactly matching GameEngine.getPendingSeats / submitVote logic
  let eligibleVoters: number[] = [];
  if (state.phase === 'SHERIFF_VOTE') {
    const candidateSet = new Set(state.sheriffCandidates);
    eligibleVoters = state.players
      .filter((p) => p.isAlive && !candidateSet.has(p.seat))
      .map((p) => p.seat);
  } else if (state.phase === 'SHERIFF_PK_VOTE') {
    const pkSet = new Set(state.pkCandidates);
    const nonPk = state.players.filter((p) => p.isAlive && !pkSet.has(p.seat));
    const voters = nonPk.length > 0 ? nonPk : state.players.filter((p) => p.isAlive);
    eligibleVoters = voters.map((p) => p.seat);
  } else if (state.phase === 'DAY_VOTE') {
    eligibleVoters = state.players
      .filter((p) => p.isAlive && p.canVote)
      .map((p) => p.seat);
  } else if (state.phase === 'DAY_PK_VOTE') {
    const pkSet = new Set(state.pkCandidates);
    const nonPk = state.players.filter((p) => p.isAlive && p.canVote && !pkSet.has(p.seat));
    const voters = nonPk.length > 0 ? nonPk : state.players.filter((p) => p.isAlive && p.canVote);
    eligibleVoters = voters.map((p) => p.seat);
  }
  eligibleVoters.sort((a, b) => a - b);

  const eligibleSet = new Set(eligibleVoters);
  const votedSeatsRaw = eligibleVoters.filter((s) => s in state.currentVotes);
  const pendingSeatsRaw = eligibleVoters.filter((s) => !(s in state.currentVotes));
  const totalEligible = eligibleVoters.length;
  const votedCount = votedSeatsRaw.length;
  const completed = totalEligible > 0 && votedCount === totalEligible;

  let myVoteTarget: number | null | undefined = undefined;
  if (me && me.seat in state.currentVotes) {
    myVoteTarget = state.currentVotes[me.seat];
  }

  const baseView: VotingStateView = {
    isVotingPhase: true,
    phase: votingPhase,
    day: state.day,
    disclosureMode,
    eligibleVoters,
    votedSeats: votedSeatsRaw,
    pendingSeats: pendingSeatsRaw,
    totalEligible,
    votedCount,
    completed,
    sheriffSeat,
    sheriffVoteWeight,
    myVoteTarget,
    lastResult,
  };

  if (disclosureMode === 'live_public') {
    const liveVotes: Record<number, number | null> = {};
    for (const [voterStr, target] of Object.entries(state.currentVotes)) {
      const voter = Number(voterStr);
      if (eligibleSet.has(voter)) {
        liveVotes[voter] = target;
      }
    }
    baseView.liveVotes = liveVotes;

    if (state.phase === 'SHERIFF_VOTE') {
      baseView.liveTally = tallySheriffVotes(liveVotes, state.sheriffCandidates).tally;
    } else if (state.phase === 'SHERIFF_PK_VOTE') {
      baseView.liveTally = tallySheriffVotes(liveVotes, state.pkCandidates).tally;
    } else {
      baseView.liveTally = resolveDayVotes(
        liveVotes,
        state.players,
        state.sheriffSeat,
        state.rules
      ).tally;
    }
    return baseView;
  }

  if (disclosureMode === 'voters_only') {
    return baseView;
  }

  if (disclosureMode === 'hidden_until_end') {
    return {
      ...baseView,
      votedSeats: [],
      pendingSeats: [],
    };
  }

  return baseView;
}

/**
 * Projects the authoritative server GameState into a strictly redacted ClientGameState
 * for a specific player (or spectator when playerId is null).
 */
export function projectForClient(state: GameState, playerId: string | null): ClientGameState {
  const isGameOver = state.phase === 'GAME_OVER';
  const me = playerId !== null ? state.players.find((p) => p.id === playerId) ?? null : null;

  const canSeeWolfChat = isGameOver || (me !== null && isWolfRole(me.role));

  return {
    gameId: state.gameId,
    roomCode: state.roomCode,
    boardId: state.boardId,
    rules: { ...state.rules },
    phase: state.phase,
    phasePrompt: getPhasePrompt(state),
    day: state.day,
    phaseDeadline: null,
    players: projectPublicPlayers(state.players, isGameOver),
    privateInfo: me ? buildPrivateInfo(state, me) : null,
    sheriffSeat: state.sheriffSeat,
    sheriffCandidates: [...state.sheriffCandidates],
    sheriffWithdrawn: [...state.sheriffWithdrawn],
    sheriffBadgeDestroyed: state.sheriffBadgeDestroyed,
    currentSpeakerSeat: state.currentSpeakerSeat,
    speechOrder: [...state.speechOrder],
    pkCandidates: [...state.pkCandidates],
    lastWordsQueue: [...state.lastWordsQueue],
    speeches: [...state.speeches],
    wolfChat: canSeeWolfChat ? [...state.wolfChat] : [],
    events: state.events.filter((e) => e.isPublic || isGameOver),
    voteHistory: [...state.voteHistory],
    votingState: buildVotingStateView(state, me),
    deathHistory: [...state.deathHistory],
    myVoteSubmitted: me ? hasSubmittedVote(state, me.seat) : false,
    myNightActionSubmitted: me ? hasSubmittedNightAction(state, me) : false,
    privateHostCue: buildPrivateHostCue(state, me),
    winner: state.winner,
    gameOverSummary: isGameOver ? state.gameOverSummary : undefined,
  };
}

/**
 * Projects the authoritative server GameState into a strictly isolated 4-layer AIView
 * with identical secrecy guarantees to ClientGameState.
 */
export function projectForAI(state: GameState, seat: number): AIView {
  const me = state.players.find((p) => p.seat === seat);
  if (!me) {
    throw new Error(`找不到座位 ${seat} 的玩家，無法建立 AIView`);
  }

  const isGameOver = state.phase === 'GAME_OVER';
  const publicPlayers = projectPublicPlayers(state.players, isGameOver);
  const publicEvents = state.events
    .filter((e) => e.isPublic || isGameOver)
    .map((e) => ({
      ...e,
      involvedSeats: e.involvedSeats ? [...e.involvedSeats] : undefined,
    }));
  const publicSpeeches = state.speeches.map((s) => ({ ...s }));
  const publicVotes = state.voteHistory.map((v) => ({
    ...v,
    votes: { ...v.votes },
    tally: { ...v.tally },
    tiedSeats: v.tiedSeats ? [...v.tiedSeats] : undefined,
  }));
  const publicDeaths = state.deathHistory.map((d) => ({ ...d }));
  const structuredHistory = buildStructuredGameHistory(state);

  const publicState: PublicGameContext = {
    gameId: state.gameId,
    boardId: state.boardId,
    rules: { ...state.rules },
    phase: state.phase,
    day: state.day,
    players: publicPlayers,
    sheriffSeat: state.sheriffSeat,
    sheriffCandidates: [...state.sheriffCandidates],
    sheriffWithdrawn: [...state.sheriffWithdrawn],
    sheriffBadgeDestroyed: state.sheriffBadgeDestroyed,
    currentSpeakerSeat: state.currentSpeakerSeat,
    pkCandidates: [...state.pkCandidates],
    speeches: publicSpeeches,
    events: publicEvents,
    voteHistory: publicVotes,
    deathHistory: publicDeaths,
    history: structuredHistory,
  };

  const playerPrivate = buildPlayerPrivateContext(state, me);
  const teamPrivate = buildTeamPrivateContext(state, me);
  const privateInfo = buildPrivateInfo(state, me);
  const canSeeWolfChat = isGameOver || isWolfRole(me.role);

  return {
    gameId: state.gameId,
    boardId: state.boardId,
    rules: { ...state.rules },
    phase: state.phase,
    day: state.day,
    mySeat: me.seat,
    myRole: me.role,
    myCamp: me.camp,
    players: publicPlayers.map((p) => ({ ...p })),
    privateInfo,
    publicState,
    playerPrivate,
    teamPrivate,
    sheriffSeat: state.sheriffSeat,
    sheriffCandidates: [...state.sheriffCandidates],
    sheriffWithdrawn: [...state.sheriffWithdrawn],
    sheriffBadgeDestroyed: state.sheriffBadgeDestroyed,
    currentSpeakerSeat: state.currentSpeakerSeat,
    pkCandidates: [...state.pkCandidates],
    speeches: publicSpeeches.map((s) => ({ ...s })),
    wolfChat: canSeeWolfChat
      ? (teamPrivate ? teamPrivate.wolfChat : state.wolfChat.map((m) => ({ ...m })))
      : [],
    events: publicEvents.map((e) => ({ ...e })),
    voteHistory: publicVotes.map((v) => ({ ...v })),
    deathHistory: publicDeaths.map((d) => ({ ...d })),
    history: structuredHistory,
  };
}
