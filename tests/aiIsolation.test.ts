import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../shared/boards';
import { getRoleDef } from '../shared/roles';
import type {
  AIVoiceId,
  AIView,
  GamePhase,
  RoleId,
  ServerPlayer,
  SpeechMessage,
  VoteRoundRecord,
} from '../shared/types';
import { AI_VOICE_IDS } from '../shared/voices';
import { buildAIReasoningContext } from '../server/ai/AIContextBuilder';
import { AIController } from '../server/ai/AIController';
import { AIMemory } from '../server/ai/AIMemory';
import { AutonomousReasoner } from '../server/ai/AutonomousReasoner';
import type { GameState } from '../server/engine/GameEngine';
import { isWolfRole } from '../server/engine/RoleEngine';
import { projectForAI, projectForClient } from '../server/engine/StateProjector';

const CJK_REGEX = /[\u4e00-\u9fff]/;

/**
 * Helper to construct a deterministic 10-player authoritative server GameState
 * covering all core roles for strict projection and AI tests.
 */
function buildMockGameState(overrides: Partial<GameState> = {}): GameState {
  const rolePlan: RoleId[] = [
    'werewolf',        // seat 1
    'black_wolf_king', // seat 2
    'wolf_beauty',     // seat 3
    'seer',            // seat 4
    'witch',           // seat 5
    'guard',           // seat 6
    'knight',          // seat 7
    'villager',        // seat 8
    'villager',        // seat 9
    'villager',        // seat 10
  ];

  const players: ServerPlayer[] = rolePlan.map((role, idx) => {
    const seat = idx + 1;
    const def = getRoleDef(role);
    return {
      id: `p_${seat}`,
      seat,
      name: `玩家${seat}號`,
      avatarId: seat,
      isAI: true,
      voiceId: AI_VOICE_IDS[idx % AI_VOICE_IDS.length],
      isConnected: true,
      isReady: true,
      isHost: seat === 1,
      role,
      camp: def.camp,
      isAlive: true,
      isSheriff: false,
      canVote: true,
      hasUsedKnightDuel: false,
      reconnectToken: `secret-token-${seat}`,
    };
  });

  const playerStats: GameState['playerStats'] = {};
  for (const p of players) {
    playerStats[p.seat] = {
      wasSheriff: false,
      votesCast: 0,
      correctVotesOnWolf: 0,
      skillsUsed: 0,
      speechesCount: 0,
    };
  }

  return {
    gameId: 'test-game-isolation-1',
    roomCode: 'TST123',
    boardId: 'advanced_knight_mix',
    rules: { ...BOARDS.advanced_knight_mix.defaultRules },
    phase: 'DAY_SPEECH',
    day: 2,
    phaseDeadline: Date.now() + 30_000,
    startedAt: Date.now() - 60_000,
    endedAt: null,
    players,
    sheriffSeat: 4,
    sheriffCandidates: [1, 4],
    sheriffWithdrawn: [],
    sheriffBadgeDestroyed: false,
    sheriffDone: true,
    sheriffSignupResponses: {},
    sheriffHistory: [],
    currentSpeakerSeat: 8,
    speechOrder: [8, 9, 10, 1, 2, 3, 4, 5, 6, 7],
    pkCandidates: [],
    lastWordsQueue: [],
    speeches: [],
    wolfChat: [
      {
        id: 'wc-1',
        day: 1,
        phase: 'NIGHT_WOLF',
        seat: 1,
        playerName: '玩家1號',
        content: '今晚先刀 8號，我白天悍跳預言家。',
        timestamp: Date.now() - 10_000,
        isWolfChat: true,
      },
    ],
    events: [
      {
        id: 'ev-pub-1',
        day: 1,
        phase: 'DAY_ANNOUNCE',
        type: 'peaceful_night',
        text: '昨晚是個平安夜。',
        timestamp: Date.now() - 5_000,
        isPublic: true,
      },
      {
        id: 'ev-priv-1',
        day: 1,
        phase: 'NIGHT_SEER',
        type: 'system',
        text: '[SERVER ONLY] 4號預言家驗了1號為狼人',
        timestamp: Date.now() - 8_000,
        isPublic: false,
      },
    ],
    voteHistory: [],
    deathHistory: [],
    currentVotes: {},
    thiefInfo: null,
    thiefChosenRole: null,
    thiefBuriedRole: null,
    buriedThiefRole: null,
    nightWolfVotes: { 1: 8, 2: 8, 3: 8 },
    currentNightWolfTarget: 8,
    nightWolfBeautyActed: false,
    nightWolfBeautyTarget: null,
    wolfBeautyLastCharmedSeat: 9,
    nightSeerTarget: null,
    seerChecks: [{ day: 1, targetSeat: 1, camp: 'wolf' }],
    witchHasAntidote: true,
    witchHasPoison: true,
    nightWitchActed: false,
    nightWitchSave: false,
    nightWitchPoisonTarget: null,
    nightGuardActed: false,
    nightGuardTarget: null,
    guardLastGuardedSeat: 4,
    pendingNightResolution: null,
    pendingDeathSkillQueue: [],
    pendingSkill: null,
    pendingSheriffHandover: false,
    deathContext: null,
    resumePhaseAfterHandover: null,
    playerStats,
    winner: null,
    winReason: '',
    ...overrides,
  };
}

describe('StateProjector 4-Layer Secret Isolation (projectForAI & projectForClient)', () => {
  it('strips hidden role, camp, reconnectToken, and personality fields from PublicPlayerView and enforces teamPrivate === null for non-wolves', () => {
    const state = buildMockGameState({ phase: 'DAY_SPEECH' });

    const seatsToCheck: { seat: number; expectedRole: RoleId }[] = [
      { seat: 8, expectedRole: 'villager' },
      { seat: 4, expectedRole: 'seer' },
      { seat: 5, expectedRole: 'witch' },
      { seat: 6, expectedRole: 'guard' },
      { seat: 1, expectedRole: 'werewolf' },
      { seat: 2, expectedRole: 'black_wolf_king' },
      { seat: 3, expectedRole: 'wolf_beauty' },
      { seat: 7, expectedRole: 'knight' },
    ];

    for (const { seat, expectedRole } of seatsToCheck) {
      const view = projectForAI(state, seat);

      expect(view.mySeat).toBe(seat);
      expect(view.myRole).toBe(expectedRole);
      expect(view.privateInfo.mySeat).toBe(seat);
      expect(view.privateInfo.myRole).toBe(expectedRole);
      expect(view.playerPrivate.mySeat).toBe(seat);
      expect(view.playerPrivate.myRole).toBe(expectedRole);

      // Every player in view.players & publicState.players must NOT contain hidden server or legacy personality fields
      expect(view.players).toHaveLength(10);
      expect(view.publicState.players).toHaveLength(10);
      for (const pub of view.publicState.players) {
        expect('role' in pub).toBe(false);
        expect('camp' in pub).toBe(false);
        expect('reconnectToken' in pub).toBe(false);
        expect('aiPersonality' in pub).toBe(false);
        expect(pub.voiceId).toBeDefined();
        expect(pub.revealedRole).toBeUndefined();
        expect(pub.revealedCamp).toBeUndefined();
      }

      // Non-public server events must never leak during active play
      expect(view.publicState.events.every((e) => e.isPublic)).toBe(true);
      expect(view.publicState.events.some((e) => e.text.includes('SERVER ONLY'))).toBe(false);
      expect(view.events.every((e) => e.isPublic)).toBe(true);

      // Layer 3 (teamPrivate) & wolfChat are strictly restricted to wolves
      if (isWolfRole(expectedRole)) {
        expect(view.teamPrivate).not.toBeNull();
        expect(view.teamPrivate!.wolfChat).toHaveLength(1);
        expect(view.wolfChat).toHaveLength(1);
        expect(view.privateInfo.wolfTeammates).toBeDefined();
        const teammateSeats = view.teamPrivate!.wolfTeammates.map((t) => t.seat).sort((a, b) => a - b);
        const expectedTeammates = [1, 2, 3].filter((s) => s !== seat);
        expect(teammateSeats).toEqual(expectedTeammates);
        for (const tm of view.teamPrivate!.wolfTeammates) {
          expect(isWolfRole(tm.role)).toBe(true);
          expect([1, 2, 3]).toContain(tm.seat);
        }
      } else {
        expect(view.teamPrivate).toBeNull();
        expect(view.wolfChat).toEqual([]);
        expect(view.privateInfo.wolfTeammates).toBeUndefined();
      }
    }
  });

  it('enforces role-specific playerPrivate boundaries and privateHostCue isolation during NIGHT_WITCH', () => {
    const nightWitchState = buildMockGameState({
      phase: 'NIGHT_WITCH',
      currentNightWolfTarget: 8,
      witchHasAntidote: true,
      witchHasPoison: true,
    });

    // Villager: sees zero special private fields & null teamPrivate
    const villagerView = projectForAI(nightWitchState, 8);
    expect(villagerView.teamPrivate).toBeNull();
    expect(villagerView.playerPrivate.seerChecks).toBeUndefined();
    expect(villagerView.playerPrivate.witchState).toBeUndefined();
    expect(villagerView.playerPrivate.guardState).toBeUndefined();
    expect(villagerView.playerPrivate.wolfBeautyState).toBeUndefined();
    expect(villagerView.playerPrivate.thiefOptions).toBeNull();
    expect(villagerView.wolfChat).toEqual([]);

    // Seer: sees only own seerChecks
    const seerView = projectForAI(nightWitchState, 4);
    expect(seerView.teamPrivate).toBeNull();
    expect(seerView.playerPrivate.seerChecks).toEqual([{ day: 1, targetSeat: 1, camp: 'wolf' }]);
    expect(seerView.playerPrivate.witchState).toBeUndefined();
    expect(seerView.playerPrivate.guardState).toBeUndefined();

    // Witch during NIGHT_WITCH: sees tonightVictimSeat and privateHostCue with victim seat
    const witchNightView = projectForAI(nightWitchState, 5);
    expect(witchNightView.teamPrivate).toBeNull();
    expect(witchNightView.playerPrivate.witchState).toEqual({
      hasAntidote: true,
      hasPoison: true,
      tonightVictimSeat: 8,
      canSaveTonightVictim: true,
    });
    const witchClientView = projectForClient(nightWitchState, 'p_5');
    expect(witchClientView.privateHostCue).not.toBeNull();
    expect(witchClientView.privateHostCue!.text).toContain('8');

    // Non-Witch clients and spectators NEVER receive Witch's privateHostCue
    for (const seat of [1, 2, 3, 4, 6, 7, 8, 9, 10]) {
      const otherClient = projectForClient(nightWitchState, `p_${seat}`);
      expect(otherClient.privateHostCue).toBeNull();
    }
    expect(projectForClient(nightWitchState, null).privateHostCue).toBeNull();

    // Witch during DAY_SPEECH: tonightVictimSeat must be hidden (null)
    const dayState = buildMockGameState({ phase: 'DAY_SPEECH', currentNightWolfTarget: 8 });
    const witchDayView = projectForAI(dayState, 5);
    expect(witchDayView.playerPrivate.witchState?.tonightVictimSeat).toBeNull();
    expect(witchDayView.playerPrivate.witchState?.canSaveTonightVictim).toBe(false);

    // Guard: sees only lastGuardedSeat
    const guardView = projectForAI(nightWitchState, 6);
    expect(guardView.teamPrivate).toBeNull();
    expect(guardView.playerPrivate.guardState).toEqual({ lastGuardedSeat: 4 });

    // Wolf: sees teamPrivate, never seerChecks / witchState / guardState
    const wolfView = projectForAI(nightWitchState, 1);
    expect(wolfView.teamPrivate).not.toBeNull();
    expect(wolfView.teamPrivate!.wolfTeammates).toHaveLength(2);
    expect(wolfView.playerPrivate.seerChecks).toBeUndefined();
    expect(wolfView.playerPrivate.witchState).toBeUndefined();
    expect(wolfView.playerPrivate.guardState).toBeUndefined();

    const wolfSerialized = JSON.stringify(wolfView);
    expect(wolfSerialized).not.toContain('"seer"');
    expect(wolfSerialized).not.toContain('"witch"');
    expect(wolfSerialized).not.toContain('"guard"');
    expect(wolfSerialized).not.toContain('"knight"');
    expect(wolfSerialized).not.toContain('secret-token-');
  });

  it('reveals roles only when publicly revealed or at GAME_OVER, and protects spectators in projectForClient', () => {
    const activeState = buildMockGameState({ phase: 'DAY_SPEECH' });
    activeState.players[6].revealedRole = 'knight'; // Seat 7 revealed after duel

    const spectatorView = projectForClient(activeState, null);
    expect(spectatorView.privateInfo).toBeNull();
    expect(spectatorView.privateHostCue).toBeNull();
    expect(spectatorView.wolfChat).toEqual([]);
    expect(spectatorView.players[6].revealedRole).toBe('knight');
    expect(spectatorView.players[6].revealedCamp).toBe('good');
    for (const p of spectatorView.players) {
      if (p.seat !== 7) {
        expect(p.revealedRole).toBeUndefined();
        expect(p.revealedCamp).toBeUndefined();
      }
    }

    const gameOverState = buildMockGameState({ phase: 'GAME_OVER', winner: 'good' });
    const overView = projectForAI(gameOverState, 8);
    expect(overView.players.every((p) => p.revealedRole !== undefined && p.revealedCamp !== undefined)).toBe(true);
    expect(overView.wolfChat).toHaveLength(1);
  });

  it('isolates thiefOptions, whiteWolfDestructAvailable, and knightDuelAvailable to their respective role owners only', () => {
    const thiefPhaseState = buildMockGameState({
      boardId: 'yule_thief_sheriff',
      rules: { ...BOARDS.yule_thief_sheriff.defaultRules },
      phase: 'THIEF_SELECTION',
      day: 0,
      thiefInfo: { thiefSeat: 10, options: ['villager', 'black_wolf_king'] },
    });
    thiefPhaseState.players[9].role = 'thief';
    thiefPhaseState.players[9].camp = 'good';
    thiefPhaseState.players[8].role = 'hunter';
    thiefPhaseState.players[8].camp = 'good';
    thiefPhaseState.players[7].role = 'idiot';
    thiefPhaseState.players[7].camp = 'good';
    thiefPhaseState.players[0].role = 'white_wolf_king';
    thiefPhaseState.players[0].camp = 'wolf';

    // Thief sees thiefOptions during THIEF_SELECTION
    const thiefView = projectForAI(thiefPhaseState, 10);
    expect(thiefView.playerPrivate.thiefOptions).toEqual(['villager', 'black_wolf_king']);

    // No other seat sees thiefOptions
    for (let seat = 1; seat <= 9; seat++) {
      const otherView = projectForAI(thiefPhaseState, seat);
      expect(otherView.playerPrivate.thiefOptions).toBeNull();
    }

    // White Wolf King self-destruct availability visible only to WWK during DAY_SPEECH
    const wwkDayState = buildMockGameState({
      boardId: 'white_wolf_king',
      rules: { ...BOARDS.white_wolf_king.defaultRules, whiteWolfKingSelfDestruct: true },
      phase: 'DAY_SPEECH',
      day: 1,
    });
    wwkDayState.players[0].role = 'white_wolf_king';
    wwkDayState.players[0].camp = 'wolf';

    expect(projectForAI(wwkDayState, 1).playerPrivate.whiteWolfDestructAvailable).toBe(true);
    expect(projectForAI(wwkDayState, 2).playerPrivate.whiteWolfDestructAvailable).toBeUndefined();
    expect(projectForAI(wwkDayState, 8).playerPrivate.whiteWolfDestructAvailable).toBeUndefined();

    // Knight duel availability visible only to Knight during DAY_SPEECH
    const knightDayState = buildMockGameState({ phase: 'DAY_SPEECH', day: 1 });
    expect(projectForAI(knightDayState, 7).playerPrivate.knightDuelAvailable).toBe(true);
    expect(projectForAI(knightDayState, 8).playerPrivate.knightDuelAvailable).toBeUndefined();
  });
});

describe('AIMemory & AutonomousReasoner Hypothesis Updates', () => {
  it('updates ownHypotheses from private facts, speeches, votes, and deaths', () => {
    const state = buildMockGameState({
      phase: 'DAY_SPEECH',
      day: 1,
      speeches: [],
      voteHistory: [],
      deathHistory: [],
      sheriffSeat: null,
    });
    const memory = new AIMemory(state.gameId, 8, 'villager', 'good');
    const reasoner = new AutonomousReasoner();

    // 1. Initial baseline
    let plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    expect(memory.getHypothesis(8).wolfProbability).toBe(0);
    expect(memory.getHypothesis(1).wolfProbability).toBe(50);
    expect(memory.getHypothesis(4).wolfProbability).toBe(50);
    expect(memory.getHypothesis(9).wolfProbability).toBe(50);

    // 2. Speeches: Seat 1 falsely checks us (Seat 8, good) as wolf -> immediately flagged >= 95
    const fakeSeerSpeech: SpeechMessage = {
      id: 'sp-1',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 1,
      playerName: '玩家1號',
      content: '我是預言家，昨晚查驗 8號是查殺！',
      timestamp: Date.now(),
      claim: {
        claimedRole: 'seer',
        checkedSeat: 8,
        checkResult: 'wolf',
        accusedSeats: [8],
      },
    };
    const wolfAllyDefense: SpeechMessage = {
      id: 'sp-2',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 2,
      playerName: '玩家2號',
      content: '我覺得 1號像真預言家，保一下 1號。',
      timestamp: Date.now() + 100,
      claim: {
        defendedSeats: [1],
      },
    };
    const realSeerSpeech: SpeechMessage = {
      id: 'sp-3',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 4,
      playerName: '玩家4號',
      content: '我才是真預言家，昨晚驗 8號金水！',
      timestamp: Date.now() + 200,
      claim: {
        claimedRole: 'seer',
        checkedSeat: 8,
        checkResult: 'good',
        defendedSeats: [8],
      },
    };

    state.speeches.push(fakeSeerSpeech, wolfAllyDefense, realSeerSpeech);
    plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);

    expect(memory.getHypothesis(1).wolfProbability).toBeGreaterThanOrEqual(95);
    expect(plan.confirmedWolfSeats.has(1)).toBe(true);
    expect(memory.getHypothesis(2).wolfProbability).toBeGreaterThan(50);
    expect(memory.getHypothesis(4).wolfProbability).toBeLessThan(50);

    // 3. Votes: Day 1 vote where Seat 9 votes for Seat 1 (confirmed wolf), Seat 3 votes for Seat 8 (us, confirmed good)
    const probBeforeVoteSeat9 = memory.getHypothesis(9).wolfProbability;
    const probBeforeVoteSeat3 = memory.getHypothesis(3).wolfProbability;

    const voteRound: VoteRoundRecord = {
      day: 1,
      phase: 'DAY_VOTE',
      votes: {
        1: 8,
        2: 8,
        3: 8,
        4: 1,
        5: 1,
        6: 1,
        7: 1,
        8: 1,
        9: 1,
        10: null,
      },
      tally: { 1: 6, 8: 3 },
      resultSeat: 1,
      isTie: false,
    };
    state.voteHistory.push(voteRound);
    plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);

    expect(memory.getHypothesis(9).wolfProbability).toBeLessThan(probBeforeVoteSeat9);
    expect(memory.getHypothesis(3).wolfProbability).toBeGreaterThan(probBeforeVoteSeat3);
    expect(memory.getHypothesis(10).wolfProbability).toBeGreaterThan(50);

    // 4. Deaths: Seat 4 (claimed Seer) checked Seat 3 as wolf, then dies to wolf_kill on Night 2
    state.day = 2;
    state.speeches.push({
      id: 'sp-4',
      day: 2,
      phase: 'DAY_SPEECH',
      seat: 4,
      playerName: '玩家4號',
      content: '昨晚我查了 3號是查殺，大家出 3號！',
      timestamp: Date.now() + 300,
      claim: {
        claimedRole: 'seer',
        checkedSeat: 3,
        checkResult: 'wolf',
      },
    });
    reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    const probSeat3BeforeSeerDeath = memory.getHypothesis(3).wolfProbability;

    state.players[3].isAlive = false;
    state.deathHistory.push({ day: 2, seat: 4, cause: 'wolf_kill' });
    reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);

    expect(memory.getHypothesis(3).wolfProbability).toBeGreaterThan(probSeat3BeforeSeerDeath);

    // 5. Knight duel win confirms Seat 2 as wolf and updates probability to 100
    state.players[1].isAlive = false;
    state.deathHistory.push({ day: 2, seat: 2, cause: 'knight_duel_win' });
    plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);

    expect(plan.confirmedWolfSeats.has(2)).toBe(true);
    expect(memory.getHypothesis(2).wolfProbability).toBe(100);

    // Verify top suspects & most trusted reflect learned beliefs
    state.players[0].isAlive = false; // seat 1 exiled
    plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    expect(plan.primarySuspects[0]).toBe(3);
    expect(plan.trustedSeats).toContain(9);
    expect(memory.getHypothesis(plan.primarySuspects[0]).wolfProbability).toBeGreaterThan(
      memory.getHypothesis(plan.trustedSeats[0]).wolfProbability
    );
  });

  it('tracks Seer private checks and Witch silver water accurately in AIMemory', () => {
    const state = buildMockGameState({
      phase: 'NIGHT_WITCH',
      currentNightWolfTarget: 9,
      seerChecks: [
        { day: 1, targetSeat: 1, camp: 'wolf' },
        { day: 2, targetSeat: 9, camp: 'good' },
      ],
    });

    const seerMemory = new AIMemory(state.gameId, 4, 'seer', 'good');
    const seerReasoner = new AutonomousReasoner();
    const seerPlan = seerReasoner.analyze(
      buildAIReasoningContext(projectForAI(state, 4), seerMemory),
      seerMemory
    );
    expect(seerMemory.getHypothesis(1).wolfProbability).toBe(100);
    expect(seerMemory.getHypothesis(9).wolfProbability).toBe(0);
    expect(seerPlan.confirmedWolfSeats.has(1)).toBe(true);
    expect(seerPlan.confirmedGoodSeats.has(9)).toBe(true);

    const witchMemory = new AIMemory(state.gameId, 5, 'witch', 'good');
    const witchReasoner = new AutonomousReasoner();
    const witchPlan = witchReasoner.analyze(
      buildAIReasoningContext(projectForAI(state, 5), witchMemory),
      witchMemory
    );
    expect(witchPlan.silverWaterSeats.has(9)).toBe(true);
    expect(witchMemory.getHypothesis(9).wolfProbability).toBeLessThan(35);
  });
});

describe('AIController Offline Actions & Traditional Chinese Speeches across all 10 Voices', () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  it('generates non-empty Traditional Chinese (凹嗚狼人殺 style) speeches across all 10 AI voices without GEMINI_API_KEY', async () => {
    expect(AI_VOICE_IDS).toHaveLength(10);
    const controller = new AIController();
    const phases: GamePhase[] = ['SHERIFF_SPEECH', 'DAY_SPEECH', 'LAST_WORDS'];
    const rolesToTest: RoleId[] = ['villager', 'seer', 'witch', 'werewolf'];

    for (let i = 0; i < AI_VOICE_IDS.length; i++) {
      const voiceId: AIVoiceId = AI_VOICE_IDS[i];
      const role = rolesToTest[i % rolesToTest.length];

      for (const phase of phases) {
        const state = buildMockGameState({
          gameId: `speech-test-${voiceId}-${phase}`,
          phase,
          day: 1,
          currentSpeakerSeat: 8,
          sheriffCandidates: [1, 4, 8],
        });
        const roleDef = getRoleDef(role);
        state.players[7].role = role;
        state.players[7].camp = roleDef.camp;
        state.players[7].voiceId = voiceId;

        const view: AIView = projectForAI(state, 8);
        const speech = await controller.generateSpeech(view);

        expect(typeof speech.content).toBe('string');
        expect(speech.content.trim().length).toBeGreaterThanOrEqual(8);
        expect(CJK_REGEX.test(speech.content)).toBe(true);
      }

      controller.clearGame(`speech-test-${voiceId}-SHERIFF_SPEECH`);
      controller.clearGame(`speech-test-${voiceId}-DAY_SPEECH`);
      controller.clearGame(`speech-test-${voiceId}-LAST_WORDS`);
    }
  });

  it('produces valid night actions, wolf chat, thief picks, votes, and skills without GEMINI_API_KEY', () => {
    const controller = new AIController();

    // 1. Wolf kill + wolf chat
    const wolfState = buildMockGameState({
      gameId: 'act-wolf',
      phase: 'NIGHT_WOLF',
      day: 1,
      wolfChat: [],
    });
    const wolfView = projectForAI(wolfState, 1);
    const wolfAction = controller.chooseNightAction(wolfView);
    expect(wolfAction.actionType).toBe('wolf_kill');
    if (wolfAction.targetSeat !== null && wolfAction.targetSeat !== undefined) {
      expect(wolfAction.targetSeat).toBeGreaterThanOrEqual(1);
      expect(wolfAction.targetSeat).toBeLessThanOrEqual(10);
      expect([1, 2, 3]).not.toContain(wolfAction.targetSeat);
    }
    const wolfChat = controller.chooseWolfChat(wolfView);
    expect(wolfChat).toBeTruthy();
    expect(CJK_REGEX.test(wolfChat!)).toBe(true);

    // Anti-spam: already spoke tonight -> returns null
    const wolfStateAlreadySpoke = buildMockGameState({
      gameId: 'act-wolf-dup',
      phase: 'NIGHT_WOLF',
      day: 1,
    });
    expect(controller.chooseWolfChat(projectForAI(wolfStateAlreadySpoke, 1))).toBeNull();

    // 2. Wolf Beauty charm (must not repeat lastCharmedSeat = 9)
    const wbState = buildMockGameState({
      gameId: 'act-wb',
      phase: 'NIGHT_WOLF_BEAUTY',
      day: 2,
      wolfBeautyLastCharmedSeat: 9,
    });
    const wbAction = controller.chooseNightAction(projectForAI(wbState, 3));
    expect(wbAction.actionType).toBe('wolf_beauty_charm');
    expect(wbAction.targetSeat).not.toBe(9);
    expect(wbAction.targetSeat).not.toBe(3);

    // 3. Seer check (must not check self or already checked seat 1)
    const seerState = buildMockGameState({
      gameId: 'act-seer',
      phase: 'NIGHT_SEER',
      day: 2,
      seerChecks: [{ day: 1, targetSeat: 1, camp: 'wolf' }],
    });
    const seerAction = controller.chooseNightAction(projectForAI(seerState, 4));
    expect(seerAction.actionType).toBe('seer_check');
    expect(seerAction.targetSeat).toBeGreaterThanOrEqual(1);
    expect(seerAction.targetSeat).toBeLessThanOrEqual(10);
    expect(seerAction.targetSeat).not.toBe(4);
    expect(seerAction.targetSeat).not.toBe(1);

    // 4. Witch action (must not use both potions in same night when rule is false)
    const witchState = buildMockGameState({
      gameId: 'act-witch',
      phase: 'NIGHT_WITCH',
      day: 1,
      currentNightWolfTarget: 8,
      witchHasAntidote: true,
      witchHasPoison: true,
    });
    const witchAction = controller.chooseNightAction(projectForAI(witchState, 5));
    expect(witchAction.actionType).toBe('witch_action');
    expect(typeof witchAction.witchUseAntidote).toBe('boolean');
    expect(Boolean(witchAction.witchUseAntidote && witchAction.witchPoisonTarget !== null)).toBe(false);
    if (witchAction.witchPoisonTarget !== null && witchAction.witchPoisonTarget !== undefined) {
      expect(witchAction.witchPoisonTarget).not.toBe(5);
    }

    // 5. Guard protect (must not repeat lastGuardedSeat = 4)
    const guardState = buildMockGameState({
      gameId: 'act-guard',
      phase: 'NIGHT_GUARD',
      day: 2,
      guardLastGuardedSeat: 4,
    });
    const guardAction = controller.chooseNightAction(projectForAI(guardState, 6));
    expect(guardAction.actionType).toBe('guard_protect');
    expect(guardAction.targetSeat).not.toBe(4);

    // 6. Thief selection (must pick wolf when thiefMustPickWolf is true)
    const thiefState = buildMockGameState({
      gameId: 'act-thief',
      boardId: 'yule_thief_sheriff',
      rules: { ...BOARDS.yule_thief_sheriff.defaultRules, thiefMustPickWolf: true },
      phase: 'THIEF_SELECTION',
      day: 0,
      thiefInfo: { thiefSeat: 10, options: ['villager', 'black_wolf_king'] },
    });
    thiefState.players[9].role = 'thief';
    thiefState.players[9].camp = 'good';
    const pickedRole = controller.chooseThiefRole(projectForAI(thiefState, 10));
    expect(pickedRole).toBe('black_wolf_king');

    // 7. Sheriff signup, sheriff vote, day vote
    const signupState = buildMockGameState({ gameId: 'act-sheriff', phase: 'SHERIFF_SIGNUP', day: 1 });
    expect(typeof controller.decideSheriffSignup(projectForAI(signupState, 8))).toBe('boolean');

    const sheriffVoteState = buildMockGameState({
      gameId: 'act-svote',
      phase: 'SHERIFF_VOTE',
      day: 1,
      sheriffCandidates: [1, 4],
    });
    const svTarget = controller.chooseVote(projectForAI(sheriffVoteState, 8));
    if (svTarget !== null) {
      expect([1, 4]).toContain(svTarget);
    }

    const dayVoteState = buildMockGameState({ gameId: 'act-dvote', phase: 'DAY_VOTE', day: 2 });
    const dvTarget = controller.chooseVote(projectForAI(dayVoteState, 8));
    if (dvTarget !== null) {
      expect(dvTarget).toBeGreaterThanOrEqual(1);
      expect(dvTarget).toBeLessThanOrEqual(10);
      expect(dvTarget).not.toBe(8);
    }

    // 8. Death skills (hunter / black_wolf_king / sheriff_handover)
    const deathSkillState = buildMockGameState({
      gameId: 'act-dskill',
      phase: 'DAY_DEATH_SKILL',
      day: 2,
      pendingSkill: { skillType: 'black_wolf_king', seat: 2 },
    });
    const bwkTarget = controller.chooseDeathSkill(projectForAI(deathSkillState, 2), 'black_wolf_king');
    if (bwkTarget !== null) {
      expect(bwkTarget).not.toBe(2);
      expect(bwkTarget).toBeGreaterThanOrEqual(1);
      expect(bwkTarget).toBeLessThanOrEqual(10);
    }

    const handoverTarget = controller.chooseDeathSkill(projectForAI(deathSkillState, 4), 'sheriff_handover');
    if (handoverTarget !== null) {
      expect(handoverTarget).not.toBe(4);
    }

    // 9. Special day skill (Knight / White Wolf King)
    const daySkillState = buildMockGameState({ gameId: 'act-special', phase: 'DAY_SPEECH', day: 2 });
    const knightDecision = controller.decideSpecialDaySkill(projectForAI(daySkillState, 7));
    if (knightDecision !== null) {
      expect(knightDecision.type).toBe('knight_duel');
      expect(knightDecision.targetSeat).not.toBe(7);
    }
  });
});
