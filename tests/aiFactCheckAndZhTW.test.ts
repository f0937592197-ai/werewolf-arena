import { describe, expect, it } from 'vitest';
import { BOARD_LIST, BOARDS } from '../shared/boards';
import { ROLES_MAP } from '../shared/roles';
import { AI_VOICE_IDS, AI_VOICE_PROFILES, HOST_VOICE_PROFILES } from '../shared/voices';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { projectForAI } from '../server/engine/StateProjector';
import { HostNarrationEngine } from '../server/host/HostNarrationEngine';
import {
  BANNED_RAW_JARGON,
  containsSimplifiedChinese,
  verifySpeechAgainstHistory,
} from '../server/ai/FactChecker';
import { AIController } from '../server/ai/AIController';

function createTenAIPlayers(): InitialPlayerInput[] {
  return Array.from({ length: 10 }, (_, i) => ({
    id: `p_${i + 1}`,
    seat: i + 1,
    name: `玩家${i + 1}`,
    avatarId: i + 1,
    isAI: true,
    voiceId: AI_VOICE_IDS[i % AI_VOICE_IDS.length],
    isConnected: true,
    isReady: true,
    isHost: i === 0,
  }));
}

describe('Taiwanese Traditional Chinese, zh-TW Voices, Low-Jargon & AI Fact-Checking', () => {
  it('configures all 10 AI voices and 4 Host voices with zh-TW priority and zero zh-CN defaults', () => {
    for (const profile of Object.values(AI_VOICE_PROFILES)) {
      expect(profile.neuralVoice.startsWith('zh-TW-')).toBe(true);
      expect(profile.taiwanVoice.startsWith('zh-TW-')).toBe(true);
      expect(profile.neuralVoice).not.toContain('zh-CN');
      expect(profile.browserLang).toBe('zh-TW');
      expect(containsSimplifiedChinese(profile.sampleText)).toBe(false);
      for (const jargon of BANNED_RAW_JARGON) {
        expect(profile.sampleText).not.toContain(jargon);
      }
    }

    for (const profile of Object.values(HOST_VOICE_PROFILES)) {
      expect(profile.neuralVoice.startsWith('zh-TW-')).toBe(true);
      expect(profile.taiwanVoice.startsWith('zh-TW-')).toBe(true);
      expect(profile.neuralVoice).not.toContain('zh-CN');
      expect(profile.browserLang).toBe('zh-TW');
      expect(containsSimplifiedChinese(profile.sampleText)).toBe(false);
    }
  });

  it('keeps role descriptions, board copy, and host narration free of Simplified Chinese and raw jargon', () => {
    for (const role of Object.values(ROLES_MAP)) {
      const combined = `${role.name} ${role.shortDesc} ${role.abilityDesc} ${role.tips}`;
      expect(containsSimplifiedChinese(combined)).toBe(false);
      for (const jargon of BANNED_RAW_JARGON) {
        expect(combined).not.toContain(jargon);
      }
    }

    for (const board of BOARD_LIST) {
      const combined = `${board.name} ${board.tagline} ${board.description} ${board.features.join(' ')}`;
      expect(containsSimplifiedChinese(combined)).toBe(false);
      for (const jargon of BANNED_RAW_JARGON) {
        expect(combined).not.toContain(jargon);
      }
    }

    const narrator = new HostNarrationEngine({
      boardId: 'classic_guard',
      rules: BOARDS.classic_guard.defaultRules,
    });
    for (const def of narrator.getNightRoleSequence()) {
      const combined = `${def.displayName} ${def.openText} ${def.closeText}`;
      expect(containsSimplifiedChinese(combined)).toBe(false);
      for (const jargon of BANNED_RAW_JARGON) {
        expect(combined).not.toContain(jargon);
      }
    }
  });

  it('generates plain Taiwanese Traditional Chinese AI speeches verified against real structured history', async () => {
    const engine = new GameEngine({
      gameId: 'zh-fact-1',
      roomCode: 'ZH0001',
      boardId: 'classic_guard',
      players: createTenAIPlayers(),
    });

    engine.startGame();
    engine.proceedFromRoleAssignment();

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

    // First speaker makes a real public speech
    const firstSeat = engine.getSpeechTurnSeat()!;
    engine.submitSpeech(firstSeat, '我是平民，我覺得前面資訊還不夠，先聽聽大家怎麼分析。', true);

    // Next 3 AI speakers generate speeches via full autonomous AIController pipeline
    const controller = new AIController();
    for (let i = 0; i < 3; i++) {
      const seat = engine.getSpeechTurnSeat()!;
      const view = projectForAI(engine.getState(), seat);
      expect(view.history.entries.length).toBeGreaterThan(0);

      const { content } = await controller.generateSpeech(view);
      expect(content.length).toBeGreaterThan(10);
      expect(containsSimplifiedChinese(content)).toBe(false);
      for (const jargon of BANNED_RAW_JARGON) {
        expect(content).not.toContain(jargon);
      }

      engine.submitSpeech(seat, content, true);
    }

    // FactChecker catches hallucinated vote/death/claim events that never occurred
    const checkSeat = engine.getSpeechTurnSeat()!;
    const checkView = projectForAI(engine.getState(), checkSeat);
    const fabricated = '剛才 9 號投了 2 號，而且 5 號已經出局了，這就是標準的查殺跟歸票。';
    const verified = verifySpeechAgainstHistory(fabricated, checkView, checkView.history);
    expect(verified.hadHallucination).toBe(true);
    expect(verified.corrections.length).toBeGreaterThan(0);
    for (const jargon of BANNED_RAW_JARGON) {
      expect(verified.text).not.toContain(jargon);
    }
  });
});
