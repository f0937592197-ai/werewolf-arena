import { describe, expect, it } from 'vitest';
import type { AIView, RoleId, ServerPlayer } from '../shared/types';
import type { GameState } from '../server/engine/GameEngine';
import {
  BANNED_RAW_JARGON,
  containsSimplifiedChinese,
  normalizeToZhTW,
  replaceJargonWithPlainZhTW,
  verifySpeechAgainstHistory,
} from '../server/ai/FactChecker';
import {
  buildStructuredGameHistory,
  didSeatClaimRole,
  didSeatVoteFor,
  getClaimsForSeat,
  getPriorSpeechesToday,
  getSpeechesInPhase,
  getVoteHistoryForSeat,
  wasSeatEliminatedOnDay,
} from '../server/engine/GameHistoryLog';
import { buildAIReasoningContext } from '../server/ai/AIContextBuilder';
import { AIMemory } from '../server/ai/AIMemory';
import { generateAutonomousSpeech } from '../server/ai/AutonomousDialogueEngine';
import { AutonomousReasoner } from '../server/ai/AutonomousReasoner';

function createMockGameState(): GameState {
  const players: ServerPlayer[] = Array.from({ length: 10 }, (_, i) => ({
    id: `p_${i + 1}`,
    seat: i + 1,
    name: `玩家${i + 1}`,
    avatarId: i + 1,
    isAI: true,
    isConnected: true,
    isReady: true,
    isHost: i === 0,
    role: (i < 3 ? 'werewolf' : i === 3 ? 'seer' : i === 4 ? 'witch' : 'villager') as RoleId,
    camp: i < 3 ? 'wolf' : 'good',
    isAlive: true,
    isSheriff: i === 3,
    canVote: true,
  }));

  return {
    gameId: 'test-game-123',
    roomCode: 'TEST',
    boardId: 'classic_guard',
    rules: {
      hasSheriff: true,
      sheriffVoteWeight: 1.5,
      voteDisclosureMode: 'live_public',
      hasThief: false,
      thiefMustPickWolf: true,
      winCondition: 'side_kill',
      witchCanSelfSave: 'first_night_only',
      witchSameNightBothPotions: false,
      sameGuardSameSaveDies: true,
      guardConsecutiveSameTarget: false,
      wolfCanEmptyKill: true,
      blackWolfKingCanShootOnExile: true,
      blackWolfKingCanShootOnNightDeath: true,
      whiteWolfKingSelfDestruct: true,
      whiteWolfBlocksHunter: true,
      idiotRevealsOnExile: true,
      knightCanDuel: true,
      wolfBeautyCanCharm: true,
    },
    phase: 'DAY_SPEECH',
    day: 1,
    phaseDeadline: null,
    startedAt: Date.now() - 60000,
    endedAt: null,
    players,
    sheriffSeat: 4,
    sheriffCandidates: [1, 4],
    sheriffWithdrawn: [],
    sheriffBadgeDestroyed: false,
    sheriffDone: true,
    sheriffSignupResponses: {},
    sheriffHistory: [
      {
        day: 1,
        event: 'elected',
        toSeat: 4,
        note: '4號當選警長',
      },
    ],
    currentSpeakerSeat: 2,
    speechOrder: [4, 1, 2, 3, 5, 6, 7, 8, 9, 10],
    pkCandidates: [],
    lastWordsQueue: [],
    speeches: [
      {
        id: 'sp_1',
        day: 1,
        phase: 'DAY_SPEECH',
        seat: 4,
        playerName: '玩家4',
        content: '我是預言家，昨晚查驗1號是狼人',
        timestamp: 1000,
        isWolfChat: false,
        claim: {
          claimedRole: 'seer',
          checkedSeat: 1,
          checkResult: 'wolf',
          accusedSeats: [1],
          voteIntent: 1,
        },
      },
      {
        id: 'wolf_1',
        day: 1,
        phase: 'NIGHT_WOLF',
        seat: 1,
        playerName: '玩家1',
        content: '今晚砍4號',
        timestamp: 500,
        isWolfChat: true,
      },
    ],
    wolfChat: [],
    events: [
      {
        id: 'ev_1',
        day: 1,
        phase: 'DAY_ANNOUNCE',
        type: 'peaceful_night',
        text: '昨夜是個平安夜',
        timestamp: 800,
        isPublic: true,
      },
    ],
    voteHistory: [
      {
        day: 1,
        phase: 'SHERIFF_VOTE',
        votes: { 1: 1, 2: 1, 4: 4, 5: 4, 6: 4 },
        tally: { 1: 2, 4: 3 },
        resultSeat: 4,
        isTie: false,
      },
    ],
    deathHistory: [],
    currentVotes: {},
    thiefInfo: null,
    thiefChosenRole: null,
    thiefBuriedRole: null,
    buriedThiefRole: null,
    nightWolfVotes: {},
    currentNightWolfTarget: null,
    nightWolfBeautyActed: false,
    nightWolfBeautyTarget: null,
    wolfBeautyLastCharmedSeat: null,
    nightSeerTarget: null,
    seerChecks: [],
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
    playerStats: {},
    winner: null,
    winReason: '',
  };
}

describe('GameHistoryLog & FactChecker Tests', () => {
  it('buildStructuredGameHistory builds public structured history without leaking wolfChat', () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    expect(history.entries.length).toBeGreaterThan(0);
    // Ensure no wolfChat leaked in entries
    for (const entry of history.entries) {
      if (entry.type === 'speech') {
        expect(entry.speech?.id).not.toBe('wolf_1');
      }
    }

    // Speeches by seat
    expect(history.speechesBySeat[4].length).toBe(1);
    expect(history.speechesBySeat[1].length).toBe(0); // wolf_1 excluded

    // Claims by seat
    expect(history.claimsBySeat[4].length).toBe(1);
    expect(history.claimsBySeat[4][0].claim.claimedRole).toBe('seer');

    // Votes by seat
    expect(history.votesBySeat[1][0].targetSeat).toBe(1);
    expect(history.votesBySeat[5][0].targetSeat).toBe(4);
  });

  it('GameHistoryLog query helpers work accurately', () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    // didSeatVoteFor
    expect(didSeatVoteFor(history, 5, 4)).toBe(true);
    expect(didSeatVoteFor(history, 5, 1)).toBe(false);

    // didSeatClaimRole
    expect(didSeatClaimRole(history, 4, 'seer')).toBe(true);
    expect(didSeatClaimRole(history, 4, 'witch')).toBe(false);

    // getClaimsForSeat
    const claims4 = getClaimsForSeat(history, 4);
    expect(claims4.length).toBe(1);
    expect(claims4[0].claim.claimedRole).toBe('seer');

    // getVoteHistoryForSeat
    const votes5 = getVoteHistoryForSeat(history, 5);
    expect(votes5.length).toBe(1);
    expect(votes5[0].targetSeat).toBe(4);

    // wasSeatEliminatedOnDay
    expect(wasSeatEliminatedOnDay(history, 1)).toBe(false);

    // getSpeechesInPhase & getPriorSpeechesToday
    const speechesToday = getPriorSpeechesToday(history, 1, 2);
    expect(speechesToday.length).toBe(1);
    expect(speechesToday[0].seat).toBe(4);
  });

  it('FactChecker exports BANNED_RAW_JARGON and replaces them with natural Taiwanese phrasing', () => {
    expect(BANNED_RAW_JARGON).toContain('金水');
    expect(BANNED_RAW_JARGON).toContain('查殺');
    expect(BANNED_RAW_JARGON).toContain('表水');
    expect(BANNED_RAW_JARGON).toContain('歸票');
    expect(BANNED_RAW_JARGON).toContain('站邊');
    expect(BANNED_RAW_JARGON).toContain('衝票');
    expect(BANNED_RAW_JARGON).toContain('悍跳');
    expect(BANNED_RAW_JARGON).toContain('銀水');
    expect(BANNED_RAW_JARGON).toContain('倒鉤');
    expect(BANNED_RAW_JARGON).toContain('抗推');
    expect(BANNED_RAW_JARGON).toContain('警徽流');
    expect(BANNED_RAW_JARGON).toContain('退水');
    expect(BANNED_RAW_JARGON).toContain('自刀');

    const raw = '我給3號金水，建議大家站邊我並歸票查殺5號，不用抗推也不要衝票退水。';
    const replaced = replaceJargonWithPlainZhTW(raw);
    for (const jargon of BANNED_RAW_JARGON) {
      expect(replaced).not.toContain(jargon);
    }
  });

  it('FactChecker detects Simplified Chinese and normalizes to Traditional Taiwanese zh-TW', () => {
    expect(containsSimplifiedChinese('这是预言家的查验')).toBe(true);
    expect(containsSimplifiedChinese('這是預言家的查驗')).toBe(false);

    const simplified = '预言家查验杀狼人让大家决对支持';
    const normalized = normalizeToZhTW(simplified);
    expect(containsSimplifiedChinese(normalized)).toBe(false);
    expect(normalized).toContain('預言家');
    expect(normalized).toContain('查驗');
    expect(normalized).toContain('殺狼人');
  });

  it('verifySpeechAgainstHistory detects and corrects voting hallucinations', () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    const mockAiView: any = {
      mySeat: 2,
      players: state.players,
      publicState: { history },
      playerPrivate: { mySeat: 2, myRole: 'werewolf', myCamp: 'wolf' },
    };

    // Seat 5 voted for seat 4 in SHERIFF_VOTE, not seat 8!
    const hallucinatedSpeech = '5號先前投給8號，我覺得很可疑。';
    const result = verifySpeechAgainstHistory(hallucinatedSpeech, mockAiView, history);

    expect(result.hadHallucination).toBe(true);
    expect(result.corrections.length).toBeGreaterThan(0);
    expect(result.text).not.toContain('5號先前投給8號');
    expect(result.text).toContain('4號');
  });

  it('verifySpeechAgainstHistory detects and corrects false role declaration hallucinations', () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    const mockAiView: any = {
      mySeat: 2,
      players: state.players,
      publicState: { history },
      playerPrivate: { mySeat: 2, myRole: 'werewolf', myCamp: 'wolf' },
    };

    // Seat 8 never claimed witch!
    const hallucinatedSpeech = '8號說自己是女巫，大家小心。';
    const result = verifySpeechAgainstHistory(hallucinatedSpeech, mockAiView, history);

    expect(result.hadHallucination).toBe(true);
    expect(result.corrections.length).toBeGreaterThan(0);
    expect(result.text).not.toContain('8號說自己是女巫');
  });

  it('verifySpeechAgainstHistory detects and corrects claiming living player is dead', () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    const mockAiView: any = {
      mySeat: 2,
      players: state.players,
      publicState: { history },
      playerPrivate: { mySeat: 2, myRole: 'werewolf', myCamp: 'wolf' },
    };

    // Player 3 is alive!
    const hallucinatedSpeech = '3號已經出局了，我們看剩下的局勢。';
    const result = verifySpeechAgainstHistory(hallucinatedSpeech, mockAiView, history);

    expect(result.hadHallucination).toBe(true);
    expect(result.corrections.length).toBeGreaterThan(0);
    expect(result.text).not.toContain('3號已經出局了');
    expect(result.text).toContain('3號目前依然在場上');
  });

  it('generateAutonomousSpeech output passes fact-checking and contains zero banned jargon', async () => {
    const state = createMockGameState();
    const history = buildStructuredGameHistory(state);

    const mockAiView: any = {
      gameId: state.gameId,
      boardId: state.boardId,
      rules: state.rules,
      phase: state.phase,
      day: state.day,
      mySeat: 4,
      myRole: 'seer',
      myCamp: 'good',
      players: state.players,
      privateInfo: {
        mySeat: 4,
        myRole: 'seer',
        myCamp: 'good',
        seerChecks: [{ day: 1, targetSeat: 1, camp: 'wolf' }],
      },
      publicState: {
        ...state,
        history,
      },
      playerPrivate: {
        mySeat: 4,
        myRole: 'seer',
        myCamp: 'good',
        seerChecks: [{ day: 1, targetSeat: 1, camp: 'wolf' }],
      },
      teamPrivate: null,
      sheriffSeat: state.sheriffSeat,
      sheriffCandidates: state.sheriffCandidates,
      sheriffWithdrawn: state.sheriffWithdrawn,
      sheriffBadgeDestroyed: false,
      currentSpeakerSeat: 4,
      pkCandidates: [],
      speeches: state.speeches,
      wolfChat: [],
      events: state.events,
      voteHistory: state.voteHistory,
      deathHistory: state.deathHistory,
      history,
    };

    const memory = new AIMemory(state.gameId, 4, 'seer', 'good');
    const ctx = buildAIReasoningContext(mockAiView, memory);
    const reasoner = new AutonomousReasoner();
    const plan = reasoner.analyze(ctx, memory);

    const speech = await generateAutonomousSpeech(ctx, plan, memory);
    expect(speech.content.length).toBeGreaterThan(10);

    for (const jargon of BANNED_RAW_JARGON) {
      expect(speech.content).not.toContain(jargon);
    }
    expect(containsSimplifiedChinese(speech.content)).toBe(false);
  });
});
