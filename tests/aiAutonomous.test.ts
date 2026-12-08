import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BOARDS } from '../shared/boards';
import { getRoleDef } from '../shared/roles';
import type {
  AIView,
  RoleId,
  ServerPlayer,
  SpeechMessage,
  VoteRoundRecord,
} from '../shared/types';
import { AI_VOICE_IDS } from '../shared/voices';
import {
  assertStrictFourLayerIsolation,
  buildAIReasoningContext,
} from '../server/ai/AIContextBuilder';
import { AIController } from '../server/ai/AIController';
import { AIMemory } from '../server/ai/AIMemory';
import { composeLocalSpeech } from '../server/ai/AutonomousDialogueEngine';
import { AutonomousReasoner } from '../server/ai/AutonomousReasoner';
import type { GameState } from '../server/engine/GameEngine';
import { isWolfRole } from '../server/engine/RoleEngine';
import { projectForAI } from '../server/engine/StateProjector';

const CJK_REGEX = /[\u4e00-\u9fff]/;

const BANNED_TEMPLATE_PATTERNS: RegExp[] = [
  /我認為\s*\d+\s*號是狼人/,
  /我今天建議歸票\s*\d+\s*號/,
  /我的分析如下/,
  /我覺得\s*\d+\s*號比較像好人/,
];

function buildScenarioState(overrides: Partial<GameState> = {}): GameState {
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
      id: `auto_${seat}`,
      seat,
      name: `AI選手${seat}`,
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
      reconnectToken: `tok-${seat}`,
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
    gameId: 'auto-reason-test',
    roomCode: 'AUTO01',
    boardId: 'advanced_knight_mix',
    rules: { ...BOARDS.advanced_knight_mix.defaultRules },
    phase: 'DAY_SPEECH',
    day: 1,
    phaseDeadline: Date.now() + 30_000,
    startedAt: Date.now() - 20_000,
    endedAt: null,
    players,
    sheriffSeat: null,
    sheriffCandidates: [],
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
        id: 'wc-auto-1',
        day: 1,
        phase: 'NIGHT_WOLF',
        seat: 1,
        playerName: 'AI選手1',
        content: '今晚刀 9號，大家白天視角分散開。',
        timestamp: Date.now() - 10_000,
        isWolfChat: true,
      },
    ],
    events: [
      {
        id: 'ev-pub-peace',
        day: 1,
        phase: 'DAY_ANNOUNCE',
        type: 'peaceful_night',
        text: '昨晚是個平安夜。',
        timestamp: Date.now() - 4000,
        isPublic: true,
      },
      {
        id: 'ev-secret-admin',
        day: 1,
        phase: 'NIGHT_SEER',
        type: 'system',
        text: '[SERVER SECRET] 4號驗1號為狼',
        timestamp: Date.now() - 3000,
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
    nightWolfVotes: { 1: 9, 2: 9, 3: 9 },
    currentNightWolfTarget: 9,
    nightWolfBeautyActed: false,
    nightWolfBeautyTarget: null,
    wolfBeautyLastCharmedSeat: null,
    nightSeerTarget: null,
    seerChecks: [{ day: 1, targetSeat: 1, camp: 'wolf' }],
    witchHasAntidote: true,
    witchHasPoison: true,
    nightWitchActed: false,
    nightWitchSave: false,
    nightWitchPoisonTarget: null,
    nightGuardActed: false,
    nightGuardTarget: null,
    guardLastGuardedSeat: null,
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

describe('Zero Fixed Personality Presets & Strict 4-Layer AI Isolation', () => {
  it('verifies legacy personalities.ts is removed and zero personality fields exist in AIView or AIReasoningContext', () => {
    const legacyPath = path.resolve(process.cwd(), 'server/ai/personalities.ts');
    expect(fs.existsSync(legacyPath)).toBe(false);

    const state = buildScenarioState();
    for (let seat = 1; seat <= 10; seat++) {
      const view = projectForAI(state, seat);
      const serializedView = JSON.stringify(view);
      expect(serializedView).not.toContain('aiPersonality');
      expect(serializedView).not.toContain('myPersonality');

      const memory = new AIMemory(state.gameId, seat, view.myRole, view.myCamp);
      const ctx = buildAIReasoningContext(view, memory);
      assertStrictFourLayerIsolation(ctx);

      if (isWolfRole(view.myRole)) {
        expect(ctx.teamPrivate).not.toBeNull();
        expect(ctx.teamPrivate!.wolfTeammates.length).toBe(2);
      } else {
        expect(ctx.teamPrivate).toBeNull();
        expect(ctx.memory.privateFacts.wolfTeammates.size).toBe(0);
        const serializedCtx = JSON.stringify(ctx);
        expect(serializedCtx).not.toContain('SERVER SECRET');
        expect(serializedCtx).not.toContain('wolfChat');
        expect(serializedCtx).not.toContain('black_wolf_king');
        expect(serializedCtx).not.toContain('wolf_beauty');
      }
    }
  });

  it('rejects any non-wolf AIView that illegally contains teamPrivate or non-public events', () => {
    const state = buildScenarioState();
    const villagerView = projectForAI(state, 8);
    const villagerMemory = new AIMemory(state.gameId, 8, 'villager', 'good');

    const tamperedTeamView: AIView = {
      ...villagerView,
      teamPrivate: {
        wolfTeammates: [{ seat: 1, role: 'werewolf' }],
        wolfChat: [],
      },
    };
    expect(() => buildAIReasoningContext(tamperedTeamView, villagerMemory)).toThrow(/teamPrivate/);

    const tamperedEventCtx = buildAIReasoningContext(villagerView, villagerMemory);
    tamperedEventCtx.publicState.events.push({
      id: 'leak-1',
      day: 1,
      phase: 'NIGHT_SEER',
      type: 'system',
      text: 'LEAKED',
      timestamp: Date.now(),
      isPublic: false,
    });
    expect(() => assertStrictFourLayerIsolation(tamperedEventCtx)).toThrow(/非公開事件/);
  });
});

describe('AIMemory + AutonomousReasoner Opinion Revision (beliefShifts)', () => {
  it('revises suspicion downward and records beliefShifts when a suspect later votes out a wolf and defends logically', () => {
    const state = buildScenarioState({ day: 1, phase: 'DAY_SPEECH' });
    const memory = new AIMemory(state.gameId, 8, 'villager', 'good');
    const reasoner = new AutonomousReasoner();

    // Step 1: Seat 3 initially attacks us (Seat 8, confirmed good) -> Seat 8 suspects Seat 3
    state.speeches.push({
      id: 's-suspect-1',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 3,
      playerName: 'AI選手3',
      content: '我覺得 8號發言不太自然，先記一筆嫌疑。',
      timestamp: Date.now(),
      claim: { accusedSeats: [8] },
    });
    reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    const suspectProbAfterAttack = memory.getHypothesis(3).wolfProbability;
    expect(suspectProbAfterAttack).toBeGreaterThan(55);

    // Step 2: Seat 1 falsely claims Seer checking us (Seat 8) as wolf -> Seat 1 is confirmed wolf!
    state.speeches.push({
      id: 's-fake-seer-1',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 1,
      playerName: 'AI選手1',
      content: '我預言家，昨晚驗 8號查殺！',
      timestamp: Date.now() + 50,
      claim: {
        claimedRole: 'seer',
        checkedSeat: 8,
        checkResult: 'wolf',
        accusedSeats: [8],
      },
    });
    reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    expect(memory.getHypothesis(1).wolfProbability).toBeGreaterThanOrEqual(95);

    // Step 3: On Day 1 Vote, Seat 3 votes to exile confirmed wolf Seat 1!
    // And on Day 2, Seat 3 gives a clear, substantive speech supporting confirmed-good Seat 8 and pressing wolves.
    state.voteHistory.push({
      day: 1,
      phase: 'DAY_VOTE',
      votes: { 1: 8, 2: 8, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 },
      tally: { 1: 8, 8: 2 },
      resultSeat: 1,
      isTie: false,
    });
    state.players[0].isAlive = false;
    state.day = 2;
    state.speeches.push({
      id: 's-credible-3',
      day: 2,
      phase: 'DAY_SPEECH',
      seat: 3,
      playerName: 'AI選手3',
      content:
        '昨天我看清 1號查殺 8號明顯作假，所以我直接跟票把 1號送出去，今天看 8號視角其實很乾淨，我收 8號進好人坑並往 2號追查。',
      timestamp: Date.now() + 200,
      claim: {
        defendedSeats: [8],
        accusedSeats: [1, 2],
      },
    });

    const plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    const revisedProb = memory.getHypothesis(3).wolfProbability;

    expect(revisedProb).toBeLessThan(suspectProbAfterAttack);
    const downwardShiftsFor3 = memory.beliefShifts.filter(
      (b) => b.seat === 3 && b.toProb < b.fromProb
    );
    expect(downwardShiftsFor3.length).toBeGreaterThan(0);
    expect(downwardShiftsFor3[0].reason.length).toBeGreaterThan(0);
    expect(plan.beliefShiftsThisTurn.some((b) => b.seat === 3 && b.toProb < b.fromProb)).toBe(true);
  });

  it('revises suspicion upward and records beliefShifts when a previously trusted player contradicts known facts', () => {
    const state = buildScenarioState({ day: 1, phase: 'DAY_SPEECH' });
    const memory = new AIMemory(state.gameId, 8, 'villager', 'good');
    const reasoner = new AutonomousReasoner();

    // Seat 1 falsely checks Seat 8 as wolf (confirmed wolf to Seat 8)
    state.speeches.push({
      id: 't-fake-1',
      day: 1,
      phase: 'DAY_SPEECH',
      seat: 1,
      playerName: 'AI選手1',
      content: '我預言家驗 8號是狼！',
      timestamp: Date.now(),
      claim: {
        claimedRole: 'seer',
        checkedSeat: 8,
        checkResult: 'wolf',
        accusedSeats: [8],
      },
    });
    // Seat 6 votes out confirmed wolf Seat 1 -> Seat 8 trusts Seat 6!
    const voteRound: VoteRoundRecord = {
      day: 1,
      phase: 'DAY_VOTE',
      votes: { 1: 8, 2: 8, 3: 8, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 },
      tally: { 1: 7, 8: 3 },
      resultSeat: 1,
      isTie: false,
    };
    state.voteHistory.push(voteRound);
    reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);

    const trustedProbBefore = memory.getHypothesis(6).wolfProbability;
    expect(trustedProbBefore).toBeLessThan(40);
    expect(memory.previouslyTrusted.has(6)).toBe(true);

    // Day 2: Seat 6 suddenly defends confirmed wolf Seat 1 and falsely claims Seer checking Seat 8 as wolf!
    state.day = 2;
    const contradictionSpeech: SpeechMessage = {
      id: 't-contradict-6',
      day: 2,
      phase: 'DAY_SPEECH',
      seat: 6,
      playerName: 'AI選手6',
      content: '其實我才是預言家，昨晚我驗了 8號也是查殺，1號昨天可能沒看錯！',
      timestamp: Date.now() + 300,
      claim: {
        claimedRole: 'seer',
        checkedSeat: 8,
        checkResult: 'wolf',
        defendedSeats: [1],
        accusedSeats: [8],
      },
    };
    state.speeches.push(contradictionSpeech);

    const plan = reasoner.analyze(buildAIReasoningContext(projectForAI(state, 8), memory), memory);
    const raisedProb = memory.getHypothesis(6).wolfProbability;

    expect(raisedProb).toBeGreaterThan(trustedProbBefore);
    expect(raisedProb).toBeGreaterThanOrEqual(90);
    const upwardShifts = memory.beliefShifts.filter(
      (b) => b.seat === 6 && b.toProb > b.fromProb
    );
    expect(upwardShifts.length).toBeGreaterThan(0);
    expect(upwardShifts[0].reason.length).toBeGreaterThan(0);
    expect(plan.beliefShiftsThisTurn.some((b) => b.seat === 6 && b.toProb > b.fromProb)).toBe(true);
  });
});

describe('AutonomousDialogueEngine Non-Template Variety & Situational Length', () => {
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

  it('produces varied Traditional Chinese speeches with zero banned static templates and avoids repeating openings', async () => {
    const controller = new AIController();
    const speeches: string[] = [];

    // Collect speeches across multiple days/situations for seat 8
    const state = buildScenarioState({ day: 1, phase: 'DAY_SPEECH', speeches: [] });
    const s1 = await controller.generateSpeech(projectForAI(state, 8));
    speeches.push(s1.content);

    // Day 2 with contested Seers & votes
    state.day = 2;
    state.speeches.push(
      {
        id: 'dlg-1',
        day: 1,
        phase: 'DAY_SPEECH',
        seat: 4,
        playerName: 'AI選手4',
        content: '我是真預言家，昨晚驗 8號金水。',
        timestamp: Date.now(),
        claim: { claimedRole: 'seer', checkedSeat: 8, checkResult: 'good', defendedSeats: [8] },
      },
      {
        id: 'dlg-2',
        day: 1,
        phase: 'DAY_SPEECH',
        seat: 1,
        playerName: 'AI選手1',
        content: '我才是預言家，昨晚驗 8號查殺！',
        timestamp: Date.now() + 50,
        claim: { claimedRole: 'seer', checkedSeat: 8, checkResult: 'wolf', accusedSeats: [8] },
      }
    );
    state.voteHistory.push({
      day: 1,
      phase: 'DAY_VOTE',
      votes: { 1: 8, 2: 8, 3: 8, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1, 9: 1, 10: 1 },
      tally: { 1: 7, 8: 3 },
      resultSeat: 1,
      isTie: false,
    });
    const s2 = await controller.generateSpeech(projectForAI(state, 8));
    speeches.push(s2.content);

    // Day 3 with new vote & belief revision
    state.day = 3;
    state.speeches.push({
      id: 'dlg-3',
      day: 2,
      phase: 'DAY_SPEECH',
      seat: 2,
      playerName: 'AI選手2',
      content: '我這輪保 1號，打 8號。',
      timestamp: Date.now() + 100,
      claim: { defendedSeats: [1], accusedSeats: [8] },
    });
    const s3 = await controller.generateSpeech(projectForAI(state, 8));
    speeches.push(s3.content);

    for (const content of speeches) {
      expect(CJK_REGEX.test(content)).toBe(true);
      for (const banned of BANNED_TEMPLATE_PATTERNS) {
        expect(banned.test(content)).toBe(false);
      }
    }

    // Verify speeches differ and memory recorded unique openings
    expect(new Set(speeches).size).toBe(3);
    const snap = controller.getMemorySnapshot(state.gameId, 8);
    expect(snap).not.toBeNull();
    expect(snap!.myPastSpeeches).toHaveLength(3);
    expect(new Set(snap!.usedOpenings).size).toBe(snap!.usedOpenings.length);

    controller.clearGame(state.gameId);
  });

  it('varies speech targetLength and actual output length: short on scarce info vs detailed on complex defense/analysis', () => {
    const reasoner = new AutonomousReasoner();

    // 1. Scarce info: Day 1, zero prior speeches, zero votes, zero pressure
    const scarceState = buildScenarioState({
      gameId: 'len-scarce',
      day: 1,
      phase: 'DAY_SPEECH',
      speeches: [],
      voteHistory: [],
      pkCandidates: [],
    });
    const scarceMem = new AIMemory('len-scarce', 9, 'villager', 'good');
    const scarceCtx = buildAIReasoningContext(projectForAI(scarceState, 9), scarceMem);
    const scarcePlan = reasoner.analyze(scarceCtx, scarceMem);
    const scarceSpeech = composeLocalSpeech(scarceCtx, scarcePlan);

    expect(scarcePlan.infoRichness).toBe('scarce');
    expect(scarcePlan.targetLength).toBe('short');

    // 2. Complex defense / analysis: Day 2, in PK + accused by multiple players + contested Seers + votes
    const complexState = buildScenarioState({
      gameId: 'len-detailed',
      day: 2,
      phase: 'DAY_PK_SPEECH',
      pkCandidates: [9, 2],
      speeches: [
        {
          id: 'cx-1',
          day: 1,
          phase: 'DAY_SPEECH',
          seat: 4,
          playerName: 'AI選手4',
          content: '我是真預言家，首夜驗 8號金水，次夜驗 2號查殺。',
          timestamp: Date.now(),
          claim: { claimedRole: 'seer', checkedSeat: 2, checkResult: 'wolf', accusedSeats: [2] },
        },
        {
          id: 'cx-2',
          day: 1,
          phase: 'DAY_SPEECH',
          seat: 1,
          playerName: 'AI選手1',
          content: '我才是預言家，昨晚驗 9號查殺！',
          timestamp: Date.now() + 20,
          claim: { claimedRole: 'seer', checkedSeat: 9, checkResult: 'wolf', accusedSeats: [9] },
        },
        {
          id: 'cx-3',
          day: 2,
          phase: 'DAY_SPEECH',
          seat: 2,
          playerName: 'AI選手2',
          content: '我跟 1號視角一致，今天歸票 9號。',
          timestamp: Date.now() + 40,
          claim: { accusedSeats: [9], defendedSeats: [1] },
        },
      ],
      voteHistory: [
        {
          day: 1,
          phase: 'DAY_VOTE',
          votes: { 1: 9, 2: 9, 3: 9, 4: 2, 5: 2, 6: 2, 7: 9, 8: 2, 9: 2, 10: 9 },
          tally: { 2: 5, 9: 5 },
          resultSeat: null,
          isTie: true,
          tiedSeats: [2, 9],
        },
      ],
    });
    const complexMem = new AIMemory('len-detailed', 9, 'villager', 'good');
    const complexCtx = buildAIReasoningContext(projectForAI(complexState, 9), complexMem);
    const complexPlan = reasoner.analyze(complexCtx, complexMem);
    const complexSpeech = composeLocalSpeech(complexCtx, complexPlan);

    expect(complexPlan.underPressure).toBe(true);
    expect(complexPlan.targetLength).toBe('detailed');
    expect(complexSpeech.content.length).toBeGreaterThan(scarceSpeech.content.length);
  });
});

describe('Autonomous AI Gameplay Capabilities (Night Abilities, Sheriff & Day Voting)', () => {
  it('executes valid night abilities, Sheriff signup/vote, and Day voting without personality presets', () => {
    const controller = new AIController();

    // Wolf kill
    const wolfAction = controller.chooseNightAction(
      projectForAI(buildScenarioState({ phase: 'NIGHT_WOLF', wolfChat: [] }), 1)
    );
    expect(wolfAction.actionType).toBe('wolf_kill');
    expect([1, 2, 3]).not.toContain(wolfAction.targetSeat);

    // Seer check
    const seerAction = controller.chooseNightAction(
      projectForAI(buildScenarioState({ phase: 'NIGHT_SEER', day: 2 }), 4)
    );
    expect(seerAction.actionType).toBe('seer_check');
    expect(seerAction.targetSeat).not.toBe(4);
    expect(seerAction.targetSeat).not.toBe(1);

    // Witch action
    const witchAction = controller.chooseNightAction(
      projectForAI(buildScenarioState({ phase: 'NIGHT_WITCH', currentNightWolfTarget: 9 }), 5)
    );
    expect(witchAction.actionType).toBe('witch_action');

    // Guard action
    const guardAction = controller.chooseNightAction(
      projectForAI(buildScenarioState({ phase: 'NIGHT_GUARD', guardLastGuardedSeat: 8 }), 6)
    );
    expect(guardAction.actionType).toBe('guard_protect');
    expect(guardAction.targetSeat).not.toBe(8);

    // Sheriff signup & vote
    const signup = controller.decideSheriffSignup(
      projectForAI(buildScenarioState({ phase: 'SHERIFF_SIGNUP' }), 4)
    );
    expect(typeof signup).toBe('boolean');

    const sheriffVote = controller.chooseVote(
      projectForAI(
        buildScenarioState({ phase: 'SHERIFF_VOTE', sheriffCandidates: [1, 4] }),
        8
      )
    );
    if (sheriffVote !== null) {
      expect([1, 4]).toContain(sheriffVote);
    }

    // Day vote
    const dayVote = controller.chooseVote(
      projectForAI(buildScenarioState({ phase: 'DAY_VOTE', day: 2 }), 8)
    );
    if (dayVote !== null) {
      expect(dayVote).toBeGreaterThanOrEqual(1);
      expect(dayVote).toBeLessThanOrEqual(10);
      expect(dayVote).not.toBe(8);
    }
  });
});
