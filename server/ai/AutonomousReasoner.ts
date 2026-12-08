import { BOARDS } from '../../shared/boards';
import { getRoleDef } from '../../shared/roles';
import type {
  Camp,
  GameEvent,
  GamePhase,
  PublicPlayerView,
  RoleId,
  SpeechMessage,
  VoteRoundRecord,
} from '../../shared/types';
import { isWolfRole } from '../engine/RoleEngine';
import type { AIReasoningContext } from './AIContextBuilder';
import type { AIMemory, AIMemorySnapshot, BeliefShiftRecord } from './AIMemory';

export type SpeechMode =
  | 'open_conclusion'
  | 'question_first'
  | 'rebuttal'
  | 'self_defense'
  | 'revision'
  | 'recap_analysis'
  | 'hypothesis_compare'
  | 'cautious_hold'
  | 'role_report'
  | 'vote_explanation';

export type TargetSpeechLength = 'short' | 'medium' | 'detailed';

export type InfoRichness = 'scarce' | 'moderate' | 'rich';

export interface SeerClaimRecord {
  seat: number;
  day: number;
  checkedSeat: number;
  result: Camp;
}

export interface WorldLineEvaluation {
  seerSeat: number;
  score: number;
  contradictions: string[];
  supports: string[];
}

export interface AutonomousDecisionPlan {
  primarySuspects: number[];
  trustedSeats: number[];
  contestedSeers: number[];
  preferredVoteTarget: number | null;
  beliefShiftsThisTurn: BeliefShiftRecord[];
  underPressure: boolean;
  accusedBySeats: number[];
  infoRichness: InfoRichness;
  speechMode: SpeechMode;
  targetLength: TargetSpeechLength;
  keyEvidence: string[];
  claimedRoles: Record<number, RoleId>;
  seerClaims: SeerClaimRecord[];
  worldLines: WorldLineEvaluation[];
  confirmedGoodSeats: Set<number>;
  confirmedWolfSeats: Set<number>;
  silverWaterSeats: Set<number>;
  wolfTeammates: Set<number>;
  accusedBy: Record<number, Set<number>>;
  defendedBy: Record<number, Set<number>>;
  shouldBluffSeer: boolean;
  aliveWolfEstimate: number;
  aliveGodEstimate: number;
  updatedMemory: AIMemorySnapshot;
}

interface ReasonerIncrementalState {
  processedSpeechIds: Set<string>;
  processedVoteCount: number;
  processedDeathCount: number;
  processedEventIds: Set<string>;
  claimedRoles: Record<number, RoleId>;
  seerClaims: SeerClaimRecord[];
  confirmedGoodSeats: Set<number>;
  confirmedWolfSeats: Set<number>;
  silverWaterSeats: Set<number>;
  wolfTeammates: Set<number>;
  accusedBy: Record<number, Set<number>>;
  defendedBy: Record<number, Set<number>>;
  boostedDeadSeerCredibility: Set<number>;
  checkedMeWolfBy: Set<number>;
  lastSpeechEvaluatedBySeat: Record<number, number>;
}

function clampProb(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function createInitialState(): ReasonerIncrementalState {
  const accusedBy: Record<number, Set<number>> = {};
  const defendedBy: Record<number, Set<number>> = {};
  for (let seat = 1; seat <= 10; seat++) {
    accusedBy[seat] = new Set();
    defendedBy[seat] = new Set();
  }
  return {
    processedSpeechIds: new Set(),
    processedVoteCount: 0,
    processedDeathCount: 0,
    processedEventIds: new Set(),
    claimedRoles: {},
    seerClaims: [],
    confirmedGoodSeats: new Set(),
    confirmedWolfSeats: new Set(),
    silverWaterSeats: new Set(),
    wolfTeammates: new Set(),
    accusedBy,
    defendedBy,
    boostedDeadSeerCredibility: new Set(),
    checkedMeWolfBy: new Set(),
    lastSpeechEvaluatedBySeat: {},
  };
}

/**
 * 10-Step Situational Autonomous Reasoning Engine.
 * Operates strictly on the 4-layer AIReasoningContext + AIMemory.
 * Zero fixed personality weights, zero GameState imports, zero hidden role leakage.
 */
export class AutonomousReasoner {
  private readonly stateByMemory = new WeakMap<AIMemory, ReasonerIncrementalState>();

  private getState(memory: AIMemory, ctx: AIReasoningContext): ReasonerIncrementalState {
    let state = this.stateByMemory.get(memory);
    if (!state) {
      state = createInitialState();
      this.stateByMemory.set(memory, state);
    }
    for (const p of ctx.publicState.players) {
      if (!state.accusedBy[p.seat]) state.accusedBy[p.seat] = new Set();
      if (!state.defendedBy[p.seat]) state.defendedBy[p.seat] = new Set();
    }
    return state;
  }

  /**
   * Executes the full 10-step reasoning pipeline and updates AIMemory in-place.
   */
  public analyze(ctx: AIReasoningContext, memory: AIMemory): AutonomousDecisionPlan {
    const state = this.getState(memory, ctx);
    const { publicState } = ctx;
    const shiftStartIdx = memory.beliefShifts.length;
    const keyEvidence: string[] = [];

    // Step 1: Board & Rule Situational Baseline
    const baseline = this.step1BoardBaseline(ctx, state);

    // Step 2: Private & Hard Fact Anchoring
    this.step2AnchorPrivateAndRevealedFacts(ctx, memory, state);

    // Step 3: Speech & Claim Extraction
    this.step3AnalyzeSpeeches(ctx, memory, state, keyEvidence);

    // Step 4: Vote History & Coalition Analysis
    this.step4AnalyzeVotes(ctx, memory, state, keyEvidence);

    // Step 5: Death, Knight Duel & Night Outcome Deduction
    this.step5AnalyzeDeathsAndEvents(ctx, memory, state, keyEvidence);

    // Step 6: World-Line / Contested Seer Synthesis
    const worldLines = this.step6EvaluateWorldLines(ctx, memory, state, keyEvidence);

    // Step 7: Hypothesis Calibration & Hard Fact Reassertion
    this.step7CalibrateHypotheses(ctx, memory, state, worldLines);

    // Collect belief shifts recorded during this reasoning pass
    const beliefShiftsThisTurn = memory.beliefShifts
      .slice(shiftStartIdx)
      .map((b) => ({ ...b }));

    // Step 8: Threat, Pressure & Information Richness Assessment
    const {
      underPressure,
      accusedBySeats,
      infoRichness,
    } = this.step8AssessPressureAndInfo(ctx, memory, state, beliefShiftsThisTurn);

    // Step 9: Dynamic Speech Mode & Target Length Selection
    const shouldBluffSeer = this.decideSituationalWolfBluff(ctx, state);
    const { speechMode, targetLength } = this.step9SelectSpeechModeAndLength(
      ctx,
      memory,
      state,
      beliefShiftsThisTurn,
      underPressure,
      infoRichness,
      shouldBluffSeer
    );

    // Step 10: Actionable Decision Plan Synthesis
    const plan = this.step10SynthesizePlan(
      ctx,
      memory,
      state,
      baseline,
      worldLines,
      beliefShiftsThisTurn,
      underPressure,
      accusedBySeats,
      infoRichness,
      speechMode,
      targetLength,
      keyEvidence,
      shouldBluffSeer
    );

    // Keep context snapshot aligned with newly updated hypotheses & belief shifts
    ctx.memory = plan.updatedMemory;
    return plan;
  }

  private step1BoardBaseline(
    ctx: AIReasoningContext,
    state: ReasonerIncrementalState
  ): { totalWolves: number; totalGods: number; aliveWolfEstimate: number; aliveGodEstimate: number } {
    const board = BOARDS[ctx.publicState.boardId];
    const entries = board?.roles ?? [];
    let totalWolves = 0;
    let totalGods = 0;

    for (const entry of entries) {
      const def = getRoleDef(entry.roleId);
      if (def.camp === 'wolf') totalWolves += entry.count;
      else if (def.category === 'god') totalGods += entry.count;
    }

    if (totalWolves === 0) totalWolves = 3;
    if (totalGods === 0) totalGods = 4;

    const deadConfirmedWolves = ctx.publicState.players.filter(
      (p) =>
        !p.isAlive &&
        (state.confirmedWolfSeats.has(p.seat) ||
          (p.revealedRole && getRoleDef(p.revealedRole).camp === 'wolf'))
    ).length;

    const deadConfirmedGods = ctx.publicState.players.filter(
      (p) =>
        !p.isAlive &&
        p.revealedRole &&
        getRoleDef(p.revealedRole).category === 'god'
    ).length;

    return {
      totalWolves,
      totalGods,
      aliveWolfEstimate: Math.max(0, totalWolves - deadConfirmedWolves),
      aliveGodEstimate: Math.max(0, totalGods - deadConfirmedGods),
    };
  }

  private step2AnchorPrivateAndRevealedFacts(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState
  ): void {
    const { publicState, playerPrivate, teamPrivate } = ctx;

    // Self anchoring
    if (playerPrivate.myCamp === 'good') {
      state.confirmedGoodSeats.add(playerPrivate.mySeat);
    } else {
      state.wolfTeammates.add(playerPrivate.mySeat);
    }

    // Legal wolf teammate info (layer 3, wolves only)
    if (teamPrivate && isWolfRole(playerPrivate.myRole)) {
      for (const tm of teamPrivate.wolfTeammates) {
        state.wolfTeammates.add(tm.seat);
      }
    }

    // Legal Seer checks (layer 2)
    if (playerPrivate.seerChecks) {
      for (const check of playerPrivate.seerChecks) {
        if (check.camp === 'good') {
          state.confirmedGoodSeats.add(check.targetSeat);
        } else {
          state.confirmedWolfSeats.add(check.targetSeat);
        }
      }
    }

    // Legal Witch silver water (layer 2)
    const victimSeat = playerPrivate.witchState?.tonightVictimSeat;
    if (victimSeat !== null && victimSeat !== undefined) {
      state.silverWaterSeats.add(victimSeat);
    }
    for (const sw of memory.privateFacts.silverWaters) {
      state.silverWaterSeats.add(sw);
    }

    // Public revealed roles (layer 1)
    for (const p of publicState.players) {
      if (!p.revealedRole) continue;
      const camp = p.revealedCamp ?? getRoleDef(p.revealedRole).camp;
      state.claimedRoles[p.seat] = p.revealedRole;
      if (camp === 'good') {
        state.confirmedGoodSeats.add(p.seat);
      } else {
        state.confirmedWolfSeats.add(p.seat);
      }
    }
  }

  private step3AnalyzeSpeeches(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    keyEvidence: string[]
  ): void {
    const { publicState, playerPrivate } = ctx;

    for (const speech of publicState.speeches) {
      if (state.processedSpeechIds.has(speech.id)) continue;
      state.processedSpeechIds.add(speech.id);
      if (speech.isWolfChat) continue;

      this.evaluateSingleSpeech(ctx, memory, state, speech, keyEvidence);
    }

    // Add concise summary of latest contested claims for downstream dialogue
    if (playerPrivate.myCamp === 'good') {
      const seerList = this.getContestedSeerSeats(state);
      if (seerList.length >= 2) {
        keyEvidence.push(`場上出現多張預言家對跳（${seerList.map((s) => `${s}號`).join('、')}）`);
      }
    }
  }

  private evaluateSingleSpeech(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    speech: SpeechMessage,
    keyEvidence: string[]
  ): void {
    const { publicState, playerPrivate } = ctx;
    const speaker = speech.seat;
    const claim = speech.claim;

    if (speaker === playerPrivate.mySeat) {
      // Still track our own claimed role publicly so we remember what we claimed
      if (claim?.claimedRole) {
        state.claimedRoles[speaker] = claim.claimedRole;
      }
      return;
    }

    // Analyze role claim contradictions / collisions
    if (claim?.claimedRole) {
      const prevClaim = state.claimedRoles[speaker];
      if (prevClaim && prevClaim !== claim.claimedRole && prevClaim !== 'villager') {
        this.shiftSeatProbability(
          memory,
          state,
          speaker,
          +26,
          speech.day,
          speech.phase,
          `發言中途改口身分（從${getRoleDef(prevClaim).name}改稱${getRoleDef(claim.claimedRole).name}）`,
          10
        );
        keyEvidence.push(`${speaker}號前後穿衣改口`);
      }
      state.claimedRoles[speaker] = claim.claimedRole;

      const roleDef = getRoleDef(claim.claimedRole);
      if (roleDef.isUnique) {
        // Direct collision with our own unique good role
        if (
          claim.claimedRole === playerPrivate.myRole &&
          playerPrivate.myCamp === 'good'
        ) {
          state.confirmedWolfSeats.add(speaker);
          this.setSeatProbability(
            memory,
            state,
            speaker,
            96,
            speech.day,
            speech.phase,
            `與己方唯一神職【${roleDef.name}】撞車穿衣服`,
            10,
            undefined,
            95
          );
          keyEvidence.push(`${speaker}號冒認我的${roleDef.name}身分`);
        }

        const otherClaimants = Object.entries(state.claimedRoles)
          .filter(([s, r]) => Number(s) !== speaker && r === claim.claimedRole)
          .map(([s]) => Number(s));

        if (otherClaimants.length > 0) {
          for (const other of [speaker, ...otherClaimants]) {
            if (other === playerPrivate.mySeat) continue;
            this.shiftSeatProbability(
              memory,
              state,
              other,
              +14,
              speech.day,
              speech.phase,
              `與 ${other === speaker ? otherClaimants.join('、') : speaker}號對跳【${roleDef.name}】`,
              12
            );
          }
        }
      }
    }

    // Track Seer check claims
    if (
      claim?.claimedRole === 'seer' &&
      claim.checkedSeat !== undefined &&
      claim.checkResult !== undefined
    ) {
      const duplicate = state.seerClaims.some(
        (c) =>
          c.seat === speaker &&
          c.day === speech.day &&
          c.checkedSeat === claim.checkedSeat
      );
      if (!duplicate) {
        state.seerClaims.push({
          seat: speaker,
          day: speech.day,
          checkedSeat: claim.checkedSeat,
          result: claim.checkResult,
        });
      }

      const target = claim.checkedSeat;
      const result = claim.checkResult;

      if (playerPrivate.myCamp === 'good') {
        if (target === playerPrivate.mySeat && result === 'wolf') {
          state.confirmedWolfSeats.add(speaker);
          state.checkedMeWolfBy.add(speaker);
          this.setSeatProbability(
            memory,
            state,
            speaker,
            98,
            speech.day,
            speech.phase,
            `強行查驗己方好人是壞人，必為冒充跳出`,
            8,
            undefined,
            98
          );
          keyEvidence.push(`${speaker}號宣稱查驗出我是壞人`);
        } else if (target === playerPrivate.mySeat && result === 'good') {
          if (playerPrivate.myRole !== 'seer') {
            this.shiftSeatProbability(
              memory,
              state,
              speaker,
              -18,
              speech.day,
              speech.phase,
              `向己方給出好人認證，目前好感度提升`,
              12,
              'seer'
            );
            keyEvidence.push(`${speaker}號認證我是好人`);
          }
        } else if (state.confirmedWolfSeats.has(target) && result === 'good') {
          state.confirmedWolfSeats.add(speaker);
          this.setSeatProbability(
            memory,
            state,
            speaker,
            95,
            speech.day,
            speech.phase,
            `替已確認狼人 ${target}號做出假的好人認證`,
            10,
            undefined,
            95
          );
          keyEvidence.push(`${speaker}號替狼人 ${target}號背書好人身分`);
        } else if (state.confirmedGoodSeats.has(target) && result === 'wolf') {
          state.confirmedWolfSeats.add(speaker);
          this.setSeatProbability(
            memory,
            state,
            speaker,
            95,
            speech.day,
            speech.phase,
            `指控已確認好人 ${target}號是狼人`,
            10,
            undefined,
            95
          );
          keyEvidence.push(`${speaker}號咬錯確認的好人 ${target}號`);
        } else {
          const seerClaimants = this.getContestedSeerSeats(state);
          if (seerClaimants.length === 1 && playerPrivate.myRole !== 'seer') {
            if (result === 'good') {
              this.shiftSeatProbability(
                memory,
                state,
                target,
                -14,
                speech.day,
                speech.phase,
                `單邊預言家 ${speaker}號給出好人認證`,
                12
              );
            } else {
              this.shiftSeatProbability(
                memory,
                state,
                target,
                +24,
                speech.day,
                speech.phase,
                `單邊預言家 ${speaker}號查出狼人`,
                12
              );
            }
          } else if (seerClaimants.length >= 2) {
            const speakerCred = Math.max(0.15, (100 - memory.getHypothesis(speaker).wolfProbability) / 100);
            if (result === 'good') {
              this.shiftSeatProbability(
                memory,
                state,
                target,
                -8 * speakerCred,
                speech.day,
                speech.phase,
                `預言家競爭中獲得 ${speaker}號好人認證`,
                14
              );
            } else {
              this.shiftSeatProbability(
                memory,
                state,
                target,
                +14 * speakerCred,
                speech.day,
                speech.phase,
                `預言家競爭中被 ${speaker}號指控為狼`,
                14
              );
            }
          }
        }

        // Witch silver water jumping Seer against real Seer -> wolf self-knife alert
        if (
          state.silverWaterSeats.has(speaker) &&
          playerPrivate.myRole === 'seer' &&
          claim.claimedRole === 'seer'
        ) {
          this.setSeatProbability(
            memory,
            state,
            speaker,
            96,
            speech.day,
            speech.phase,
            `昨晚受救者竟與真預言家競爭，高度疑似首夜故意自殘搶跳`,
            10
          );
        }
      }
    }

    // Track accusations
    if (claim?.accusedSeats) {
      for (const target of claim.accusedSeats) {
        if (target === speaker) continue;
        state.accusedBy[target]?.add(speaker);

        if (target === playerPrivate.mySeat) {
          keyEvidence.push(`${speaker}號在發言中點殺我`);
        }

        const targetHyp = memory.getHypothesis(target);
        const speakerHyp = memory.getHypothesis(speaker);

        if (state.confirmedGoodSeats.has(target) || targetHyp.wolfProbability <= 18) {
          this.shiftSeatProbability(
            memory,
            state,
            speaker,
            +11,
            speech.day,
            speech.phase,
            `無端攻擊可信好人 ${target}號`,
            10
          );
        } else if (state.confirmedWolfSeats.has(target)) {
          // Attacking a confirmed wolf increases speaker's good credibility!
          this.shiftSeatProbability(
            memory,
            state,
            speaker,
            -14,
            speech.day,
            speech.phase,
            `在發言中精準點抓已確認狼人 ${target}號`,
            10
          );
          keyEvidence.push(`${speaker}號有主動打狼 ${target}號`);
        }

        if (state.confirmedGoodSeats.has(speaker) || speakerHyp.wolfProbability <= 25) {
          this.shiftSeatProbability(
            memory,
            state,
            target,
            +9,
            speech.day,
            speech.phase,
            `被可信玩家 ${speaker}號重點質疑`,
            12
          );
        }
      }
    }

    // Track defenses
    if (claim?.defendedSeats) {
      for (const target of claim.defendedSeats) {
        if (target === speaker) continue;
        state.defendedBy[target]?.add(speaker);

        const targetHyp = memory.getHypothesis(target);
        const speakerHyp = memory.getHypothesis(speaker);

        if (state.confirmedWolfSeats.has(target) || targetHyp.wolfProbability >= 78) {
          this.shiftSeatProbability(
            memory,
            state,
            speaker,
            +14,
            speech.day,
            speech.phase,
            `發言替高疑／已確認狼人 ${target}號作保`,
            10
          );
          keyEvidence.push(`${speaker}號公開力保高疑對象 ${target}號`);
        } else if (state.confirmedGoodSeats.has(target) || targetHyp.wolfProbability <= 22) {
          // Defending a confirmed good player slightly lowers suspicion on speaker too
          if (state.confirmedGoodSeats.has(target)) {
            this.shiftSeatProbability(
              memory,
              state,
              speaker,
              -8,
              speech.day,
              speech.phase,
              `站在已確認好人 ${target}號視角協助排坑`,
              12
            );
          }
          if (state.confirmedGoodSeats.has(speaker) || speakerHyp.wolfProbability <= 24) {
            this.shiftSeatProbability(
              memory,
              state,
              target,
              -8,
              speech.day,
              speech.phase,
              `獲得可信玩家 ${speaker}號保人`,
              12
            );
          }
        }
      }
    }

    // Credible defense check: if a previously suspected seat gives a substantive, non-contradictory defense
    const currentHyp = memory.getHypothesis(speaker);
    const wasSuspected =
      memory.previouslySuspected.has(speaker) || currentHyp.wolfProbability >= 60;
    const hasHardContradiction =
      state.confirmedWolfSeats.has(speaker) ||
      state.checkedMeWolfBy.has(speaker);

    const lastEvalDay = state.lastSpeechEvaluatedBySeat[speaker] ?? 0;
    if (
      wasSuspected &&
      !hasHardContradiction &&
      speech.day > lastEvalDay &&
      speech.content.trim().length >= 42 &&
      (claim?.defendedSeats?.some((d) => state.confirmedGoodSeats.has(d)) ||
        claim?.accusedSeats?.some((a) => !state.confirmedGoodSeats.has(a)))
    ) {
      state.lastSpeechEvaluatedBySeat[speaker] = speech.day;
      this.shiftSeatProbability(
        memory,
        state,
        speaker,
        -13,
        speech.day,
        speech.phase,
        `被質疑後交代出具體想法與集中投票邏輯，態度較為誠懇`,
        11
      );
      keyEvidence.push(`${speaker}號最新說明發言較有條理`);
    }

    // Notice very evasive/empty late-day speech
    if (
      speech.day >= 2 &&
      speech.content.trim().length < 18 &&
      !claim?.claimedRole &&
      !state.confirmedGoodSeats.has(speaker)
    ) {
      this.shiftSeatProbability(
        memory,
        state,
        speaker,
        +7,
        speech.day,
        speech.phase,
        `第 ${speech.day} 天仍過度簡短划水、未給實質視角`,
        12
      );
    }

    // Ensure keyEvidence doesn't reference dead unused variables
    void publicState;
  }

  private step4AnalyzeVotes(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    keyEvidence: string[]
  ): void {
    const { publicState, playerPrivate } = ctx;

    while (state.processedVoteCount < publicState.voteHistory.length) {
      const round = publicState.voteHistory[state.processedVoteCount];
      state.processedVoteCount++;
      this.evaluateVoteRound(ctx, memory, state, round, keyEvidence);
    }

    // Retroactive re-evaluation of past day votes against newly confirmed wolves/goods
    for (const round of publicState.voteHistory) {
      if (round.phase !== 'DAY_VOTE' && round.phase !== 'DAY_PK_VOTE') continue;
      if (round.resultSeat === null) continue;
      const exiled = round.resultSeat;
      if (!state.confirmedWolfSeats.has(exiled)) continue;

      for (const [voterStr, target] of Object.entries(round.votes)) {
        const voter = Number(voterStr);
        if (voter === playerPrivate.mySeat || state.wolfTeammates.has(voter)) continue;
        if (target === exiled) {
          // Only apply gentle retroactive credit if not already credited in reasons
          const reason = `先前曾投票放逐已確認狼人 ${exiled}號`;
          const hyp = memory.getHypothesis(voter);
          if (!hyp.reasons.includes(reason)) {
            this.shiftSeatProbability(
              memory,
              state,
              voter,
              -16,
              publicState.day,
              publicState.phase,
              reason,
              10
            );
            keyEvidence.push(`${voter}號曾投出確認狼人 ${exiled}號`);
          }
        }
      }
    }
  }

  private evaluateVoteRound(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    round: VoteRoundRecord,
    keyEvidence: string[]
  ): void {
    const { playerPrivate } = ctx;

    if (round.phase === 'DAY_VOTE' || round.phase === 'DAY_PK_VOTE') {
      const exiledSeat = round.resultSeat;
      const exiledIsWolf =
        exiledSeat !== null &&
        (state.confirmedWolfSeats.has(exiledSeat) ||
          memory.getHypothesis(exiledSeat).wolfProbability >= 80);
      const exiledIsGood =
        exiledSeat !== null &&
        (state.confirmedGoodSeats.has(exiledSeat) ||
          memory.getHypothesis(exiledSeat).wolfProbability <= 18);

      const knownWolfTargets = new Set<number>();
      for (const [voterStr, target] of Object.entries(round.votes)) {
        const voter = Number(voterStr);
        if (
          target !== null &&
          (state.confirmedWolfSeats.has(voter) ||
            memory.getHypothesis(voter).wolfProbability >= 82)
        ) {
          knownWolfTargets.add(target);
        }
      }

      for (const [voterStr, target] of Object.entries(round.votes)) {
        const voter = Number(voterStr);
        if (voter === playerPrivate.mySeat || state.wolfTeammates.has(voter)) continue;

        if (target === null) {
          if (exiledIsWolf) {
            this.shiftSeatProbability(
              memory,
              state,
              voter,
              +8,
              round.day,
              round.phase,
              `第 ${round.day} 天出狼局選擇棄票`,
              10
            );
          }
          continue;
        }

        if (
          state.confirmedWolfSeats.has(target) ||
          memory.getHypothesis(target).wolfProbability >= 80
        ) {
          const targetLabel = state.confirmedWolfSeats.has(target)
            ? `已確認狼人 ${target}號`
            : `高疑狼人 ${target}號`;
          this.shiftSeatProbability(
            memory,
            state,
            voter,
            -18,
            round.day,
            round.phase,
            `第 ${round.day} 天投票放逐${targetLabel}，立場與狼隊切割`,
            10
          );
          keyEvidence.push(`${voter}號在第${round.day}天投給 ${target}號`);
        } else if (
          state.confirmedGoodSeats.has(target) ||
          (exiledIsGood && target === exiledSeat)
        ) {
          this.shiftSeatProbability(
            memory,
            state,
            voter,
            +16,
            round.day,
            round.phase,
            `第 ${round.day} 天投票推動可信好人 ${target}號出局`,
            10
          );
          keyEvidence.push(`${voter}號在第${round.day}天帶頭推好人 ${target}號`);
        } else if (knownWolfTargets.has(target) && !state.confirmedWolfSeats.has(voter)) {
          this.shiftSeatProbability(
            memory,
            state,
            voter,
            +10,
            round.day,
            round.phase,
            `第 ${round.day} 天票型與狼隊高度同步投給 ${target}號`,
            10
          );
        }
      }
    } else if (round.phase === 'SHERIFF_VOTE' || round.phase === 'SHERIFF_PK_VOTE') {
      for (const [voterStr, target] of Object.entries(round.votes)) {
        const voter = Number(voterStr);
        if (voter === playerPrivate.mySeat || state.wolfTeammates.has(voter) || target === null) {
          continue;
        }
        if (state.confirmedWolfSeats.has(target)) {
          this.shiftSeatProbability(
            memory,
            state,
            voter,
            +14,
            round.day,
            round.phase,
            `警長選舉曾將警徽票投給已確認狼人 ${target}號`,
            10
          );
        } else if (state.confirmedGoodSeats.has(target)) {
          this.shiftSeatProbability(
            memory,
            state,
            voter,
            -9,
            round.day,
            round.phase,
            `警長選舉支持已確認好人 ${target}號`,
            12
          );
        }
      }
    }
  }

  private step5AnalyzeDeathsAndEvents(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    keyEvidence: string[]
  ): void {
    const { publicState, playerPrivate } = ctx;

    // Public events deduction (e.g., Knight duel fail confirms target is good!)
    for (const ev of publicState.events) {
      if (!ev.isPublic && publicState.phase !== 'GAME_OVER') continue;
      if (state.processedEventIds.has(ev.id)) continue;
      state.processedEventIds.add(ev.id);

      this.analyzePublicEvent(ctx, memory, state, ev, keyEvidence);
    }

    while (state.processedDeathCount < publicState.deathHistory.length) {
      const death = publicState.deathHistory[state.processedDeathCount];
      state.processedDeathCount++;

      if (death.cause === 'knight_duel_win' || death.cause === 'white_wolf_destruct') {
        state.confirmedWolfSeats.add(death.seat);
        if (!state.wolfTeammates.has(death.seat)) {
          this.setSeatProbability(
            memory,
            state,
            death.seat,
            100,
            death.day,
            publicState.phase,
            death.cause === 'knight_duel_win'
              ? `遭騎士決鬥斬殺確認為狼人`
              : `白天翻牌白狼王自爆確認為狼人`,
            10,
            death.cause === 'white_wolf_destruct' ? 'white_wolf_king' : undefined,
            100
          );
        }
      }

      // Claimed Seer killed at night by wolves -> boost credibility of their checks unless self-knife suspected
      if (
        death.cause === 'wolf_kill' &&
        state.claimedRoles[death.seat] === 'seer' &&
        !state.boostedDeadSeerCredibility.has(death.seat)
      ) {
        state.boostedDeadSeerCredibility.add(death.seat);
        const selfKnifeSuspected =
          (playerPrivate.myRole === 'seer' && death.seat !== playerPrivate.mySeat) ||
          state.confirmedWolfSeats.has(death.seat);

        if (!selfKnifeSuspected) {
          keyEvidence.push(`起跳預言家的 ${death.seat}號夜裡倒牌，其驗人可信度上升`);
          for (const claim of state.seerClaims) {
            if (claim.seat !== death.seat) continue;
            if (claim.result === 'good') {
              this.shiftSeatProbability(
                memory,
                state,
                claim.checkedSeat,
                -16,
                death.day,
                publicState.phase,
                `倒牌預言家 ${death.seat}號留下的好人認證`,
                10
              );
            } else {
              this.shiftSeatProbability(
                memory,
                state,
                claim.checkedSeat,
                +22,
                death.day,
                publicState.phase,
                `倒牌預言家 ${death.seat}號留下的查驗壞人結果`,
                10
              );
            }
          }
        }
      }

      // Check who aggressively pushed a confirmed good night/day victim
      if (state.confirmedGoodSeats.has(death.seat)) {
        const pushers = state.accusedBy[death.seat];
        if (pushers) {
          for (const pusher of pushers) {
            if (pusher === playerPrivate.mySeat || state.wolfTeammates.has(pusher)) continue;
            this.shiftSeatProbability(
              memory,
              state,
              pusher,
              +9,
              death.day,
              publicState.phase,
              `出局前曾大力攻擊已確認好人 ${death.seat}號`,
              12
            );
          }
        }
      }

      // Retroactively evaluate Sheriff vote if a confirmed wolf died
      if (state.confirmedWolfSeats.has(death.seat)) {
        for (const round of publicState.voteHistory) {
          if (round.phase !== 'SHERIFF_VOTE' && round.phase !== 'SHERIFF_PK_VOTE') continue;
          for (const [voterStr, target] of Object.entries(round.votes)) {
            const voter = Number(voterStr);
            if (
              target === death.seat &&
              voter !== playerPrivate.mySeat &&
              !state.wolfTeammates.has(voter)
            ) {
              const reason = `警長票曾支持已確認狼人 ${death.seat}號`;
              if (!memory.getHypothesis(voter).reasons.includes(reason)) {
                this.shiftSeatProbability(
                  memory,
                  state,
                  voter,
                  +11,
                  death.day,
                  publicState.phase,
                  reason,
                  10
                );
              }
            }
          }
        }
      }
    }
  }

  private analyzePublicEvent(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    ev: GameEvent,
    keyEvidence: string[]
  ): void {
    if (
      ev.type === 'skill' &&
      ev.involvedSeats &&
      ev.involvedSeats.length >= 2 &&
      ev.text.includes('決鬥失敗')
    ) {
      const [knightSeat, survivedTarget] = ev.involvedSeats;
      state.confirmedGoodSeats.add(knightSeat);
      state.confirmedGoodSeats.add(survivedTarget);
      this.setSeatProbability(
        memory,
        state,
        survivedTarget,
        0,
        ev.day,
        ev.phase,
        `承受騎士（${knightSeat}號）決鬥未倒牌，場上鐵好人`,
        8,
        undefined,
        100
      );
      keyEvidence.push(`${survivedTarget}號經騎士決鬥驗明為鐵好人`);
    }

    // Peaceful night reminder
    if (ev.type === 'peaceful_night' && ev.day === ctx.publicState.day) {
      keyEvidence.push(`第${ev.day}夜開出平安夜`);
    }
  }

  private step6EvaluateWorldLines(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    keyEvidence: string[]
  ): WorldLineEvaluation[] {
    const seerSeats = this.getContestedSeerSeats(state);
    if (seerSeats.length === 0) return [];

    const evaluations: WorldLineEvaluation[] = seerSeats.map((seerSeat) => {
      let score = 50;
      const contradictions: string[] = [];
      const supports: string[] = [];

      const seerPlayer = ctx.publicState.players.find((p) => p.seat === seerSeat);
      if (ctx.playerPrivate.myRole === 'seer') {
        if (seerSeat === ctx.playerPrivate.mySeat) {
          score = 100;
          supports.push('己方真預言家底牌');
        } else {
          score = 0;
          contradictions.push('與己方預言家身分衝突');
        }
      } else {
        if (state.confirmedWolfSeats.has(seerSeat)) {
          score -= 60;
          contradictions.push('已有硬邏輯破綻或確認狼面');
        }
        if (seerPlayer?.isSheriff) {
          score += 8;
          supports.push('持有警徽掌握集中票數主動權');
        }
        if (seerPlayer && !seerPlayer.isAlive && seerPlayer.deathCause === 'wolf_kill') {
          score += 18;
          supports.push('夜裡吃刀倒牌');
        }

        const checks = state.seerClaims.filter((c) => c.seat === seerSeat);
        for (const c of checks) {
          if (c.checkedSeat === ctx.playerPrivate.mySeat) {
            if (c.result === 'good') {
              score += 25;
              supports.push('發出好人認證給己方');
            } else {
              score -= 70;
              contradictions.push('錯查己方好人為壞人');
            }
          } else if (state.confirmedGoodSeats.has(c.checkedSeat) && c.result === 'wolf') {
            score -= 55;
            contradictions.push(`錯把確認的好人 ${c.checkedSeat}號打成壞人`);
          } else if (state.confirmedWolfSeats.has(c.checkedSeat) && c.result === 'good') {
            score -= 55;
            contradictions.push(`替確認狼人 ${c.checkedSeat}號發出好人認證`);
          } else if (state.confirmedWolfSeats.has(c.checkedSeat) && c.result === 'wolf') {
            score += 24;
            supports.push(`精準查獲確認狼人 ${c.checkedSeat}號`);
          }
        }

        // Vote alignment of supporters
        const hyp = memory.getHypothesis(seerSeat);
        score += (50 - hyp.wolfProbability) * 0.4;
      }

      return { seerSeat, score: Math.round(score), contradictions, supports };
    });

    evaluations.sort((a, b) => b.score - a.score || a.seerSeat - b.seerSeat);
    if (evaluations.length >= 2 && keyEvidence.length < 5) {
      const top = evaluations[0];
      const runnerUp = evaluations[1];
      keyEvidence.push(
        `對跳對比：${top.seerSeat}號邏輯面優於 ${runnerUp.seerSeat}號`
      );
    }

    return evaluations;
  }

  private step7CalibrateHypotheses(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    worldLines: WorldLineEvaluation[]
  ): void {
    const { publicState, playerPrivate } = ctx;

    // Gentle calibration from contested Seer world lines
    if (playerPrivate.myCamp === 'good' && worldLines.length >= 2 && playerPrivate.myRole !== 'seer') {
      const best = worldLines[0];
      const worst = worldLines[worldLines.length - 1];
      if (best.score - worst.score >= 25 && !state.confirmedWolfSeats.has(worst.seerSeat)) {
        const hypWorst = memory.getHypothesis(worst.seerSeat);
        if (hypWorst.wolfProbability < 72) {
          this.shiftSeatProbability(
            memory,
            state,
            worst.seerSeat,
            +10,
            publicState.day,
            publicState.phase,
            `雙預對跳盤面較弱（${worst.contradictions[0] ?? '邏輯支撐不足'}）`,
            14
          );
        }
      }
    }

    // Reassert hard invariants directly on memory (without falsifying beliefShifts)
    memory.ownHypotheses[playerPrivate.mySeat] = {
      wolfProbability: playerPrivate.myCamp === 'wolf' ? 100 : 0,
      suspectedRole: playerPrivate.myRole,
      confidence: 100,
      reasons: [`己方底牌【${getRoleDef(playerPrivate.myRole).name}】`],
    };

    for (const goodSeat of state.confirmedGoodSeats) {
      if (goodSeat === playerPrivate.mySeat) continue;
      const prev = memory.getHypothesis(goodSeat);
      if (prev.wolfProbability !== 0) {
        memory.ownHypotheses[goodSeat] = {
          ...prev,
          wolfProbability: 0,
          confidence: 100,
        };
      }
    }

    for (const wolfSeat of state.confirmedWolfSeats) {
      if (state.wolfTeammates.has(wolfSeat)) continue;
      const prev = memory.getHypothesis(wolfSeat);
      if (prev.wolfProbability < 94) {
        memory.ownHypotheses[wolfSeat] = {
          ...prev,
          wolfProbability: 100,
          confidence: 100,
        };
      }
    }

    for (const tm of state.wolfTeammates) {
      const prev = memory.getHypothesis(tm);
      memory.ownHypotheses[tm] = {
        ...prev,
        wolfProbability: 100,
        confidence: 100,
      };
    }
  }

  private step8AssessPressureAndInfo(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    beliefShiftsThisTurn: BeliefShiftRecord[]
  ): { underPressure: boolean; accusedBySeats: number[]; infoRichness: InfoRichness } {
    const { publicState, playerPrivate } = ctx;
    const accusedBySeats = Array.from(state.accusedBy[playerPrivate.mySeat] ?? []).filter(
      (s) => s !== playerPrivate.mySeat
    );

    const inPK = publicState.pkCandidates.includes(playerPrivate.mySeat);
    const checkedAsWolf = state.checkedMeWolfBy.size > 0;
    const underPressure = inPK || checkedAsWolf || accusedBySeats.length >= 2;

    const speechCount = publicState.speeches.filter((s) => !s.isWolfChat).length;
    const voteRounds = publicState.voteHistory.filter(
      (v) => v.phase === 'DAY_VOTE' || v.phase === 'DAY_PK_VOTE'
    ).length;
    const contestedCount = this.getContestedSeerSeats(state).length;

    let infoRichness: InfoRichness = 'moderate';
    if (
      publicState.day === 1 &&
      speechCount <= 3 &&
      voteRounds === 0 &&
      contestedCount === 0 &&
      !underPressure &&
      beliefShiftsThisTurn.length === 0
    ) {
      infoRichness = 'scarce';
    } else if (
      publicState.day >= 2 ||
      voteRounds >= 1 ||
      contestedCount >= 2 ||
      beliefShiftsThisTurn.length > 0 ||
      speechCount >= 7 ||
      memory.myPastSpeeches.length >= 1
    ) {
      infoRichness = 'rich';
    }

    return { underPressure, accusedBySeats, infoRichness };
  }

  private decideSituationalWolfBluff(
    ctx: AIReasoningContext,
    state: ReasonerIncrementalState
  ): boolean {
    const { publicState, playerPrivate } = ctx;
    if (playerPrivate.myCamp !== 'wolf') return false;

    // Keep maintaining bluff if already claimed Seer
    if (state.claimedRoles[playerPrivate.mySeat] === 'seer') return true;

    // Never double-jump if a wolf teammate already claimed Seer
    const teammateJumped = Array.from(state.wolfTeammates).some(
      (s) => s !== playerPrivate.mySeat && state.claimedRoles[s] === 'seer'
    );
    if (teammateJumped) return false;

    // Situational jump: on Sheriff speech if no wolf jumped yet, or early Day 1 when Sheriff is off
    if (
      publicState.phase === 'SHERIFF_SPEECH' ||
      publicState.phase === 'SHERIFF_PK_SPEECH'
    ) {
      const aliveTeammates = publicState.players
        .filter((p) => p.isAlive && state.wolfTeammates.has(p.seat))
        .map((p) => p.seat)
        .sort((a, b) => a - b);

      // Prefer regular werewolf over special wolf kings to jump Seer, or first eligible wolf on stage
      const regularWolfOnStage = aliveTeammates.find(
        (s) =>
          publicState.sheriffCandidates.includes(s) &&
          !publicState.sheriffWithdrawn.includes(s)
      );
      if (regularWolfOnStage === playerPrivate.mySeat) {
        return playerPrivate.myRole !== 'white_wolf_king' || aliveTeammates.length <= 1;
      }
      return publicState.sheriffCandidates.includes(playerPrivate.mySeat) && Math.random() < 0.55;
    }

    if (
      publicState.day === 1 &&
      !publicState.rules.hasSheriff &&
      publicState.speeches.filter((s) => !s.isWolfChat).length < 4
    ) {
      const seerCount = this.getContestedSeerSeats(state).length;
      if (seerCount <= 1 && playerPrivate.myRole === 'werewolf') {
        return Math.random() < 0.38;
      }
    }

    return false;
  }

  private step9SelectSpeechModeAndLength(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    beliefShiftsThisTurn: BeliefShiftRecord[],
    underPressure: boolean,
    infoRichness: InfoRichness,
    shouldBluffSeer: boolean
  ): { speechMode: SpeechMode; targetLength: TargetSpeechLength } {
    const { publicState, playerPrivate } = ctx;
    const phase = publicState.phase;
    const contestedSeers = this.getContestedSeerSeats(state);

    if (phase === 'LAST_WORDS') {
      return {
        speechMode: playerPrivate.myRole === 'seer' ? 'role_report' : 'recap_analysis',
        targetLength: 'detailed',
      };
    }

    if (playerPrivate.myRole === 'seer' || shouldBluffSeer) {
      const alreadyReportedToday = state.seerClaims.some(
        (c) => c.seat === playerPrivate.mySeat && c.day === publicState.day
      );
      if (alreadyReportedToday && beliefShiftsThisTurn.length > 0) {
        return { speechMode: 'revision', targetLength: 'detailed' };
      }
      return {
        speechMode: 'role_report',
        targetLength: contestedSeers.length >= 2 || publicState.day >= 2 ? 'detailed' : 'medium',
      };
    }

    const meaningfulRevisions = beliefShiftsThisTurn.filter(
      (s) =>
        s.fromProb >= 60 ||
        s.fromProb <= 34 ||
        Math.abs(s.toProb - s.fromProb) >= 22 ||
        (publicState.day >= 2 && Math.abs(s.toProb - s.fromProb) >= 14)
    );

    if (meaningfulRevisions.length > 0) {
      return { speechMode: 'revision', targetLength: 'detailed' };
    }

    if (underPressure) {
      return {
        speechMode: state.checkedMeWolfBy.size > 0 ? 'rebuttal' : 'self_defense',
        targetLength: 'detailed',
      };
    }

    if (contestedSeers.length >= 2) {
      return { speechMode: 'hypothesis_compare', targetLength: 'detailed' };
    }

    const todaySpeeches = publicState.speeches.filter(
      (s) => !s.isWolfChat && s.day === publicState.day
    );
    const spokenTodayCount = todaySpeeches.length;

    if (infoRichness === 'scarce') {
      return {
        speechMode: spokenTodayCount === 0 ? 'question_first' : 'cautious_hold',
        targetLength: 'short',
      };
    }

    // Compute situational signals from today's speeches, suspicion spread, and votes
    const aliveNonSelf = publicState.players.filter(
      (p) => p.isAlive && p.seat !== playerPrivate.mySeat
    );
    const sortedSuspects = [...aliveNonSelf].sort(
      (a, b) =>
        memory.getHypothesis(b.seat).wolfProbability -
        memory.getHypothesis(a.seat).wolfProbability
    );
    const topSuspect = sortedSuspects[0]?.seat;
    const topSuspProb =
      topSuspect !== undefined ? memory.getHypothesis(topSuspect).wolfProbability : 50;
    const secondSuspProb =
      sortedSuspects[1] !== undefined
        ? memory.getHypothesis(sortedSuspects[1].seat).wolfProbability
        : 50;
    const suspicionGap = topSuspProb - secondSuspProb;
    const topSuspectAccusers =
      topSuspect !== undefined ? state.accusedBy[topSuspect]?.size ?? 0 : 0;

    // Detect if a recent speaker defended our top suspect or attacked a trusted player
    const hasRecentDisagreement = todaySpeeches.some((sp) => {
      if (sp.seat === playerPrivate.mySeat) return false;
      const defendedSuspect =
        topSuspect !== undefined && sp.claim?.defendedSeats?.includes(topSuspect);
      const attackedTrusted = sp.claim?.accusedSeats?.some(
        (a) =>
          state.confirmedGoodSeats.has(a) ||
          memory.getHypothesis(a).wolfProbability <= 28
      );
      return Boolean(defendedSuspect || attackedTrusted);
    });

    const dayVoteRounds = publicState.voteHistory.filter(
      (v) => v.phase === 'DAY_VOTE' || v.phase === 'DAY_PK_VOTE'
    );

    if (dayVoteRounds.length > 0 && publicState.day >= 2) {
      const votePool: SpeechMode[] = hasRecentDisagreement
        ? ['rebuttal', 'vote_explanation', 'recap_analysis']
        : ['vote_explanation', 'recap_analysis', 'open_conclusion', 'question_first'];
      const picked = votePool[(spokenTodayCount + playerPrivate.mySeat + publicState.day) % votePool.length];
      return {
        speechMode: picked,
        targetLength: picked === 'recap_analysis' ? 'detailed' : 'medium',
      };
    }

    // Differentiate naturally even when contestedSeers.length === 1 (or 0)
    if (spokenTodayCount <= 2 && topSuspProb < 64 && topSuspectAccusers === 0) {
      const earlyPool: SpeechMode[] = ['cautious_hold', 'question_first', 'open_conclusion'];
      const picked = earlyPool[(spokenTodayCount + playerPrivate.mySeat) % earlyPool.length];
      return {
        speechMode: picked,
        targetLength: picked === 'cautious_hold' ? 'short' : 'medium',
      };
    }

    if (hasRecentDisagreement && (spokenTodayCount + playerPrivate.mySeat) % 2 === 0) {
      return {
        speechMode: 'rebuttal',
        targetLength: spokenTodayCount >= 4 ? 'detailed' : 'medium',
      };
    }

    if (spokenTodayCount >= 4) {
      const midLatePool: SpeechMode[] =
        suspicionGap >= 14
          ? ['open_conclusion', 'recap_analysis', 'rebuttal', 'question_first']
          : ['recap_analysis', 'question_first', 'cautious_hold', 'open_conclusion'];
      const picked =
        midLatePool[(spokenTodayCount + playerPrivate.mySeat) % midLatePool.length];
      const targetLength: TargetSpeechLength =
        picked === 'recap_analysis'
          ? 'detailed'
          : picked === 'cautious_hold'
          ? 'short'
          : 'medium';
      return { speechMode: picked, targetLength };
    }

    if (contestedSeers.length === 1) {
      const singleSeerPool: SpeechMode[] = [
        'open_conclusion',
        'question_first',
        'recap_analysis',
        'cautious_hold',
      ];
      const picked =
        singleSeerPool[(spokenTodayCount + playerPrivate.mySeat) % singleSeerPool.length];
      return {
        speechMode: picked,
        targetLength:
          picked === 'cautious_hold'
            ? 'short'
            : picked === 'recap_analysis'
            ? 'detailed'
            : 'medium',
      };
    }

    return {
      speechMode: spokenTodayCount >= 3 ? 'recap_analysis' : 'question_first',
      targetLength: spokenTodayCount >= 5 ? 'medium' : 'short',
    };
  }

  private step10SynthesizePlan(
    ctx: AIReasoningContext,
    memory: AIMemory,
    state: ReasonerIncrementalState,
    baseline: { aliveWolfEstimate: number; aliveGodEstimate: number },
    worldLines: WorldLineEvaluation[],
    beliefShiftsThisTurn: BeliefShiftRecord[],
    underPressure: boolean,
    accusedBySeats: number[],
    infoRichness: InfoRichness,
    speechMode: SpeechMode,
    targetLength: TargetSpeechLength,
    keyEvidence: string[],
    shouldBluffSeer: boolean
  ): AutonomousDecisionPlan {
    const { publicState, playerPrivate } = ctx;
    const aliveOthers = publicState.players.filter(
      (p) => p.isAlive && p.seat !== playerPrivate.mySeat
    );

    const primarySuspects = aliveOthers
      .filter((p) => {
        if (playerPrivate.myCamp === 'wolf' && state.wolfTeammates.has(p.seat)) {
          return false;
        }
        return !state.confirmedGoodSeats.has(p.seat);
      })
      .sort((a, b) => {
        const diff =
          memory.getHypothesis(b.seat).wolfProbability -
          memory.getHypothesis(a.seat).wolfProbability;
        if (diff !== 0) return diff;
        return (state.accusedBy[b.seat]?.size ?? 0) - (state.accusedBy[a.seat]?.size ?? 0);
      })
      .map((p) => p.seat);

    const trustedSeats = aliveOthers
      .filter((p) => !state.confirmedWolfSeats.has(p.seat))
      .sort((a, b) => {
        const diff =
          memory.getHypothesis(a.seat).wolfProbability -
          memory.getHypothesis(b.seat).wolfProbability;
        if (diff !== 0) return diff;
        return a.seat - b.seat;
      })
      .map((p) => p.seat);

    const preferredVoteTarget =
      primarySuspects.find((seat) => {
        const p = publicState.players.find((pl) => pl.seat === seat);
        return p?.revealedRole !== 'idiot';
      }) ??
      primarySuspects[0] ??
      null;

    return {
      primarySuspects,
      trustedSeats,
      contestedSeers: this.getContestedSeerSeats(state),
      preferredVoteTarget,
      beliefShiftsThisTurn,
      underPressure,
      accusedBySeats,
      infoRichness,
      speechMode,
      targetLength,
      keyEvidence: Array.from(new Set(keyEvidence)).slice(0, 6),
      claimedRoles: { ...state.claimedRoles },
      seerClaims: state.seerClaims.map((c) => ({ ...c })),
      worldLines,
      confirmedGoodSeats: new Set(state.confirmedGoodSeats),
      confirmedWolfSeats: new Set(state.confirmedWolfSeats),
      silverWaterSeats: new Set(state.silverWaterSeats),
      wolfTeammates: new Set(state.wolfTeammates),
      accusedBy: Object.fromEntries(
        Object.entries(state.accusedBy).map(([s, set]) => [Number(s), new Set(set)])
      ),
      defendedBy: Object.fromEntries(
        Object.entries(state.defendedBy).map(([s, set]) => [Number(s), new Set(set)])
      ),
      shouldBluffSeer,
      aliveWolfEstimate: baseline.aliveWolfEstimate,
      aliveGodEstimate: baseline.aliveGodEstimate,
      updatedMemory: memory.getSnapshot(),
    };
  }

  private getContestedSeerSeats(state: ReasonerIncrementalState): number[] {
    const set = new Set<number>();
    for (const c of state.seerClaims) set.add(c.seat);
    for (const [seatStr, role] of Object.entries(state.claimedRoles)) {
      if (role === 'seer') set.add(Number(seatStr));
    }
    return Array.from(set);
  }

  private shiftSeatProbability(
    memory: AIMemory,
    state: ReasonerIncrementalState,
    seat: number,
    delta: number,
    day: number,
    phase: GamePhase,
    reason: string,
    shiftThreshold = 12,
    suspectedRole?: RoleId
  ): void {
    if (seat === memory.mySeat) return;
    if (state.confirmedGoodSeats.has(seat)) return;
    if (state.wolfTeammates.has(seat)) return;
    if (state.confirmedWolfSeats.has(seat) && delta < 0) return;

    const current = memory.getHypothesis(seat);
    const nextProb = clampProb(current.wolfProbability + delta);
    const nextConf = Math.min(95, Math.max(current.confidence, 25 + Math.abs(nextProb - 50) * 0.8));

    memory.updateHypothesis(seat, nextProb, {
      day,
      phase,
      suspectedRole,
      confidence: nextConf,
      reason,
      shiftThreshold,
    });
  }

  private setSeatProbability(
    memory: AIMemory,
    state: ReasonerIncrementalState,
    seat: number,
    nextProb: number,
    day: number,
    phase: GamePhase,
    reason: string,
    shiftThreshold = 10,
    suspectedRole?: RoleId,
    confidence = 95
  ): void {
    if (seat === memory.mySeat) return;
    if (state.wolfTeammates.has(seat)) return;
    memory.updateHypothesis(seat, clampProb(nextProb), {
      day,
      phase,
      suspectedRole,
      confidence,
      reason,
      shiftThreshold,
    });
  }
}
