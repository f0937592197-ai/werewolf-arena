import { describe, expect, it } from 'vitest';
import { DEFAULT_RULE_MODULES } from '../shared/boards';
import type { BoardId, RoleId, RuleModules, ServerPlayer } from '../shared/types';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { getCamp, isWolfRole } from '../server/engine/RoleEngine';
import { checkVictory } from '../server/engine/VictoryEngine';
import { resolveDayVotes } from '../server/engine/VotingResolver';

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

function startEngine(boardId: BoardId, rules: Partial<RuleModules> = {}): GameEngine {
  const engine = new GameEngine({
    gameId: `vs-test-${Math.random().toString(36).slice(2)}`,
    roomCode: 'VSTEST',
    boardId,
    rules,
    players: makeInitialPlayers(),
  });
  engine.startGame();
  engine.proceedFromRoleAssignment();
  return engine;
}

function getSeatByRole(engine: GameEngine, role: RoleId): number {
  const p = engine.getState().players.find((pl) => pl.role === role);
  if (!p) throw new Error(`Role ${role} not found in game`);
  return p.seat;
}

function getSeatsByRole(engine: GameEngine, role: RoleId): number[] {
  return engine
    .getState()
    .players.filter((pl) => pl.role === role)
    .map((pl) => pl.seat);
}

function getWolfSeats(engine: GameEngine): number[] {
  return engine
    .getState()
    .players.filter((pl) => pl.isAlive && isWolfRole(pl.role))
    .map((pl) => pl.seat);
}

/**
 * Helper to complete a night cleanly with optional targets.
 */
function completeNight(
  engine: GameEngine,
  opts: {
    wolfTarget?: number | null;
    beautyTarget?: number | null;
    witchSave?: boolean;
    witchPoison?: number | null;
    guardTarget?: number | null;
  } = {}
): void {
  const {
    wolfTarget = null,
    beautyTarget = null,
    witchSave = false,
    witchPoison = null,
    guardTarget = null,
  } = opts;

  while (
    engine.getState().phase === 'NIGHT_WOLF' ||
    engine.getState().phase === 'NIGHT_WOLF_BEAUTY' ||
    engine.getState().phase === 'NIGHT_SEER' ||
    engine.getState().phase === 'NIGHT_WITCH' ||
    engine.getState().phase === 'NIGHT_GUARD'
  ) {
    const phase = engine.getState().phase;
    const pending = engine.getPendingSeats();

    if (phase === 'NIGHT_WOLF') {
      for (const seat of pending) {
        const res = engine.submitNightAction(seat, {
          actionType: 'wolf_kill',
          targetSeat: wolfTarget,
        });
        expect(res.ok, res.error).toBe(true);
      }
    } else if (phase === 'NIGHT_WOLF_BEAUTY') {
      const seat = pending[0];
      const fallback = engine
        .getState()
        .players.find(
          (p) =>
            p.isAlive &&
            p.seat !== seat &&
            p.seat !== engine.getState().wolfBeautyLastCharmedSeat
        )!.seat;
      const res = engine.submitNightAction(seat, {
        actionType: 'wolf_beauty_charm',
        targetSeat: beautyTarget ?? fallback,
      });
      expect(res.ok, res.error).toBe(true);
    } else if (phase === 'NIGHT_SEER') {
      const seat = pending[0];
      const target = engine.getState().players.find((p) => p.isAlive && p.seat !== seat)!.seat;
      const res = engine.submitNightAction(seat, {
        actionType: 'seer_check',
        targetSeat: target,
      });
      expect(res.ok, res.error).toBe(true);
    } else if (phase === 'NIGHT_WITCH') {
      const seat = pending[0];
      const res = engine.submitNightAction(seat, {
        actionType: 'witch_action',
        witchUseAntidote: witchSave,
        witchPoisonTarget: witchPoison,
      });
      expect(res.ok, res.error).toBe(true);
    } else if (phase === 'NIGHT_GUARD') {
      const seat = pending[0];
      const res = engine.submitNightAction(seat, {
        actionType: 'guard_protect',
        targetSeat: guardTarget,
      });
      expect(res.ok, res.error).toBe(true);
    }
  }
}

function finishSpeeches(engine: GameEngine): void {
  let guard = 0;
  while (
    (engine.getState().phase === 'SHERIFF_SPEECH' ||
      engine.getState().phase === 'SHERIFF_PK_SPEECH' ||
      engine.getState().phase === 'DAY_SPEECH' ||
      engine.getState().phase === 'DAY_PK_SPEECH' ||
      engine.getState().phase === 'LAST_WORDS') &&
    guard < 30
  ) {
    const speaker = engine.getSpeechTurnSeat();
    expect(speaker).not.toBeNull();
    const res = engine.endSpeech(speaker!);
    expect(res.ok, res.error).toBe(true);
    guard++;
  }
}

function electSpecificSheriff(engine: GameEngine, sheriffSeat: number): void {
  expect(engine.getState().phase).toBe('SHERIFF_SIGNUP');
  for (const seat of engine.getPendingSeats()) {
    expect(engine.submitSheriffSignup(seat, seat === sheriffSeat).ok).toBe(true);
  }
  expect(engine.getState().sheriffSeat).toBe(sheriffSeat);
}

describe('Sheriff Signup, Withdrawal, Voting, PK & Handover', () => {
  it('destroys badge when 0 players sign up for Sheriff', () => {
    const engine = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engine);

    expect(engine.getState().phase).toBe('SHERIFF_SIGNUP');
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitSheriffSignup(seat, false).ok).toBe(true);
    }

    const s = engine.getState();
    expect(s.sheriffSeat).toBeNull();
    expect(s.sheriffBadgeDestroyed).toBe(true);
    expect(s.phase).toBe('DAY_SPEECH');
  });

  it('destroys badge when ALL alive players sign up for Sheriff', () => {
    const engine = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engine);

    expect(engine.getState().phase).toBe('SHERIFF_SIGNUP');
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitSheriffSignup(seat, true).ok).toBe(true);
    }

    const s = engine.getState();
    expect(s.sheriffSeat).toBeNull();
    expect(s.sheriffBadgeDestroyed).toBe(true);
    expect(s.phase).toBe('DAY_SPEECH');
  });

  it('handles Sheriff withdrawal auto-electing sole remaining candidate', () => {
    const engine = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engine);

    expect(engine.getState().phase).toBe('SHERIFF_SIGNUP');
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitSheriffSignup(seat, seat === 1 || seat === 2).ok).toBe(true);
    }

    expect(engine.getState().phase).toBe('SHERIFF_SPEECH');
    const withdrawRes = engine.submitSheriffWithdraw(1);
    expect(withdrawRes.ok, withdrawRes.error).toBe(true);

    const s = engine.getState();
    expect(s.sheriffWithdrawn).toContain(1);
    expect(s.sheriffSeat).toBe(2);
    expect(s.players.find((p) => p.seat === 2)?.isSheriff).toBe(true);
    expect(s.phase).toBe('DAY_SPEECH');
  });

  it('handles Sheriff voting, PK tiebreak victory, and double-tie badge loss', () => {
    // Case 1: Tie -> PK breaks tie -> winner elected
    const engineBreak = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engineBreak);
    for (const seat of engineBreak.getPendingSeats()) {
      engineBreak.submitSheriffSignup(seat, seat === 1 || seat === 2);
    }
    finishSpeeches(engineBreak);
    expect(engineBreak.getState().phase).toBe('SHERIFF_VOTE');

    // Candidates cannot vote
    expect(engineBreak.submitVote(1, 2).ok).toBe(false);

    // 8 non-candidates: 4 vote for 1, 4 vote for 2 -> Tie -> SHERIFF_PK_SPEECH
    const voters = engineBreak.getPendingSeats();
    expect(voters).toHaveLength(8);
    voters.forEach((seat, idx) => {
      expect(engineBreak.submitVote(seat, idx < 4 ? 1 : 2).ok).toBe(true);
    });

    expect(engineBreak.getState().phase).toBe('SHERIFF_PK_SPEECH');
    expect(engineBreak.getState().pkCandidates).toEqual([1, 2]);
    finishSpeeches(engineBreak);
    expect(engineBreak.getState().phase).toBe('SHERIFF_PK_VOTE');

    // PK vote: 5 for seat 2, 3 for seat 1 -> seat 2 wins
    const pkVoters = engineBreak.getPendingSeats();
    pkVoters.forEach((seat, idx) => {
      expect(engineBreak.submitVote(seat, idx < 5 ? 2 : 1).ok).toBe(true);
    });

    expect(engineBreak.getState().sheriffSeat).toBe(2);
    expect(engineBreak.getState().sheriffBadgeDestroyed).toBe(false);
    expect(engineBreak.getState().phase).toBe('DAY_SPEECH');

    // Case 2: Double tie in Sheriff PK -> badge lost
    const engineDoubleTie = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engineDoubleTie);
    for (const seat of engineDoubleTie.getPendingSeats()) {
      engineDoubleTie.submitSheriffSignup(seat, seat === 3 || seat === 4);
    }
    finishSpeeches(engineDoubleTie);
    const v1 = engineDoubleTie.getPendingSeats();
    v1.forEach((seat, idx) => {
      engineDoubleTie.submitVote(seat, idx < 4 ? 3 : 4);
    });
    expect(engineDoubleTie.getState().phase).toBe('SHERIFF_PK_SPEECH');
    finishSpeeches(engineDoubleTie);
    expect(engineDoubleTie.getState().phase).toBe('SHERIFF_PK_VOTE');

    const v2 = engineDoubleTie.getPendingSeats();
    v2.forEach((seat, idx) => {
      engineDoubleTie.submitVote(seat, idx < 4 ? 3 : 4);
    });

    expect(engineDoubleTie.getState().sheriffSeat).toBeNull();
    expect(engineDoubleTie.getState().sheriffBadgeDestroyed).toBe(true);
    expect(engineDoubleTie.getState().phase).toBe('DAY_SPEECH');
  });

  it('applies 1.5x Sheriff vote weight to tip an exile vote', () => {
    // Unit verification on resolveDayVotes
    const players: ServerPlayer[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `p_${idx + 1}`,
      seat: idx + 1,
      name: `P${idx + 1}`,
      avatarId: idx + 1,
      isAI: false,
      isConnected: true,
      isReady: true,
      isHost: idx === 0,
      role: 'villager',
      camp: 'good',
      isAlive: true,
      isSheriff: idx === 0,
      canVote: true,
    }));

    // Seat 1 (Sheriff, 1.5) + Seat 2 (1.0) = 2.5 on Seat 9 vs Seat 3 (1.0) + Seat 4 (1.0) = 2.0 on Seat 10
    const unitRes = resolveDayVotes(
      { 1: 9, 2: 9, 3: 10, 4: 10, 5: null, 6: null, 7: null, 8: null, 9: null, 10: null },
      players,
      1,
      { ...DEFAULT_RULE_MODULES, hasSheriff: true, sheriffVoteWeight: 1.5 }
    );
    expect(unitRes.tally[9]).toBe(2.5);
    expect(unitRes.tally[10]).toBe(2);
    expect(unitRes.isTie).toBe(false);
    expect(unitRes.exiledSeat).toBe(9);

    // Full GameEngine verification
    const engine = startEngine('classic_guard', { hasSheriff: true, sheriffVoteWeight: 1.5 });
    completeNight(engine);

    const villagers = getSeatsByRole(engine, 'villager');
    const sheriffSeat = villagers[0];
    const targetA = villagers[1];
    const targetB = villagers[2];
    const others = engine
      .getState()
      .players.map((p) => p.seat)
      .filter((s) => s !== sheriffSeat && s !== targetA && s !== targetB);

    electSpecificSheriff(engine, sheriffSeat);
    finishSpeeches(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    // sheriffSeat (1.5) + others[0] (1) = 2.5 -> targetA
    // others[1] (1) + others[2] (1) = 2.0 -> targetB
    // Everyone else abstains
    for (const seat of engine.getPendingSeats()) {
      let target: number | null = null;
      if (seat === sheriffSeat || seat === others[0]) target = targetA;
      else if (seat === others[1] || seat === others[2]) target = targetB;
      expect(engine.submitVote(seat, target).ok).toBe(true);
    }

    const lastVote = engine.getState().voteHistory[engine.getState().voteHistory.length - 1];
    expect(lastVote.tally[targetA]).toBe(2.5);
    expect(lastVote.tally[targetB]).toBe(2);
    expect(lastVote.resultSeat).toBe(targetA);
    expect(engine.getState().players.find((p) => p.seat === targetA)?.isAlive).toBe(false);
  });

  it('supports Sheriff handover to alive player and tearing badge on death', () => {
    // 1. Handover
    const engineHandover = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engineHandover);
    const villagers1 = getSeatsByRole(engineHandover, 'villager');
    const sheriff1 = villagers1[0];
    const heir1 = villagers1[1];

    electSpecificSheriff(engineHandover, sheriff1);
    finishSpeeches(engineHandover);

    // Exile the Sheriff
    for (const seat of engineHandover.getPendingSeats()) {
      engineHandover.submitVote(seat, sheriff1);
    }
    // Last words first, then SHERIFF_HANDOVER
    expect(engineHandover.getState().phase).toBe('LAST_WORDS');
    finishSpeeches(engineHandover);
    expect(engineHandover.getState().phase).toBe('SHERIFF_HANDOVER');
    expect(engineHandover.getState().pendingSkill?.skillType).toBe('sheriff_handover');

    const handoverRes = engineHandover.submitDeathSkill(sheriff1, {
      skillType: 'sheriff_handover',
      targetSeat: heir1,
    });
    expect(handoverRes.ok, handoverRes.error).toBe(true);
    expect(engineHandover.getState().sheriffSeat).toBe(heir1);
    expect(engineHandover.getState().players.find((p) => p.seat === heir1)?.isSheriff).toBe(true);
    expect(engineHandover.getState().players.find((p) => p.seat === sheriff1)?.isSheriff).toBe(false);

    // 2. Tear badge (targetSeat: null)
    const engineTear = startEngine('classic_guard', { hasSheriff: true });
    completeNight(engineTear);
    const sheriff2 = getSeatsByRole(engineTear, 'villager')[0];
    electSpecificSheriff(engineTear, sheriff2);
    finishSpeeches(engineTear);

    for (const seat of engineTear.getPendingSeats()) {
      engineTear.submitVote(seat, sheriff2);
    }
    finishSpeeches(engineTear);
    expect(engineTear.getState().phase).toBe('SHERIFF_HANDOVER');

    const tearRes = engineTear.submitDeathSkill(sheriff2, {
      skillType: 'sheriff_handover',
      targetSeat: null,
    });
    expect(tearRes.ok, tearRes.error).toBe(true);
    expect(engineTear.getState().sheriffSeat).toBeNull();
    expect(engineTear.getState().sheriffBadgeDestroyed).toBe(true);
    expect(engineTear.getState().phase).toBe('NIGHT_WOLF');
  });

  it('handles Day exile vote PK tiebreak and double-tie peaceful day', () => {
    // 1. Day tie -> PK breaks tie -> exiled
    const engineBreak = startEngine('classic_guard', { hasSheriff: false });
    completeNight(engineBreak);
    finishSpeeches(engineBreak);

    const villagers = getSeatsByRole(engineBreak, 'villager');
    const candA = villagers[0];
    const candB = villagers[1];
    const voters = engineBreak.getPendingSeats();
    expect(voters).toHaveLength(10);

    // 5 votes for candA, 5 votes for candB -> DAY_PK_SPEECH
    voters.forEach((seat, idx) => {
      expect(engineBreak.submitVote(seat, idx < 5 ? candA : candB).ok).toBe(true);
    });
    expect(engineBreak.getState().phase).toBe('DAY_PK_SPEECH');
    expect(engineBreak.getState().pkCandidates).toEqual([candA, candB].sort((a, b) => a - b));
    finishSpeeches(engineBreak);
    expect(engineBreak.getState().phase).toBe('DAY_PK_VOTE');

    // Non-PK voters break tie in favor of exiling candA
    const pkVoters = engineBreak.getPendingSeats();
    expect(pkVoters).not.toContain(candA);
    expect(pkVoters).not.toContain(candB);
    pkVoters.forEach((seat, idx) => {
      expect(engineBreak.submitVote(seat, idx < 5 ? candA : candB).ok).toBe(true);
    });
    expect(engineBreak.getState().players.find((p) => p.seat === candA)?.isAlive).toBe(false);
    expect(engineBreak.getState().players.find((p) => p.seat === candA)?.deathCause).toBe('exile');

    // 2. Day double tie -> peaceful day, enters Night 2
    const engineTie = startEngine('classic_guard', { hasSheriff: false });
    completeNight(engineTie);
    finishSpeeches(engineTie);

    const v2 = getSeatsByRole(engineTie, 'villager');
    const c1 = v2[0];
    const c2 = v2[1];
    engineTie.getPendingSeats().forEach((seat, idx) => {
      engineTie.submitVote(seat, idx < 5 ? c1 : c2);
    });
    expect(engineTie.getState().phase).toBe('DAY_PK_SPEECH');
    finishSpeeches(engineTie);
    expect(engineTie.getState().phase).toBe('DAY_PK_VOTE');

    // 4 vs 4 tie again -> peaceful day -> Night 2
    engineTie.getPendingSeats().forEach((seat, idx) => {
      engineTie.submitVote(seat, idx < 4 ? c1 : c2);
    });
    expect(engineTie.getState().players.find((p) => p.seat === c1)?.isAlive).toBe(true);
    expect(engineTie.getState().players.find((p) => p.seat === c2)?.isAlive).toBe(true);
    expect(engineTie.getState().phase).toBe('NIGHT_WOLF');
    expect(engineTie.getState().day).toBe(2);
  });
});

describe('Special Role Mechanics (Idiot, Hunter, BWK, WWK, Knight, Wolf Beauty)', () => {
  it('Idiot exile flip survives, reveals role, loses vote, and still counts as an alive god', () => {
    const engine = startEngine('yule_thief_sheriff', {
      hasThief: false,
      hasSheriff: false,
      idiotRevealsOnExile: true,
    });
    completeNight(engine);
    finishSpeeches(engine);

    const idiotSeat = getSeatByRole(engine, 'idiot');
    expect(engine.getState().phase).toBe('DAY_VOTE');
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitVote(seat, idiotSeat).ok).toBe(true);
    }

    const idiotPlayer = engine.getState().players.find((p) => p.seat === idiotSeat)!;
    expect(idiotPlayer.isAlive).toBe(true);
    expect(idiotPlayer.revealedRole).toBe('idiot');
    expect(idiotPlayer.canVote).toBe(false);
    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    expect(engine.getState().day).toBe(2);

    // Verify Idiot cannot vote on Day 2
    completeNight(engine);
    finishSpeeches(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');
    expect(engine.getPendingSeats()).not.toContain(idiotSeat);
    const voteAttempt = engine.submitVote(idiotSeat, getWolfSeats(engine)[0]);
    expect(voteAttempt.ok).toBe(false);

    // Verify flipped Idiot still counts as an alive god for side_kill victory check
    const snapshot = engine.getState().players.map((p) => ({
      ...p,
      // Kill all other gods (seer, witch, hunter), leaving ONLY flipped Idiot alive as god
      isAlive:
        p.role === 'seer' || p.role === 'witch' || p.role === 'hunter' ? false : p.isAlive,
    }));
    const victoryWithIdiot = checkVictory(snapshot, engine.getState().rules);
    expect(victoryWithIdiot.winner).toBeNull();

    // Once Idiot also dies, wolves win by side_kill (all gods dead)
    const snapshotAllGodsDead = snapshot.map((p) =>
      p.role === 'idiot' ? { ...p, isAlive: false } : p
    );
    const victoryNoGods = checkVictory(snapshotAllGodsDead, engine.getState().rules);
    expect(victoryNoGods.winner).toBe('wolf');
  });

  it('Hunter shoots on exile and wolf kill, but is blocked when poisoned by Witch', () => {
    // 1. Exile -> Hunter shoots
    const engineExile = startEngine('classic_guard', { hasSheriff: false });
    completeNight(engineExile);
    finishSpeeches(engineExile);

    const hunter1 = getSeatByRole(engineExile, 'hunter');
    const wolfTarget1 = getWolfSeats(engineExile)[0];
    for (const seat of engineExile.getPendingSeats()) {
      engineExile.submitVote(seat, hunter1);
    }
    expect(engineExile.getState().phase).toBe('DAY_DEATH_SKILL');
    expect(engineExile.getState().pendingSkill?.skillType).toBe('hunter');

    const shootRes1 = engineExile.submitDeathSkill(hunter1, {
      skillType: 'hunter',
      targetSeat: wolfTarget1,
    });
    expect(shootRes1.ok, shootRes1.error).toBe(true);
    const shotPlayer1 = engineExile.getState().players.find((p) => p.seat === wolfTarget1)!;
    expect(shotPlayer1.isAlive).toBe(false);
    expect(shotPlayer1.deathCause).toBe('hunter_shot');

    // 2. Wolf kill -> Hunter shoots
    const engineWolfKill = startEngine('classic_guard', { hasSheriff: false });
    const hunter2 = getSeatByRole(engineWolfKill, 'hunter');
    const wolfTarget2 = getWolfSeats(engineWolfKill)[0];
    completeNight(engineWolfKill, { wolfTarget: hunter2 });

    expect(engineWolfKill.getState().phase).toBe('NIGHT_DEATH_SKILL');
    expect(engineWolfKill.getState().pendingSkill?.skillType).toBe('hunter');
    const shootRes2 = engineWolfKill.submitDeathSkill(hunter2, {
      skillType: 'hunter',
      targetSeat: wolfTarget2,
    });
    expect(shootRes2.ok, shootRes2.error).toBe(true);
    expect(engineWolfKill.getState().players.find((p) => p.seat === wolfTarget2)?.deathCause).toBe(
      'hunter_shot'
    );

    // 3. Witch poison -> Hunter blocked (no NIGHT_DEATH_SKILL)
    const enginePoison = startEngine('classic_guard', { hasSheriff: false });
    const hunter3 = getSeatByRole(enginePoison, 'hunter');
    completeNight(enginePoison, { wolfTarget: null, witchPoison: hunter3 });

    const hunterPlayer3 = enginePoison.getState().players.find((p) => p.seat === hunter3)!;
    expect(hunterPlayer3.isAlive).toBe(false);
    expect(hunterPlayer3.deathCause).toBe('witch_poison');
    expect(enginePoison.getState().phase).not.toBe('NIGHT_DEATH_SKILL');
    expect(enginePoison.getState().pendingSkill).toBeNull();
  });

  it('Black Wolf King drags on exile and wolf kill, is blocked on poison, and CANNOT self-destruct', () => {
    // 1. Exile -> BWK drags; also verify BWK cannot self-destruct during DAY_SPEECH
    const engineExile = startEngine('yule_thief_sheriff', {
      hasThief: false,
      hasSheriff: false,
      whiteWolfKingSelfDestruct: true,
    });
    completeNight(engineExile);
    const bwk1 = getSeatByRole(engineExile, 'black_wolf_king');
    const villager1 = getSeatsByRole(engineExile, 'villager')[0];

    expect(engineExile.getState().phase).toBe('DAY_SPEECH');
    const illegalDestruct = engineExile.submitWhiteWolfDestruct(bwk1, villager1);
    expect(illegalDestruct.ok).toBe(false);

    finishSpeeches(engineExile);
    for (const seat of engineExile.getPendingSeats()) {
      engineExile.submitVote(seat, bwk1);
    }
    expect(engineExile.getState().phase).toBe('DAY_DEATH_SKILL');
    expect(engineExile.getState().pendingSkill?.skillType).toBe('black_wolf_king');

    const dragRes1 = engineExile.submitDeathSkill(bwk1, {
      skillType: 'black_wolf_king',
      targetSeat: villager1,
    });
    expect(dragRes1.ok, dragRes1.error).toBe(true);
    expect(engineExile.getState().players.find((p) => p.seat === villager1)?.deathCause).toBe(
      'black_wolf_drag'
    );

    // 2. Wolf self-kill -> BWK drags on night death
    const engineNight = startEngine('yule_thief_sheriff', {
      hasThief: false,
      hasSheriff: false,
    });
    const bwk2 = getSeatByRole(engineNight, 'black_wolf_king');
    const villager2 = getSeatsByRole(engineNight, 'villager')[0];
    completeNight(engineNight, { wolfTarget: bwk2 });

    expect(engineNight.getState().phase).toBe('NIGHT_DEATH_SKILL');
    expect(engineNight.getState().pendingSkill?.skillType).toBe('black_wolf_king');
    const dragRes2 = engineNight.submitDeathSkill(bwk2, {
      skillType: 'black_wolf_king',
      targetSeat: villager2,
    });
    expect(dragRes2.ok, dragRes2.error).toBe(true);
    expect(engineNight.getState().players.find((p) => p.seat === villager2)?.deathCause).toBe(
      'black_wolf_drag'
    );

    // 3. Witch poison -> BWK blocked
    const enginePoison = startEngine('yule_thief_sheriff', {
      hasThief: false,
      hasSheriff: false,
    });
    const bwk3 = getSeatByRole(enginePoison, 'black_wolf_king');
    completeNight(enginePoison, { wolfTarget: null, witchPoison: bwk3 });

    expect(enginePoison.getState().players.find((p) => p.seat === bwk3)?.deathCause).toBe(
      'witch_poison'
    );
    expect(enginePoison.getState().phase).not.toBe('NIGHT_DEATH_SKILL');
    expect(enginePoison.getState().pendingSkill).toBeNull();
  });

  it('White Wolf King self-destructs during DAY_SPEECH and SHERIFF_SPEECH skipping to night, and does NOT trigger on exile', () => {
    // 1. Self-destruct during DAY_SPEECH targeting Hunter -> both die, Hunter blocked, skips straight to Night 2
    const engineDay = startEngine('white_wolf_king', {
      hasSheriff: false,
      whiteWolfKingSelfDestruct: true,
      whiteWolfBlocksHunter: true,
    });
    completeNight(engineDay);
    expect(engineDay.getState().phase).toBe('DAY_SPEECH');

    const wwk1 = getSeatByRole(engineDay, 'white_wolf_king');
    const hunter1 = getSeatByRole(engineDay, 'hunter');
    const destructDayRes = engineDay.submitWhiteWolfDestruct(wwk1, hunter1);
    expect(destructDayRes.ok, destructDayRes.error).toBe(true);

    expect(engineDay.getState().players.find((p) => p.seat === wwk1)?.deathCause).toBe(
      'white_wolf_destruct'
    );
    expect(engineDay.getState().players.find((p) => p.seat === hunter1)?.deathCause).toBe(
      'white_wolf_drag'
    );
    // Skipped DAY_VOTE & Hunter blocked -> straight to Night 2
    expect(engineDay.getState().phase).toBe('NIGHT_WOLF');
    expect(engineDay.getState().day).toBe(2);

    // 2. Self-destruct during SHERIFF_SPEECH -> interrupts Sheriff (badge lost), resolves pending night, skips to Night 2
    const engineSheriff = startEngine('white_wolf_king', {
      hasSheriff: true,
      whiteWolfKingSelfDestruct: true,
    });
    const wwk2 = getSeatByRole(engineSheriff, 'white_wolf_king');
    const seer2 = getSeatByRole(engineSheriff, 'seer');
    const villager2 = getSeatsByRole(engineSheriff, 'villager')[0];
    completeNight(engineSheriff, { wolfTarget: villager2 });

    expect(engineSheriff.getState().phase).toBe('SHERIFF_SIGNUP');
    for (const seat of engineSheriff.getPendingSeats()) {
      engineSheriff.submitSheriffSignup(seat, seat === wwk2 || seat === seer2);
    }
    expect(engineSheriff.getState().phase).toBe('SHERIFF_SPEECH');

    const destructSheriffRes = engineSheriff.submitWhiteWolfDestruct(wwk2, seer2);
    expect(destructSheriffRes.ok, destructSheriffRes.error).toBe(true);

    expect(engineSheriff.getState().sheriffBadgeDestroyed).toBe(true);
    expect(engineSheriff.getState().players.find((p) => p.seat === wwk2)?.isAlive).toBe(false);
    expect(engineSheriff.getState().players.find((p) => p.seat === seer2)?.isAlive).toBe(false);
    expect(engineSheriff.getState().players.find((p) => p.seat === villager2)?.isAlive).toBe(false);
    expect(engineSheriff.getState().phase).toBe('NIGHT_WOLF');
    expect(engineSheriff.getState().day).toBe(2);

    // 3. Exile -> White Wolf King does NOT trigger any death skill
    const engineExile = startEngine('white_wolf_king', {
      hasSheriff: false,
      whiteWolfKingSelfDestruct: true,
    });
    completeNight(engineExile);
    finishSpeeches(engineExile);
    const wwk3 = getSeatByRole(engineExile, 'white_wolf_king');
    for (const seat of engineExile.getPendingSeats()) {
      engineExile.submitVote(seat, wwk3);
    }

    expect(engineExile.getState().players.find((p) => p.seat === wwk3)?.deathCause).toBe('exile');
    expect(engineExile.getState().phase).toBe('LAST_WORDS');
    expect(engineExile.getState().pendingSkill).toBeNull();
    finishSpeeches(engineExile);
    expect(engineExile.getState().phase).toBe('NIGHT_WOLF');
  });

  it('Knight duel kills wolf and enters night; fails on good player killing knight while day continues', () => {
    // 1. Knight duels a wolf -> wolf dies, skips to Night 2
    const engineWin = startEngine('advanced_knight_mix', { hasSheriff: false });
    completeNight(engineWin);
    expect(engineWin.getState().phase).toBe('DAY_SPEECH');

    const knight1 = getSeatByRole(engineWin, 'knight');
    const regularWolf1 = getSeatByRole(engineWin, 'werewolf');
    const duelWinRes = engineWin.submitKnightDuel(knight1, regularWolf1);
    expect(duelWinRes.ok, duelWinRes.error).toBe(true);

    const k1 = engineWin.getState().players.find((p) => p.seat === knight1)!;
    const w1 = engineWin.getState().players.find((p) => p.seat === regularWolf1)!;
    expect(k1.isAlive).toBe(true);
    expect(k1.revealedRole).toBe('knight');
    expect(k1.hasUsedKnightDuel).toBe(true);
    expect(w1.isAlive).toBe(false);
    expect(w1.deathCause).toBe('knight_duel_win');
    expect(engineWin.getState().phase).toBe('NIGHT_WOLF');
    expect(engineWin.getState().day).toBe(2);

    // On Day 2, Knight cannot duel a second time
    completeNight(engineWin);
    expect(engineWin.getState().phase).toBe('DAY_SPEECH');
    const secondDuelTarget = engineWin
      .getState()
      .players.find((p) => p.isAlive && p.seat !== knight1)!.seat;
    expect(engineWin.submitKnightDuel(knight1, secondDuelTarget).ok).toBe(false);

    // 2. Knight duels a good player -> Knight dies, target lives, DAY_SPEECH continues
    const engineFail = startEngine('advanced_knight_mix', { hasSheriff: false });
    completeNight(engineFail);
    expect(engineFail.getState().phase).toBe('DAY_SPEECH');

    const knight2 = getSeatByRole(engineFail, 'knight');
    const villager2 = getSeatsByRole(engineFail, 'villager')[0];
    const duelFailRes = engineFail.submitKnightDuel(knight2, villager2);
    expect(duelFailRes.ok, duelFailRes.error).toBe(true);

    const k2 = engineFail.getState().players.find((p) => p.seat === knight2)!;
    const v2 = engineFail.getState().players.find((p) => p.seat === villager2)!;
    expect(k2.isAlive).toBe(false);
    expect(k2.deathCause).toBe('knight_duel_fail');
    expect(v2.isAlive).toBe(true);
    // Day continues (either still in DAY_SPEECH or moved to DAY_VOTE if knight was last speaker)
    expect(['DAY_SPEECH', 'DAY_VOTE']).toContain(engineFail.getState().phase);
    expect(engineFail.getState().day).toBe(1);
  });

  it('Wolf Beauty charm enforces non-consecutive targeting and links target on Wolf Beauty death', () => {
    const engine = startEngine('advanced_knight_mix', { hasSheriff: false });
    const beautySeat = getSeatByRole(engine, 'wolf_beauty');
    const villagers = getSeatsByRole(engine, 'villager');
    const villagerTarget1 = villagers[0];
    const villagerTarget2 = villagers[1];

    // Night 1: wolves empty kill, Wolf Beauty tries self-charm (rejected) then charms villagerTarget1
    for (const w of getWolfSeats(engine)) {
      expect(engine.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null }).ok).toBe(true);
    }
    expect(engine.getState().phase).toBe('NIGHT_WOLF_BEAUTY');
    expect(
      engine.submitNightAction(beautySeat, {
        actionType: 'wolf_beauty_charm',
        targetSeat: beautySeat,
      }).ok
    ).toBe(false);

    expect(
      engine.submitNightAction(beautySeat, {
        actionType: 'wolf_beauty_charm',
        targetSeat: villagerTarget1,
      }).ok
    ).toBe(true);

    // Finish remaining night steps -> Day 1 peaceful -> all abstain -> Night 2
    completeNight(engine);
    expect(engine.getState().wolfBeautyLastCharmedSeat).toBe(villagerTarget1);
    expect(engine.getState().phase).toBe('DAY_SPEECH');
    finishSpeeches(engine);
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitVote(seat, null).ok).toBe(true);
    }

    // Night 2: Wolf Beauty cannot charm villagerTarget1 twice in a row, then charms villagerTarget2
    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    for (const w of getWolfSeats(engine)) {
      expect(engine.submitNightAction(w, { actionType: 'wolf_kill', targetSeat: null }).ok).toBe(true);
    }
    expect(engine.getState().phase).toBe('NIGHT_WOLF_BEAUTY');
    expect(
      engine.submitNightAction(beautySeat, {
        actionType: 'wolf_beauty_charm',
        targetSeat: villagerTarget1,
      }).ok
    ).toBe(false);
    expect(
      engine.submitNightAction(beautySeat, {
        actionType: 'wolf_beauty_charm',
        targetSeat: villagerTarget2,
      }).ok
    ).toBe(true);
    completeNight(engine);
    expect(engine.getState().wolfBeautyLastCharmedSeat).toBe(villagerTarget2);

    // Day 2 exile: vote out Wolf Beauty -> villagerTarget2 immediately dies with wolf_beauty_link (villagerTarget1 survives)
    finishSpeeches(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');
    for (const seat of engine.getPendingSeats()) {
      expect(engine.submitVote(seat, beautySeat).ok).toBe(true);
    }

    const beautyPlayer = engine.getState().players.find((p) => p.seat === beautySeat)!;
    const prevTarget = engine.getState().players.find((p) => p.seat === villagerTarget1)!;
    const linkedPlayer = engine.getState().players.find((p) => p.seat === villagerTarget2)!;
    expect(beautyPlayer.isAlive).toBe(false);
    expect(beautyPlayer.deathCause).toBe('exile');
    expect(prevTarget.isAlive).toBe(true);
    expect(linkedPlayer.isAlive).toBe(false);
    expect(linkedPlayer.deathCause).toBe('wolf_beauty_link');
  });
});
