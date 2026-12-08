import { describe, expect, it } from 'vitest';
import type { BoardId } from '../shared/types';
import { AI_VOICE_IDS } from '../shared/voices';
import { AIController } from '../server/ai/AIController';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { projectForAI } from '../server/engine/StateProjector';

const ALL_BOARDS: BoardId[] = [
  'classic_guard',
  'yule_thief_sheriff',
  'white_wolf_king',
  'advanced_knight_mix',
];

function createTenAIPlayers(): InitialPlayerInput[] {
  return Array.from({ length: 10 }, (_, idx) => ({
    id: `ai_${idx + 1}`,
    seat: idx + 1,
    name: `AI選手${idx + 1}`,
    avatarId: idx + 1,
    isAI: true,
    voiceId: AI_VOICE_IDS[idx % AI_VOICE_IDS.length],
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
  }));
}

async function runFullAIMatch(boardId: BoardId, runIndex: number): Promise<{
  steps: number;
  engine: GameEngine;
}> {
  const controller = new AIController();
  const gameId = `flow_${boardId}_${runIndex}_${Date.now()}`;
  const engine = new GameEngine({
    gameId,
    roomCode: `FL${runIndex}000`,
    boardId,
    players: createTenAIPlayers(),
  });

  engine.startGame();
  const proceed = engine.proceedFromRoleAssignment();
  expect(proceed.ok, proceed.error).toBe(true);

  const MAX_STEPS = 800;
  let steps = 0;

  while (engine.getState().phase !== 'GAME_OVER') {
    steps++;
    expect(
      steps,
      `Phase deadlock detected on ${boardId} run ${runIndex}: stuck at phase=${engine.getState().phase}, day=${engine.getState().day}`
    ).toBeLessThanOrEqual(MAX_STEPS);

    const state = engine.getState();
    const phase = state.phase;

    if (phase === 'THIEF_SELECTION') {
      const seat = engine.getPendingSeats()[0];
      expect(seat).toBeDefined();
      const view = projectForAI(state, seat);
      const chosenRole = controller.chooseThiefRole(view);
      const res = engine.submitThiefPick(seat, chosenRole);
      expect(res.ok, `Thief pick failed on ${boardId}: ${res.error}`).toBe(true);
      continue;
    }

    if (
      phase === 'NIGHT_WOLF' ||
      phase === 'NIGHT_WOLF_BEAUTY' ||
      phase === 'NIGHT_SEER' ||
      phase === 'NIGHT_WITCH' ||
      phase === 'NIGHT_GUARD'
    ) {
      const pending = engine.getPendingSeats();
      expect(pending.length, `No pending seats in ${phase}`).toBeGreaterThan(0);

      for (const seat of pending) {
        if (engine.getState().phase !== phase) break;
        const latest = engine.getState();
        const view = projectForAI(latest, seat);

        if (phase === 'NIGHT_WOLF') {
          const chat = controller.chooseWolfChat(view);
          if (chat) {
            const chatRes = engine.submitWolfChat(seat, chat);
            expect(chatRes.ok, `Wolf chat failed: ${chatRes.error}`).toBe(true);
          }
        }

        const action = controller.chooseNightAction(projectForAI(engine.getState(), seat));
        const res = engine.submitNightAction(seat, action);
        expect(
          res.ok,
          `Night action ${action.actionType} failed for seat ${seat} in ${phase} on ${boardId}: ${res.error}`
        ).toBe(true);
      }
      continue;
    }

    if (phase === 'SHERIFF_SIGNUP') {
      const pending = engine.getPendingSeats();
      expect(pending.length).toBeGreaterThan(0);
      for (const seat of pending) {
        if (engine.getState().phase !== 'SHERIFF_SIGNUP') break;
        const view = projectForAI(engine.getState(), seat);
        const join = controller.decideSheriffSignup(view);
        const res = engine.submitSheriffSignup(seat, join);
        expect(res.ok, `Sheriff signup failed: ${res.error}`).toBe(true);
      }
      continue;
    }

    if (
      phase === 'SHERIFF_SPEECH' ||
      phase === 'SHERIFF_PK_SPEECH' ||
      phase === 'DAY_SPEECH' ||
      phase === 'DAY_PK_SPEECH' ||
      phase === 'LAST_WORDS'
    ) {
      const speakerSeat = engine.getSpeechTurnSeat();
      expect(speakerSeat, `Missing speaker in ${phase}`).not.toBeNull();
      const view = projectForAI(state, speakerSeat!);

      if (phase === 'SHERIFF_SPEECH' || phase === 'SHERIFF_PK_SPEECH' || phase === 'DAY_SPEECH') {
        const special = controller.decideSpecialDaySkill(view);
        if (special) {
          if (special.type === 'white_wolf_destruct') {
            const res = engine.submitWhiteWolfDestruct(speakerSeat!, special.targetSeat);
            expect(res.ok, `WWK destruct failed: ${res.error}`).toBe(true);
            continue;
          }
          if (special.type === 'knight_duel' && phase === 'DAY_SPEECH') {
            const res = engine.submitKnightDuel(speakerSeat!, special.targetSeat);
            expect(res.ok, `Knight duel failed: ${res.error}`).toBe(true);
            continue;
          }
        }
      }

      if (phase === 'SHERIFF_SPEECH' || phase === 'SHERIFF_PK_SPEECH') {
        if (controller.decideSheriffWithdraw(view)) {
          const res = engine.submitSheriffWithdraw(speakerSeat!);
          expect(res.ok, `Sheriff withdraw failed: ${res.error}`).toBe(true);
          continue;
        }
      }

      const generated = await controller.generateSpeech(view);
      expect(generated.content.trim().length).toBeGreaterThan(0);
      const res = engine.submitSpeech(speakerSeat!, generated.content, true, generated.claim);
      expect(res.ok, `Speech submit failed in ${phase}: ${res.error}`).toBe(true);
      continue;
    }

    if (
      phase === 'SHERIFF_VOTE' ||
      phase === 'SHERIFF_PK_VOTE' ||
      phase === 'DAY_VOTE' ||
      phase === 'DAY_PK_VOTE'
    ) {
      const pending = engine.getPendingSeats();
      expect(pending.length, `No pending voters in ${phase}`).toBeGreaterThan(0);
      for (const seat of pending) {
        if (engine.getState().phase !== phase) break;
        const view = projectForAI(engine.getState(), seat);
        const targetSeat = controller.chooseVote(view);
        const res = engine.submitVote(seat, targetSeat);
        expect(
          res.ok,
          `Vote failed for seat ${seat} -> ${targetSeat} in ${phase} on ${boardId}: ${res.error}`
        ).toBe(true);
      }
      continue;
    }

    if (
      phase === 'NIGHT_DEATH_SKILL' ||
      phase === 'DAY_DEATH_SKILL' ||
      phase === 'SHERIFF_HANDOVER'
    ) {
      const skill = state.pendingSkill;
      expect(skill, `Missing pendingSkill in ${phase}`).not.toBeNull();
      const view = projectForAI(state, skill!.seat);
      const targetSeat = controller.chooseDeathSkill(view, skill!.skillType);
      const res = engine.submitDeathSkill(skill!.seat, {
        skillType: skill!.skillType,
        targetSeat,
      });
      expect(
        res.ok,
        `Death skill ${skill!.skillType} failed for seat ${skill!.seat} -> ${targetSeat}: ${res.error}`
      ).toBe(true);
      continue;
    }

    throw new Error(`Unhandled game phase: ${phase}`);
  }

  controller.clearGame(gameId);
  return { steps, engine };
}

describe('Full Automated 10-Player AI-vs-AI GameEngine Flows (All 4 Boards)', () => {
  for (const boardId of ALL_BOARDS) {
    it(
      `completes full 10-player AI matches cleanly from start to GAME_OVER on ${boardId}`,
      async () => {
        // Run 10 full matches per board to exercise stochastic branches (PK, skills, thief deals)
        for (let run = 1; run <= 10; run++) {
          const { steps, engine } = await runFullAIMatch(boardId, run);
          const finalState = engine.getState();

          expect(finalState.phase).toBe('GAME_OVER');
          expect(finalState.winner === 'good' || finalState.winner === 'wolf').toBe(true);
          expect(steps).toBeGreaterThan(0);

          const summary = finalState.gameOverSummary;
          expect(summary).toBeDefined();
          expect(summary!.boardId).toBe(boardId);
          expect(summary!.winner).toBe(finalState.winner);
          expect(summary!.winReason.trim().length).toBeGreaterThan(0);
          expect(summary!.totalDays).toBeGreaterThanOrEqual(1);
          expect(summary!.endedAt).toBeGreaterThanOrEqual(summary!.startedAt);
          expect(summary!.players).toHaveLength(10);
          expect(summary!.events.length).toBeGreaterThan(0);

          if (boardId === 'yule_thief_sheriff') {
            expect(summary!.thiefReveal).not.toBeNull();
            expect(summary!.thiefReveal!.originalSeat).toBeGreaterThanOrEqual(1);
            expect(summary!.thiefReveal!.originalSeat).toBeLessThanOrEqual(10);
            expect(summary!.thiefReveal!.options).toHaveLength(2);
            expect(summary!.players.some((p) => p.role === 'thief')).toBe(false);
          } else {
            expect(summary!.thiefReveal).toBeNull();
          }

          for (const p of summary!.players) {
            expect(p.seat).toBeGreaterThanOrEqual(1);
            expect(p.seat).toBeLessThanOrEqual(10);
            expect(p.stats.survivalDays).toBeGreaterThanOrEqual(1);
            expect(p.stats.mvpScore).toBeGreaterThanOrEqual(0);
          }
        }
      },
      30000
    );
  }
});
