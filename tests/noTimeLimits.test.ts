import { describe, expect, it } from 'vitest';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { projectForClient } from '../server/engine/StateProjector';
import { AI_VOICE_IDS } from '../shared/voices';

function createTenPlayers(): InitialPlayerInput[] {
  return Array.from({ length: 10 }, (_, i) => ({
    id: `p_${i + 1}`,
    seat: i + 1,
    name: `玩家${i + 1}`,
    avatarId: i + 1,
    isAI: i > 0,
    voiceId: AI_VOICE_IDS[i % AI_VOICE_IDS.length],
    isConnected: true,
    isReady: true,
    isHost: i === 0,
  }));
}

describe('Zero Gameplay Time Limits (No Forced Countdown / Auto-Skip)', () => {
  it('sets phaseDeadline to null and getPhaseDurationMs() to 0 across night, speech, and voting phases', () => {
    const engine = new GameEngine({
      gameId: 'no-timer-1',
      roomCode: 'NT0001',
      boardId: 'classic_guard',
      players: createTenPlayers(),
    });

    engine.startGame();
    expect(engine.getPhaseDurationMs()).toBe(0);
    expect(engine.getState().phaseDeadline).toBeNull();

    engine.proceedFromRoleAssignment();
    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    expect(engine.getPhaseDurationMs()).toBe(0);
    expect(engine.getState().phaseDeadline).toBeNull();

    const wolfView = projectForClient(engine.getState(), 'p_1');
    expect(wolfView.phaseDeadline).toBeNull();
  });

  it('never auto-selects or skips night actions when handlePhaseTimeout() is called', () => {
    const engine = new GameEngine({
      gameId: 'no-timer-night',
      roomCode: 'NT0002',
      boardId: 'classic_guard',
      players: createTenPlayers(),
    });

    engine.startGame();
    engine.proceedFromRoleAssignment();
    expect(engine.getState().phase).toBe('NIGHT_WOLF');

    const pendingBefore = engine.getPendingSeats();
    expect(pendingBefore.length).toBeGreaterThan(0);

    // Calling handlePhaseTimeout multiple times must be a strict no-op during night
    engine.handlePhaseTimeout();
    engine.handlePhaseTimeout();

    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    expect(engine.getPendingSeats()).toEqual(pendingBefore);
    expect(engine.getState().phaseDeadline).toBeNull();

    // Only legitimate wolf submissions advance to NIGHT_SEER
    const nonWolf = engine.getState().players.find((p) => p.camp === 'good')!;
    for (const seat of pendingBefore) {
      expect(
        engine.submitNightAction(seat, { actionType: 'wolf_kill', targetSeat: nonWolf.seat }).ok
      ).toBe(true);
    }
    expect(engine.getState().phase).toBe('NIGHT_SEER');

    // Seer phase must also wait indefinitely and ignore handlePhaseTimeout
    const seerPending = engine.getPendingSeats();
    engine.handlePhaseTimeout();
    expect(engine.getState().phase).toBe('NIGHT_SEER');
    expect(engine.getPendingSeats()).toEqual(seerPending);
  });

  it('never auto-skips human day speech or voting when handlePhaseTimeout() is called', () => {
    const engine = new GameEngine({
      gameId: 'no-timer-day',
      roomCode: 'NT0003',
      boardId: 'classic_guard',
      players: createTenPlayers(),
    });

    engine.startGame();
    engine.proceedFromRoleAssignment();

    // Complete night legitimately
    const state = engine.getState();
    const target = state.players.find((p) => p.camp === 'good')!.seat;
    for (const seat of engine.getPendingSeats()) {
      engine.submitNightAction(seat, { actionType: 'wolf_kill', targetSeat: target });
    }
    for (const seat of engine.getPendingSeats()) {
      const checkTarget = state.players.find((p) => p.seat !== seat)!.seat;
      engine.submitNightAction(seat, { actionType: 'seer_check', targetSeat: checkTarget });
    }
    for (const seat of engine.getPendingSeats()) {
      engine.submitNightAction(seat, {
        actionType: 'witch_action',
        witchUseAntidote: true,
        witchPoisonTarget: null,
      });
    }
    for (const seat of engine.getPendingSeats()) {
      engine.submitNightAction(seat, { actionType: 'guard_protect', targetSeat: null });
    }

    expect(engine.getState().phase).toBe('DAY_SPEECH');
    const firstSpeaker = engine.getSpeechTurnSeat();
    expect(firstSpeaker).not.toBeNull();
    expect(engine.getState().phaseDeadline).toBeNull();

    // handlePhaseTimeout must NOT skip the current speaker
    engine.handlePhaseTimeout();
    engine.handlePhaseTimeout();
    expect(engine.getState().phase).toBe('DAY_SPEECH');
    expect(engine.getSpeechTurnSeat()).toBe(firstSpeaker);

    // Advance all speakers legitimately into DAY_VOTE
    let guard = 0;
    while (engine.getState().phase === 'DAY_SPEECH' && guard < 15) {
      const speaker = engine.getSpeechTurnSeat()!;
      expect(engine.submitSpeech(speaker, '我先分享一下我的觀察。', true).ok).toBe(true);
      guard++;
    }

    expect(engine.getState().phase).toBe('DAY_VOTE');
    expect(engine.getState().phaseDeadline).toBeNull();
    const votersBefore = engine.getPendingSeats();
    expect(votersBefore.length).toBeGreaterThan(0);

    // handlePhaseTimeout must NOT auto-abstain or auto-finalize voting
    engine.handlePhaseTimeout();
    expect(engine.getState().phase).toBe('DAY_VOTE');
    expect(engine.getPendingSeats()).toEqual(votersBefore);
  });

  it('never auto-picks Thief card or Sheriff signup on handlePhaseTimeout()', () => {
    const engine = new GameEngine({
      gameId: 'no-timer-thief',
      roomCode: 'NT0004',
      boardId: 'yule_thief_sheriff',
      players: createTenPlayers(),
    });

    engine.startGame();
    engine.proceedFromRoleAssignment();
    expect(engine.getState().phase).toBe('THIEF_SELECTION');
    expect(engine.getState().phaseDeadline).toBeNull();

    engine.handlePhaseTimeout();
    expect(engine.getState().phase).toBe('THIEF_SELECTION');
    expect(engine.getPendingSeats().length).toBe(1);
  });
});
