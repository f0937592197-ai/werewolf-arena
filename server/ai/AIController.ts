import type {
  AIView,
  NightActionPayload,
  RoleId,
  SpeechClaim,
} from '../../shared/types';
import {
  buildAIReasoningContext,
  type AIReasoningContext,
} from './AIContextBuilder';
import { AIMemory, type AIMemorySnapshot } from './AIMemory';
import {
  AutonomousReasoner,
  type AutonomousDecisionPlan,
} from './AutonomousReasoner';
import {
  chooseDayVote,
  chooseDeathSkillTarget,
  chooseGuardTarget,
  chooseSeerTarget,
  chooseSheriffVote,
  chooseThiefRole,
  chooseWitchAction,
  chooseWolfBeautyCharm,
  chooseWolfTarget,
  decideKnightDuel,
  decideSheriffSignup,
  decideSheriffWithdraw,
  decideWhiteWolfDestruct,
} from './AutonomousStrategy';
import {
  generateAutonomousSpeech,
  generateWolfChat,
} from './AutonomousDialogueEngine';

/**
 * Top-level autonomous AI coordinator strictly isolated from GameState.
 * Coordinates AIMemory, 4-layer AIContextBuilder, 10-step AutonomousReasoner,
 * AutonomousStrategy, and AutonomousDialogueEngine.
 */
export class AIController {
  private readonly memories = new Map<string, Map<number, AIMemory>>();
  private readonly reasoner = new AutonomousReasoner();

  private getOrCreateMemory(view: AIView): AIMemory {
    let gameMap = this.memories.get(view.gameId);
    if (!gameMap) {
      gameMap = new Map<number, AIMemory>();
      this.memories.set(view.gameId, gameMap);
    }

    let memory = gameMap.get(view.mySeat);
    if (!memory) {
      memory = new AIMemory(
        view.gameId,
        view.playerPrivate.mySeat,
        view.playerPrivate.myRole,
        view.playerPrivate.myCamp
      );
      gameMap.set(view.mySeat, memory);
    }

    return memory;
  }

  private prepareReasoning(view: AIView): {
    memory: AIMemory;
    ctx: AIReasoningContext;
    plan: AutonomousDecisionPlan;
  } {
    const memory = this.getOrCreateMemory(view);
    const ctx = buildAIReasoningContext(view, memory);
    const plan = this.reasoner.analyze(ctx, memory);
    return { memory, ctx, plan };
  }

  public getMemorySnapshot(gameId: string, seat: number): AIMemorySnapshot | null {
    const memory = this.memories.get(gameId)?.get(seat);
    return memory ? memory.getSnapshot() : null;
  }

  public clearGame(gameId: string): void {
    this.memories.delete(gameId);
  }

  public chooseThiefRole(view: AIView): RoleId {
    const memory = this.getOrCreateMemory(view);
    const ctx = buildAIReasoningContext(view, memory);
    return chooseThiefRole(ctx);
  }

  public chooseNightAction(view: AIView): NightActionPayload {
    const { ctx, plan } = this.prepareReasoning(view);
    const phase = ctx.publicState.phase;
    const role = ctx.playerPrivate.myRole;

    if (
      phase === 'NIGHT_WOLF_BEAUTY' ||
      (phase !== 'NIGHT_WOLF' && role === 'wolf_beauty')
    ) {
      return {
        actionType: 'wolf_beauty_charm',
        targetSeat: chooseWolfBeautyCharm(ctx, plan),
      };
    }

    if (phase === 'NIGHT_SEER' || role === 'seer') {
      return {
        actionType: 'seer_check',
        targetSeat: chooseSeerTarget(ctx, plan),
      };
    }

    if (phase === 'NIGHT_WITCH' || role === 'witch') {
      const { useAntidote, poisonTarget } = chooseWitchAction(ctx, plan);
      return {
        actionType: 'witch_action',
        witchUseAntidote: useAntidote,
        witchPoisonTarget: poisonTarget,
      };
    }

    if (phase === 'NIGHT_GUARD' || role === 'guard') {
      return {
        actionType: 'guard_protect',
        targetSeat: chooseGuardTarget(ctx, plan),
      };
    }

    return {
      actionType: 'wolf_kill',
      targetSeat: chooseWolfTarget(ctx, plan),
    };
  }

  public chooseWolfChat(view: AIView): string | null {
    const { ctx, plan } = this.prepareReasoning(view);
    return generateWolfChat(ctx, plan);
  }

  public decideSheriffSignup(view: AIView): boolean {
    const { ctx, plan } = this.prepareReasoning(view);
    return decideSheriffSignup(ctx, plan);
  }

  public decideSheriffWithdraw(view: AIView): boolean {
    const { ctx, plan } = this.prepareReasoning(view);
    return decideSheriffWithdraw(ctx, plan);
  }

  public async generateSpeech(
    view: AIView
  ): Promise<{ content: string; claim?: SpeechClaim }> {
    const { memory, ctx, plan } = this.prepareReasoning(view);
    return generateAutonomousSpeech(ctx, plan, memory);
  }

  public chooseVote(view: AIView): number | null {
    const { memory, ctx, plan } = this.prepareReasoning(view);
    const phase = ctx.publicState.phase;

    let targetSeat: number | null;
    let reason: string;

    if (phase === 'SHERIFF_VOTE' || phase === 'SHERIFF_PK_VOTE') {
      targetSeat = chooseSheriffVote(ctx, plan);
      reason =
        targetSeat !== null
          ? `警長投票支持 ${targetSeat}號`
          : '警長投票選擇棄票';
    } else {
      targetSeat = chooseDayVote(ctx, plan);
      if (targetSeat !== null) {
        const hyp = ctx.memory.ownHypotheses[targetSeat];
        const latestReason = hyp?.reasons[hyp.reasons.length - 1];
        reason = latestReason
          ? `放逐投票投給 ${targetSeat}號（${latestReason}）`
          : `放逐投票投給 ${targetSeat}號`;
      } else {
        reason = '資訊不足選擇棄票';
      }
    }

    memory.recordMyVote(ctx.publicState.day, phase, targetSeat, reason);
    return targetSeat;
  }

  public chooseDeathSkill(
    view: AIView,
    skillType: 'hunter' | 'black_wolf_king' | 'sheriff_handover'
  ): number | null {
    const { ctx, plan } = this.prepareReasoning(view);
    return chooseDeathSkillTarget(ctx, plan, skillType);
  }

  public decideSpecialDaySkill(
    view: AIView
  ): { type: 'white_wolf_destruct' | 'knight_duel'; targetSeat: number } | null {
    const { ctx, plan } = this.prepareReasoning(view);

    if (ctx.playerPrivate.myRole === 'white_wolf_king') {
      const targetSeat = decideWhiteWolfDestruct(ctx, plan);
      if (targetSeat !== null) {
        return { type: 'white_wolf_destruct', targetSeat };
      }
    }

    if (ctx.playerPrivate.myRole === 'knight') {
      const targetSeat = decideKnightDuel(ctx, plan);
      if (targetSeat !== null) {
        return { type: 'knight_duel', targetSeat };
      }
    }

    return null;
  }
}

export const aiController = new AIController();
