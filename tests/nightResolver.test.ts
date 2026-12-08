import { describe, expect, it } from 'vitest';
import { BOARDS, DEFAULT_RULE_MODULES } from '../shared/boards';
import type { RoleId, RuleModules, ServerPlayer } from '../shared/types';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { resolveNight } from '../server/engine/NightResolver';
import { canGuardTarget, canWitchSelfSave, getCamp, isWolfRole } from '../server/engine/RoleEngine';

function createMockPlayers(roles?: RoleId[]): ServerPlayer[] {
  const defaultRoles: RoleId[] = roles ?? [
    'werewolf',
    'werewolf',
    'werewolf',
    'seer',
    'witch',
    'hunter',
    'guard',
    'villager',
    'villager',
    'villager',
  ];
  return defaultRoles.map((role, idx) => ({
    id: `p_${idx + 1}`,
    seat: idx + 1,
    name: `玩家${idx + 1}`,
    avatarId: idx + 1,
    isAI: false,
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
    role,
    camp: getCamp(role),
    isAlive: true,
    isSheriff: false,
    canVote: true,
  }));
}

function makeInitialPlayers(): InitialPlayerInput[] {
  return Array.from({ length: 10 }, (_, idx) => ({
    id: `p_${idx + 1}`,
    seat: idx + 1,
    name: `玩家${idx + 1}`,
    avatarId: idx + 1,
    isAI: false,
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
  }));
}

function createClassicEngine(ruleOverrides: Partial<RuleModules> = {}): GameEngine {
  const engine = new GameEngine({
    gameId: `night-test-${Math.random().toString(36).slice(2)}`,
    roomCode: 'NGHT01',
    boardId: 'classic_guard',
    rules: {
      hasSheriff: false,
      ...ruleOverrides,
    },
    players: makeInitialPlayers(),
  });
  engine.startGame();
  engine.proceedFromRoleAssignment();
  return engine;
}

function getSeatsByRole(engine: GameEngine, role: RoleId): number[] {
  return engine
    .getState()
    .players.filter((p) => p.role === role)
    .map((p) => p.seat);
}

function getWolfSeats(engine: GameEngine): number[] {
  return engine
    .getState()
    .players.filter((p) => p.isAlive && isWolfRole(p.role))
    .map((p) => p.seat);
}

describe('NightResolver pure resolution rules', () => {
  const baseRules: RuleModules = {
    ...BOARDS.classic_guard.defaultRules,
  };

  it('resolves a standard wolf kill', () => {
    const players = createMockPlayers();
    const res = resolveNight(
      {
        wolfVotes: { 1: 8, 2: 8, 3: 9 },
        wolfBeautyTarget: null,
        seerTarget: 1,
        witchSave: false,
        witchPoisonTarget: null,
        guardTarget: null,
      },
      players,
      baseRules
    );

    expect(res.wolfTarget).toBe(8);
    expect(res.deaths).toEqual([{ seat: 8, cause: 'wolf_kill' }]);
    expect(res.savedByWitch).toBe(false);
    expect(res.blockedByGuard).toBe(false);
    expect(res.sameGuardSave).toBe(false);
    expect(res.seerResult).toEqual({ targetSeat: 1, camp: 'wolf' });
  });

  it('resolves wolf empty kill (null) as a peaceful night', () => {
    const players = createMockPlayers();
    const res = resolveNight(
      {
        wolfVotes: { 1: null, 2: null, 3: null },
        wolfBeautyTarget: null,
        seerTarget: 4,
        witchSave: false,
        witchPoisonTarget: null,
        guardTarget: 5,
      },
      players,
      { ...baseRules, wolfCanEmptyKill: true }
    );

    expect(res.wolfTarget).toBeNull();
    expect(res.deaths).toEqual([]);
    expect(res.blockedByGuard).toBe(false);
    expect(res.savedByWitch).toBe(false);
  });

  it('blocks wolf kill when Guard protects the target', () => {
    const players = createMockPlayers();
    const res = resolveNight(
      {
        wolfVotes: { 1: 4, 2: 4, 3: 4 },
        wolfBeautyTarget: null,
        seerTarget: 2,
        witchSave: false,
        witchPoisonTarget: null,
        guardTarget: 4,
      },
      players,
      baseRules
    );

    expect(res.wolfTarget).toBe(4);
    expect(res.blockedByGuard).toBe(true);
    expect(res.savedByWitch).toBe(false);
    expect(res.sameGuardSave).toBe(false);
    expect(res.deaths).toEqual([]);
  });

  it('saves wolf kill when Witch uses antidote', () => {
    const players = createMockPlayers();
    const res = resolveNight(
      {
        wolfVotes: { 1: 6, 2: 6, 3: 6 },
        wolfBeautyTarget: null,
        seerTarget: null,
        witchSave: true,
        witchPoisonTarget: null,
        guardTarget: 9,
      },
      players,
      baseRules
    );

    expect(res.wolfTarget).toBe(6);
    expect(res.savedByWitch).toBe(true);
    expect(res.blockedByGuard).toBe(false);
    expect(res.deaths).toEqual([]);
  });

  it('kills guarded target with Witch poison (poison ignores guard)', () => {
    const players = createMockPlayers();
    const res = resolveNight(
      {
        wolfVotes: { 1: 8, 2: 8, 3: 8 },
        wolfBeautyTarget: null,
        seerTarget: null,
        witchSave: false,
        witchPoisonTarget: 9,
        guardTarget: 9,
      },
      players,
      baseRules
    );

    expect(res.deaths).toEqual([
      { seat: 8, cause: 'wolf_kill' },
      { seat: 9, cause: 'witch_poison' },
    ]);

    // Also verify when guard blocks wolf kill on seat 9 AND witch poisons seat 9
    const resSame = resolveNight(
      {
        wolfVotes: { 1: 9, 2: 9, 3: 9 },
        wolfBeautyTarget: null,
        seerTarget: null,
        witchSave: false,
        witchPoisonTarget: 9,
        guardTarget: 9,
      },
      players,
      baseRules
    );
    expect(resSame.blockedByGuard).toBe(true);
    expect(resSame.deaths).toEqual([{ seat: 9, cause: 'witch_poison' }]);
  });

  it('handles 同守同救 (sameGuardSameSaveDies: true dies vs false survives)', () => {
    const players = createMockPlayers();
    const input = {
      wolfVotes: { 1: 4, 2: 4, 3: 4 },
      wolfBeautyTarget: null,
      seerTarget: null,
      witchSave: true,
      witchPoisonTarget: null,
      guardTarget: 4,
    };

    const diesRes = resolveNight(input, players, {
      ...baseRules,
      sameGuardSameSaveDies: true,
    });
    expect(diesRes.sameGuardSave).toBe(true);
    expect(diesRes.deaths).toEqual([{ seat: 4, cause: 'same_guard_save' }]);

    const survivesRes = resolveNight(input, players, {
      ...baseRules,
      sameGuardSameSaveDies: false,
    });
    expect(survivesRes.sameGuardSave).toBe(true);
    expect(survivesRes.deaths).toEqual([]);
  });

  it('resolves multi-death nights sorted by seat and prioritizes witch_poison on same target', () => {
    const players = createMockPlayers();

    // Wolf kills seat 10, Witch poisons seat 2 -> both die sorted [2, 10]
    const multiRes = resolveNight(
      {
        wolfVotes: { 1: 10, 2: 10, 3: 10 },
        wolfBeautyTarget: null,
        seerTarget: null,
        witchSave: false,
        witchPoisonTarget: 2,
        guardTarget: null,
      },
      players,
      baseRules
    );
    expect(multiRes.deaths).toEqual([
      { seat: 2, cause: 'witch_poison' },
      { seat: 10, cause: 'wolf_kill' },
    ]);

    // Wolf kills seat 8 AND Witch poisons seat 8 -> single death with witch_poison
    const overlapRes = resolveNight(
      {
        wolfVotes: { 1: 8, 2: 8, 3: 8 },
        wolfBeautyTarget: null,
        seerTarget: null,
        witchSave: false,
        witchPoisonTarget: 8,
        guardTarget: null,
      },
      players,
      baseRules
    );
    expect(overlapRes.deaths).toEqual([{ seat: 8, cause: 'witch_poison' }]);
  });
});

describe('RoleEngine & GameEngine Night Rule Enforcement', () => {
  it('enforces consecutive guard target rejection via RoleEngine and GameEngine', () => {
    expect(canGuardTarget(5, 5, { ...DEFAULT_RULE_MODULES, guardConsecutiveSameTarget: false })).toBe(false);
    expect(canGuardTarget(6, 5, { ...DEFAULT_RULE_MODULES, guardConsecutiveSameTarget: false })).toBe(true);
    expect(canGuardTarget(null, 5, { ...DEFAULT_RULE_MODULES, guardConsecutiveSameTarget: false })).toBe(true);
    expect(canGuardTarget(5, 5, { ...DEFAULT_RULE_MODULES, guardConsecutiveSameTarget: true })).toBe(true);

    const engine = createClassicEngine({ guardConsecutiveSameTarget: false });
    const wolves = getWolfSeats(engine);
    const seerSeat = getSeatsByRole(engine, 'seer')[0];
    const witchSeat = getSeatsByRole(engine, 'witch')[0];
    const guardSeat = getSeatsByRole(engine, 'guard')[0];
    const villagerSeat = getSeatsByRole(engine, 'villager')[0];

    // Night 1: Wolves empty kill, Seer checks, Witch skips, Guard protects villagerSeat
    for (const w of wolves) {
      expect(engine.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null }).ok).toBe(true);
    }
    expect(engine.submitNightAction(seerSeat, { actionType: 'seer_check', targetSeat: wolves[0] }).ok).toBe(true);
    expect(
      engine.submitNightAction(witchSeat, {
        actionType: 'witch_action',
        witchUseAntidote: false,
        witchPoisonTarget: null,
      }).ok
    ).toBe(true);
    expect(engine.submitNightAction(guardSeat, { actionType: 'guard_protect', targetSeat: villagerSeat }).ok).toBe(true);

    // Day 1: peaceful night -> speeches -> all abstain -> Night 2
    expect(engine.getState().phase).toBe('DAY_SPEECH');
    while (engine.getState().phase === 'DAY_SPEECH') {
      const speaker = engine.getSpeechTurnSeat()!;
      expect(engine.endSpeech(speaker).ok).toBe(true);
    }
    expect(engine.getState().phase).toBe('DAY_VOTE');
    for (const voter of engine.getPendingSeats()) {
      expect(engine.submitVote(voter, null).ok).toBe(true);
    }

    // Night 2
    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    expect(engine.getState().day).toBe(2);
    for (const w of wolves) {
      expect(engine.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null }).ok).toBe(true);
    }
    expect(engine.submitNightAction(seerSeat, { actionType: 'seer_check', targetSeat: wolves[1] }).ok).toBe(true);
    expect(
      engine.submitNightAction(witchSeat, {
        actionType: 'witch_action',
        witchUseAntidote: false,
        witchPoisonTarget: null,
      }).ok
    ).toBe(true);

    expect(engine.getState().phase).toBe('NIGHT_GUARD');
    // Guarding same villagerSeat on Night 2 MUST fail
    const consecutiveFail = engine.submitNightAction(guardSeat, {
      actionType: 'guard_protect',
      targetSeat: villagerSeat,
    });
    expect(consecutiveFail.ok).toBe(false);
    expect(engine.getState().phase).toBe('NIGHT_GUARD');

    // Empty guard (null) succeeds
    const emptyGuardOk = engine.submitNightAction(guardSeat, {
      actionType: 'guard_protect',
      targetSeat: null,
    });
    expect(emptyGuardOk.ok).toBe(true);
  });

  it('enforces wolf empty kill rule (wolfCanEmptyKill true vs false)', () => {
    const engineNoEmpty = createClassicEngine({ wolfCanEmptyKill: false });
    const wolf = getWolfSeats(engineNoEmpty)[0];
    const res = engineNoEmpty.submitNightAction(wolf, {
      actionType: 'wolf_kill',
      targetSeat: null,
    });
    expect(res.ok).toBe(false);

    const engineAllowEmpty = createClassicEngine({ wolfCanEmptyKill: true });
    const wolves = getWolfSeats(engineAllowEmpty);
    for (const w of wolves) {
      expect(engineAllowEmpty.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null }).ok).toBe(true);
    }
    expect(engineAllowEmpty.getState().currentNightWolfTarget).toBeNull();
  });

  it('enforces witch self-save rules (first_night_only, always, never) and single-potion-per-night', () => {
    expect(canWitchSelfSave(1, { ...DEFAULT_RULE_MODULES, witchCanSelfSave: 'first_night_only' })).toBe(true);
    expect(canWitchSelfSave(2, { ...DEFAULT_RULE_MODULES, witchCanSelfSave: 'first_night_only' })).toBe(false);
    expect(canWitchSelfSave(1, { ...DEFAULT_RULE_MODULES, witchCanSelfSave: 'always' })).toBe(true);
    expect(canWitchSelfSave(3, { ...DEFAULT_RULE_MODULES, witchCanSelfSave: 'always' })).toBe(true);
    expect(canWitchSelfSave(1, { ...DEFAULT_RULE_MODULES, witchCanSelfSave: 'never' })).toBe(false);

    // 1. witchCanSelfSave: 'never' rejects Night 1 self-save
    const engineNever = createClassicEngine({ witchCanSelfSave: 'never' });
    const wolvesNever = getWolfSeats(engineNever);
    const seerNever = getSeatsByRole(engineNever, 'seer')[0];
    const witchNever = getSeatsByRole(engineNever, 'witch')[0];

    for (const w of wolvesNever) {
      engineNever.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: witchNever });
    }
    engineNever.submitNightAction(seerNever, { actionType: 'seer_check', targetSeat: wolvesNever[0] });
    expect(engineNever.getState().phase).toBe('NIGHT_WITCH');

    const failSelfSave = engineNever.submitNightAction(witchNever, {
      actionType: 'witch_action',
      witchUseAntidote: true,
      witchPoisonTarget: null,
    });
    expect(failSelfSave.ok).toBe(false);

    // 2. witchCanSelfSave: 'first_night_only' allows Night 1 self-save, rejects Night 2 self-save
    const engineFirstOnly = createClassicEngine({
      witchCanSelfSave: 'first_night_only',
      witchSameNightBothPotions: false,
    });
    const wolvesF = getWolfSeats(engineFirstOnly);
    const seerF = getSeatsByRole(engineFirstOnly, 'seer')[0];
    const witchF = getSeatsByRole(engineFirstOnly, 'witch')[0];
    const guardF = getSeatsByRole(engineFirstOnly, 'guard')[0];

    // Night 1: wolves kill witch
    for (const w of wolvesF) {
      engineFirstOnly.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: witchF });
    }
    engineFirstOnly.submitNightAction(seerF, { actionType: 'seer_check', targetSeat: wolvesF[0] });

    // Same night both potions rejected when witchSameNightBothPotions = false
    const bothPotionsRes = engineFirstOnly.submitNightAction(witchF, {
      actionType: 'witch_action',
      witchUseAntidote: true,
      witchPoisonTarget: wolvesF[0],
    });
    expect(bothPotionsRes.ok).toBe(false);

    // Night 1 self-save succeeds
    const selfSaveNight1 = engineFirstOnly.submitNightAction(witchF, {
      actionType: 'witch_action',
      witchUseAntidote: true,
      witchPoisonTarget: null,
    });
    expect(selfSaveNight1.ok).toBe(true);
    engineFirstOnly.submitNightAction(guardF, { actionType: 'guard_protect', targetSeat: null });
    expect(engineFirstOnly.getState().players.find((p) => p.seat === witchF)?.isAlive).toBe(true);

    // Verify Day 2 rejection under first_night_only (when antidote still held)
    const engineDay2 = createClassicEngine({ witchCanSelfSave: 'first_night_only' });
    const w2 = getWolfSeats(engineDay2);
    const s2 = getSeatsByRole(engineDay2, 'seer')[0];
    const wi2 = getSeatsByRole(engineDay2, 'witch')[0];
    const g2 = getSeatsByRole(engineDay2, 'guard')[0];

    // Night 1 empty kill -> Day 1 all abstain -> Night 2 wolves kill witch
    for (const w of w2) engineDay2.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null });
    engineDay2.submitNightAction(s2, { actionType: 'seer_check', targetSeat: w2[0] });
    engineDay2.submitNightAction(wi2, { actionType: 'witch_action', witchUseAntidote: false, witchPoisonTarget: null });
    engineDay2.submitNightAction(g2, { actionType: 'guard_protect', targetSeat: null });

    while (engineDay2.getState().phase === 'DAY_SPEECH') {
      engineDay2.endSpeech(engineDay2.getSpeechTurnSeat()!);
    }
    for (const v of engineDay2.getPendingSeats()) {
      engineDay2.submitVote(v, null);
    }

    expect(engineDay2.getState().day).toBe(2);
    for (const w of w2) engineDay2.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: wi2 });
    engineDay2.submitNightAction(s2, { actionType: 'seer_check', targetSeat: w2[1] });
    expect(engineDay2.getState().phase).toBe('NIGHT_WITCH');

    const selfSaveNight2 = engineDay2.submitNightAction(wi2, {
      actionType: 'witch_action',
      witchUseAntidote: true,
      witchPoisonTarget: null,
    });
    expect(selfSaveNight2.ok).toBe(false);

    // 3. Verify Day 2 self-save succeeds under witchCanSelfSave: 'always'
    const engineAlways = createClassicEngine({ witchCanSelfSave: 'always' });
    const w3 = getWolfSeats(engineAlways);
    const s3 = getSeatsByRole(engineAlways, 'seer')[0];
    const wi3 = getSeatsByRole(engineAlways, 'witch')[0];
    const g3 = getSeatsByRole(engineAlways, 'guard')[0];

    for (const w of w3) engineAlways.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null });
    engineAlways.submitNightAction(s3, { actionType: 'seer_check', targetSeat: w3[0] });
    engineAlways.submitNightAction(wi3, { actionType: 'witch_action', witchUseAntidote: false, witchPoisonTarget: null });
    engineAlways.submitNightAction(g3, { actionType: 'guard_protect', targetSeat: null });

    while (engineAlways.getState().phase === 'DAY_SPEECH') {
      engineAlways.endSpeech(engineAlways.getSpeechTurnSeat()!);
    }
    for (const v of engineAlways.getPendingSeats()) {
      engineAlways.submitVote(v, null);
    }

    for (const w of w3) engineAlways.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: wi3 });
    engineAlways.submitNightAction(s3, { actionType: 'seer_check', targetSeat: w3[1] });
    const selfSaveAlwaysDay2 = engineAlways.submitNightAction(wi3, {
      actionType: 'witch_action',
      witchUseAntidote: true,
      witchPoisonTarget: null,
    });
    expect(selfSaveAlwaysDay2.ok).toBe(true);
    engineAlways.submitNightAction(g3, { actionType: 'guard_protect', targetSeat: null });
    expect(engineAlways.getState().players.find((p) => p.seat === wi3)?.isAlive).toBe(true);
  });
});
