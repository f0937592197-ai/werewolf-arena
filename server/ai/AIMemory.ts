import { getRoleDef } from '../../shared/roles';
import type {
  AIView,
  Camp,
  GameEvent,
  GamePhase,
  RoleId,
  SpeechClaim,
  SpeechMessage,
  StructuredGameHistory,
  VoteRoundRecord,
} from '../../shared/types';
import { isWolfRole } from '../engine/RoleEngine';

export interface SeatHypothesis {
  wolfProbability: number;
  suspectedRole?: RoleId;
  confidence: number;
  reasons: string[];
}

export interface BeliefShiftRecord {
  day: number;
  phase: GamePhase;
  seat: number;
  fromProb: number;
  toProb: number;
  reason: string;
}

export interface PastSpeechRecord {
  day: number;
  phase: GamePhase;
  content: string;
  stanceSummary: string;
}

export interface PastVoteRecord {
  day: number;
  phase: GamePhase;
  targetSeat: number | null;
  reason: string;
}

export interface PrivateFactsMemory {
  checkedResults: Record<number, Camp>;
  silverWaters: Set<number>;
  wolfTeammates: Set<number>;
  charmedSeats: Set<number>;
}

export interface PlayerClaimRecord {
  day: number;
  phase: GamePhase;
  claim: SpeechClaim;
}

export interface AIMemorySnapshot {
  gameId: string;
  mySeat: number;
  myRole: RoleId;
  myCamp: Camp;
  ownHypotheses: Record<number, SeatHypothesis>;
  beliefShifts: BeliefShiftRecord[];
  myPastSpeeches: PastSpeechRecord[];
  myPastVotes: PastVoteRecord[];
  previouslySuspected: Set<number>;
  previouslyTrusted: Set<number>;
  observedSpeeches: Record<number, SpeechMessage[]>;
  observedVotes: VoteRoundRecord[];
  observedEvents: GameEvent[];
  privateFacts: PrivateFactsMemory;
  usedOpenings: string[];
  history?: StructuredGameHistory;
  playerClaims: Record<number, PlayerClaimRecord[]>;
}

export interface UpdateHypothesisOptions {
  day: number;
  phase: GamePhase;
  suspectedRole?: RoleId;
  confidence?: number;
  reason?: string;
  shiftThreshold?: number;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function extractOpeningPhrase(content: string): string {
  const trimmed = content.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^[^，。！？、；：\n]{2,18}/);
  return (match ? match[0] : trimmed.slice(0, 14)).trim();
}

/**
 * Per-AI persistent game memory derived strictly from public state and legal private facts.
 * Four clearly separated layers:
 * 1. Verified Public History (history)
 * 2. Player Claims & Assertions (playerClaims)
 * 3. Legal Private Facts (privateFacts / teamPrivate)
 * 4. Dynamic Hypotheses & Belief Shifts (ownHypotheses, beliefShifts)
 */
export class AIMemory {
  public readonly gameId: string;
  public readonly mySeat: number;
  public myRole: RoleId;
  public myCamp: Camp;

  public ownHypotheses: Record<number, SeatHypothesis> = {};
  public beliefShifts: BeliefShiftRecord[] = [];
  public myPastSpeeches: PastSpeechRecord[] = [];
  public myPastVotes: PastVoteRecord[] = [];
  public previouslySuspected: Set<number> = new Set();
  public previouslyTrusted: Set<number> = new Set();
  public observedSpeeches: Record<number, SpeechMessage[]> = {};
  public observedVotes: VoteRoundRecord[] = [];
  public observedEvents: GameEvent[] = [];
  public privateFacts: PrivateFactsMemory = {
    checkedResults: {},
    silverWaters: new Set(),
    wolfTeammates: new Set(),
    charmedSeats: new Set(),
  };
  public usedOpenings: string[] = [];
  public history?: StructuredGameHistory;
  public playerClaims: Record<number, PlayerClaimRecord[]> = {};

  private readonly seenSpeechIds = new Set<string>();
  private readonly seenEventIds = new Set<string>();
  private seenVoteCount = 0;

  constructor(gameId: string, mySeat: number, myRole: RoleId, myCamp: Camp) {
    this.gameId = gameId;
    this.mySeat = mySeat;
    this.myRole = myRole;
    this.myCamp = myCamp;

    for (let seat = 1; seat <= 10; seat++) {
      this.ownHypotheses[seat] = {
        wolfProbability: seat === mySeat ? (myCamp === 'wolf' ? 100 : 0) : 50,
        suspectedRole: seat === mySeat ? myRole : undefined,
        confidence: seat === mySeat ? 100 : 10,
        reasons: seat === mySeat ? ['己方底牌已確認'] : [],
      };
      this.observedSpeeches[seat] = [];
      this.playerClaims[seat] = [];
    }

    if (myCamp === 'wolf') {
      this.privateFacts.wolfTeammates.add(mySeat);
    } else {
      this.previouslyTrusted.add(mySeat);
    }
  }

  /**
   * Synchronizes legal observations from an isolated 4-layer AIView.
   */
  public syncFromView(view: AIView): void {
    const { publicState, playerPrivate, teamPrivate } = view;
    this.myRole = playerPrivate.myRole;
    this.myCamp = playerPrivate.myCamp;

    if (!isWolfRole(playerPrivate.myRole) && teamPrivate !== null) {
      throw new Error(
        `資訊隔離違規：非狼人角色（${playerPrivate.myRole}）不可接收 teamPrivate`
      );
    }

    // Layer 1: Structured Game History & Claims
    if (view.history || publicState.history) {
      const hist = view.history ?? publicState.history;
      this.history = hist;
      for (let seat = 1; seat <= 10; seat++) {
        if (hist.claimsBySeat && hist.claimsBySeat[seat]) {
          this.playerClaims[seat] = hist.claimsBySeat[seat].map((c) => ({
            day: c.day,
            phase: c.phase,
            claim: { ...c.claim },
          }));
        }
      }
    }

    // Ensure every seat in publicState is initialized
    for (const player of publicState.players) {
      if (!this.ownHypotheses[player.seat]) {
        this.ownHypotheses[player.seat] = {
          wolfProbability: 50,
          confidence: 10,
          reasons: [],
        };
      }
      if (!this.observedSpeeches[player.seat]) {
        this.observedSpeeches[player.seat] = [];
      }
      if (!this.playerClaims[player.seat]) {
        this.playerClaims[player.seat] = [];
      }
    }

    // Self fact
    this.ownHypotheses[playerPrivate.mySeat] = {
      wolfProbability: playerPrivate.myCamp === 'wolf' ? 100 : 0,
      suspectedRole: playerPrivate.myRole,
      confidence: 100,
      reasons: [`己方身分為【${getRoleDef(playerPrivate.myRole).name}】`],
    };

    // Layer 3: Player private facts
    if (playerPrivate.seerChecks) {
      for (const check of playerPrivate.seerChecks) {
        const hadResult = this.privateFacts.checkedResults[check.targetSeat];
        this.privateFacts.checkedResults[check.targetSeat] = check.camp;
        if (hadResult === undefined) {
          const targetProb = check.camp === 'wolf' ? 100 : 0;
          const reason =
            check.camp === 'wolf'
              ? `第 ${check.day} 夜查驗為狼人陣營（查驗出狼）`
              : `第 ${check.day} 夜查驗為好人陣營（好人認證）`;
          this.updateHypothesis(check.targetSeat, targetProb, {
            day: check.day,
            phase: publicState.phase,
            confidence: 100,
            reason,
            shiftThreshold: 1,
          });
        }
      }
    }

    const victimSeat = playerPrivate.witchState?.tonightVictimSeat;
    if (victimSeat !== null && victimSeat !== undefined) {
      if (!this.privateFacts.silverWaters.has(victimSeat)) {
        this.privateFacts.silverWaters.add(victimSeat);
        const current = this.getHypothesis(victimSeat);
        if (current.confidence < 100) {
          this.updateHypothesis(victimSeat, Math.min(current.wolfProbability, 28), {
            day: publicState.day,
            phase: publicState.phase,
            confidence: Math.max(current.confidence, 60),
            reason: `第 ${publicState.day} 夜夜裡受救成為被救者（仍需提防狼人自殘）`,
            shiftThreshold: 12,
          });
        }
      }
    }

    const charmedSeat = playerPrivate.wolfBeautyState?.lastCharmedSeat;
    if (charmedSeat !== null && charmedSeat !== undefined) {
      this.privateFacts.charmedSeats.add(charmedSeat);
    }

    // Layer 3: Team private facts (wolves only)
    if (teamPrivate && isWolfRole(playerPrivate.myRole)) {
      this.privateFacts.wolfTeammates.add(playerPrivate.mySeat);
      for (const tm of teamPrivate.wolfTeammates) {
        this.privateFacts.wolfTeammates.add(tm.seat);
        this.ownHypotheses[tm.seat] = {
          wolfProbability: 100,
          suspectedRole: tm.role,
          confidence: 100,
          reasons: [`狼隊同伴（${getRoleDef(tm.role).name}）`],
        };
      }
    }

    // Layer 1: Public revealed roles (Idiot flip, Knight duel, WWK, Hunter/BWK, or GAME_OVER)
    for (const player of publicState.players) {
      if (!player.revealedRole) continue;
      const camp = player.revealedCamp ?? getRoleDef(player.revealedRole).camp;
      const targetProb = camp === 'wolf' ? 100 : 0;
      const existing = this.getHypothesis(player.seat);
      if (existing.suspectedRole !== player.revealedRole || existing.confidence < 100) {
        this.updateHypothesis(player.seat, targetProb, {
          day: publicState.day,
          phase: publicState.phase,
          suspectedRole: player.revealedRole,
          confidence: 100,
          reason: `場上公開翻牌確認為【${getRoleDef(player.revealedRole).name}】`,
          shiftThreshold: 10,
        });
      }
    }

    // Layer 1: Public speeches & Claims
    for (const speech of publicState.speeches) {
      if (this.seenSpeechIds.has(speech.id)) continue;
      this.seenSpeechIds.add(speech.id);
      if (!this.observedSpeeches[speech.seat]) {
        this.observedSpeeches[speech.seat] = [];
      }
      this.observedSpeeches[speech.seat].push({ ...speech });

      if (speech.claim) {
        if (!this.playerClaims[speech.seat]) {
          this.playerClaims[speech.seat] = [];
        }
        this.playerClaims[speech.seat].push({
          day: speech.day,
          phase: speech.phase,
          claim: { ...speech.claim },
        });
      }
    }

    // Layer 1: Public votes
    if (publicState.voteHistory.length > this.seenVoteCount) {
      const newRounds = publicState.voteHistory.slice(this.seenVoteCount);
      for (const round of newRounds) {
        this.observedVotes.push({
          ...round,
          votes: { ...round.votes },
          tally: { ...round.tally },
          tiedSeats: round.tiedSeats ? [...round.tiedSeats] : undefined,
        });
      }
      this.seenVoteCount = publicState.voteHistory.length;
    }

    // Layer 1: Public events only
    const isGameOver = publicState.phase === 'GAME_OVER';
    for (const event of publicState.events) {
      if (!event.isPublic && !isGameOver) continue;
      if (this.seenEventIds.has(event.id)) continue;
      this.seenEventIds.add(event.id);
      this.observedEvents.push({
        ...event,
        involvedSeats: event.involvedSeats ? [...event.involvedSeats] : undefined,
      });
    }
  }

  public getHypothesis(seat: number): SeatHypothesis {
    return (
      this.ownHypotheses[seat] ?? {
        wolfProbability: 50,
        confidence: 10,
        reasons: [],
      }
    );
  }

  /**
   * Updates a seat's wolf probability hypothesis and records a belief shift when opinion changes significantly.
   */
  public updateHypothesis(
    seat: number,
    nextProb: number,
    options: UpdateHypothesisOptions
  ): BeliefShiftRecord | null {
    const prev = this.getHypothesis(seat);
    const clampedProb = clampPercent(nextProb);
    const clampedConf =
      options.confidence !== undefined ? clampPercent(options.confidence) : prev.confidence;

    const reasons = [...prev.reasons];
    if (options.reason && !reasons.includes(options.reason)) {
      reasons.push(options.reason);
      if (reasons.length > 12) {
        reasons.shift();
      }
    }

    const updated: SeatHypothesis = {
      wolfProbability: clampedProb,
      suspectedRole: options.suspectedRole ?? prev.suspectedRole,
      confidence: clampedConf,
      reasons,
    };
    this.ownHypotheses[seat] = updated;

    if (seat !== this.mySeat) {
      if (clampedProb >= 62) {
        this.previouslySuspected.add(seat);
      } else if (clampedProb <= 32) {
        this.previouslyTrusted.add(seat);
      }
    }

    const threshold = options.shiftThreshold ?? 12;
    const delta = Math.abs(clampedProb - prev.wolfProbability);
    if (seat !== this.mySeat && delta >= threshold && options.reason) {
      const shift: BeliefShiftRecord = {
        day: options.day,
        phase: options.phase,
        seat,
        fromProb: prev.wolfProbability,
        toProb: clampedProb,
        reason: options.reason,
      };
      this.beliefShifts.push(shift);
      return shift;
    }

    return null;
  }

  public recordMySpeech(
    day: number,
    phase: GamePhase,
    content: string,
    stanceSummary: string,
    openingPhrase?: string
  ): void {
    const trimmed = content.trim();
    if (!trimmed) return;
    this.myPastSpeeches.push({
      day,
      phase,
      content: trimmed,
      stanceSummary: stanceSummary.trim(),
    });
    const opening = (openingPhrase ?? extractOpeningPhrase(trimmed)).trim();
    if (opening) {
      this.recordOpening(opening);
    }
  }

  public recordOpening(opening: string): void {
    const clean = opening.trim();
    if (!clean) return;
    if (this.usedOpenings[this.usedOpenings.length - 1] !== clean) {
      this.usedOpenings.push(clean);
      if (this.usedOpenings.length > 24) {
        this.usedOpenings.shift();
      }
    }
  }

  public recordMyVote(
    day: number,
    phase: GamePhase,
    targetSeat: number | null,
    reason: string
  ): void {
    const existingIdx = this.myPastVotes.findIndex(
      (v) => v.day === day && v.phase === phase
    );
    const entry: PastVoteRecord = {
      day,
      phase,
      targetSeat,
      reason: reason.trim(),
    };
    if (existingIdx >= 0) {
      this.myPastVotes[existingIdx] = entry;
    } else {
      this.myPastVotes.push(entry);
    }
  }

  public getSnapshot(): AIMemorySnapshot {
    const ownHypotheses: Record<number, SeatHypothesis> = {};
    for (const [seatStr, hyp] of Object.entries(this.ownHypotheses)) {
      ownHypotheses[Number(seatStr)] = {
        ...hyp,
        reasons: [...hyp.reasons],
      };
    }

    const observedSpeeches: Record<number, SpeechMessage[]> = {};
    for (const [seatStr, speeches] of Object.entries(this.observedSpeeches)) {
      observedSpeeches[Number(seatStr)] = speeches.map((s) => ({ ...s }));
    }

    const playerClaims: Record<number, PlayerClaimRecord[]> = {};
    for (const [seatStr, claims] of Object.entries(this.playerClaims)) {
      playerClaims[Number(seatStr)] = claims.map((c) => ({
        day: c.day,
        phase: c.phase,
        claim: { ...c.claim },
      }));
    }

    return {
      gameId: this.gameId,
      mySeat: this.mySeat,
      myRole: this.myRole,
      myCamp: this.myCamp,
      ownHypotheses,
      beliefShifts: this.beliefShifts.map((b) => ({ ...b })),
      myPastSpeeches: this.myPastSpeeches.map((s) => ({ ...s })),
      myPastVotes: this.myPastVotes.map((v) => ({ ...v })),
      previouslySuspected: new Set(this.previouslySuspected),
      previouslyTrusted: new Set(this.previouslyTrusted),
      observedSpeeches,
      observedVotes: this.observedVotes.map((v) => ({
        ...v,
        votes: { ...v.votes },
        tally: { ...v.tally },
        tiedSeats: v.tiedSeats ? [...v.tiedSeats] : undefined,
      })),
      observedEvents: this.observedEvents.map((e) => ({
        ...e,
        involvedSeats: e.involvedSeats ? [...e.involvedSeats] : undefined,
      })),
      privateFacts: {
        checkedResults: { ...this.privateFacts.checkedResults },
        silverWaters: new Set(this.privateFacts.silverWaters),
        wolfTeammates: new Set(this.privateFacts.wolfTeammates),
        charmedSeats: new Set(this.privateFacts.charmedSeats),
      },
      usedOpenings: [...this.usedOpenings],
      history: this.history,
      playerClaims,
    };
  }
}
