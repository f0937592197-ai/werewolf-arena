import { BOARDS } from '../../shared/boards';
import { getRoleDef } from '../../shared/roles';
import type { RoleId } from '../../shared/types';
import type { AIReasoningContext } from './AIContextBuilder';
import type { AutonomousDecisionPlan } from './AutonomousReasoner';

const ROLE_PICK_PRIORITY: Record<RoleId, number> = {
  seer: 100,
  witch: 95,
  guard: 88,
  knight: 85,
  hunter: 82,
  idiot: 75,
  villager: 50,
  thief: 10,
  white_wolf_king: 40,
  black_wolf_king: 38,
  wolf_beauty: 35,
  werewolf: 30,
};

function boardHasRole(ctx: AIReasoningContext, roleId: RoleId): boolean {
  const board = BOARDS[ctx.publicState.boardId];
  if (!board) return false;
  if (board.roles.some((r) => r.roleId === roleId)) return true;
  if (board.thiefPool?.baseRoles.some((r) => r.roleId === roleId)) return true;
  return false;
}

function getAliveNonWolfSeats(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number[] {
  return ctx.publicState.players
    .filter(
      (p) =>
        p.isAlive &&
        p.seat !== ctx.playerPrivate.mySeat &&
        !plan.wolfTeammates.has(p.seat)
    )
    .map((p) => p.seat);
}

function getSeatSuspicion(ctx: AIReasoningContext, seat: number): number {
  return ctx.memory.ownHypotheses[seat]?.wolfProbability ?? 50;
}

function extractChatSuggestedSeat(ctx: AIReasoningContext): number | null {
  const chat = ctx.teamPrivate?.wolfChat ?? [];
  const recent = chat.filter(
    (m) => m.day === ctx.publicState.day && m.seat !== ctx.playerPrivate.mySeat
  );
  for (let i = recent.length - 1; i >= 0; i--) {
    const match = recent[i].content.match(/(?:刀|殺|砍|打|出)?\s*(10|[1-9])\s*號/);
    if (match) {
      const seat = Number(match[1]);
      if (seat >= 1 && seat <= 10) return seat;
    }
  }
  return null;
}

function pickSituationalTop<T extends { seat: number; score: number }>(
  candidates: T[],
  jitterSpread = 6
): T {
  const sorted = [...candidates].sort((a, b) => b.score - a.score || a.seat - b.seat);
  if (sorted.length <= 1 || jitterSpread <= 0) return sorted[0];

  const top = sorted[0];
  const near = sorted.filter((c) => top.score - c.score <= jitterSpread);
  if (near.length > 1) {
    return near[Math.floor(Math.random() * near.length)];
  }
  return top;
}

/**
 * Thief picks 1 of 2 leftover roles at game start, obeying `thiefMustPickWolf`.
 */
export function chooseThiefRole(ctx: AIReasoningContext): RoleId {
  const options = ctx.playerPrivate.thiefOptions;
  if (!options || options.length < 2) return ctx.playerPrivate.myRole;

  const [roleA, roleB] = options;
  const campA = getRoleDef(roleA).camp;
  const campB = getRoleDef(roleB).camp;

  if (ctx.publicState.rules.thiefMustPickWolf) {
    if (campA === 'wolf' && campB !== 'wolf') return roleA;
    if (campB === 'wolf' && campA !== 'wolf') return roleB;
  }

  return ROLE_PICK_PRIORITY[roleA] >= ROLE_PICK_PRIORITY[roleB] ? roleA : roleB;
}

/**
 * Wolves choose a night kill target (or null for tactical empty kill).
 */
export function chooseWolfTarget(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  const targets = getAliveNonWolfSeats(ctx, plan);
  if (targets.length === 0) return null;

  // Rare tactical empty kill only on Day 1 with full table when creating Witch/Guard mindgames
  if (
    publicState.rules.wolfCanEmptyKill &&
    publicState.day === 1 &&
    targets.length >= 6 &&
    Math.random() < 0.04
  ) {
    return null;
  }

  const chatSuggestion = extractChatSuggestedSeat(ctx);
  const charmedSeat = playerPrivate.wolfBeautyState?.lastCharmedSeat;
  const aliveGodGuess = targets.filter((s) => {
    const r = plan.claimedRoles[s];
    return r && getRoleDef(r).category === 'god';
  }).length;

  const scored = targets.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    const claimed = plan.claimedRoles[seat] ?? player?.revealedRole;
    let score = 40;

    if (claimed === 'seer') {
      score += 48;
      if (publicState.day >= 2 && boardHasRole(ctx, 'guard')) {
        score -= 8;
      }
    } else if (claimed === 'witch') {
      score += 44;
    } else if (claimed === 'guard') {
      score += 38;
    } else if (claimed === 'knight') {
      score += 36;
    } else if (claimed === 'hunter') {
      score += aliveGodGuess <= 2 ? 24 : -14;
    } else if (claimed === 'idiot') {
      score += publicState.rules.winCondition === 'side_kill' && aliveGodGuess <= 2 ? 32 : 8;
    }

    if (player?.isSheriff) score += 22;

    const speechesBySeat = publicState.speeches.filter(
      (s) => s.seat === seat && !s.isWolfChat
    );
    for (const sp of speechesBySeat) {
      if (sp.claim?.accusedSeats?.some((a) => plan.wolfTeammates.has(a))) {
        score += 10;
      }
    }

    if (chatSuggestion === seat) score += 24;
    if (charmedSeat === seat) score -= 28;

    if (publicState.day === 1) {
      if (publicState.sheriffCandidates.includes(seat)) score += 10;
      score += (Math.random() - 0.5) * 10;
    }

    return { seat, score };
  });

  return pickSituationalTop(scored, publicState.day === 1 ? 8 : 4).seat;
}

/**
 * Wolf Beauty charms a living non-wolf player not charmed on the previous night.
 */
export function chooseWolfBeautyCharm(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number {
  const lastCharmed = ctx.playerPrivate.wolfBeautyState?.lastCharmedSeat ?? null;
  const nonWolves = getAliveNonWolfSeats(ctx, plan);
  const eligible = nonWolves.filter((s) => s !== lastCharmed);
  const pool = eligible.length > 0 ? eligible : nonWolves;

  if (pool.length === 0) return ctx.playerPrivate.mySeat;

  const scored = pool.map((seat) => {
    const player = ctx.publicState.players.find((p) => p.seat === seat);
    const claimed = plan.claimedRoles[seat] ?? player?.revealedRole;
    let score = 35;

    if (claimed === 'seer') score += 45;
    else if (claimed === 'witch') score += 40;
    else if (claimed === 'guard') score += 34;
    else if (claimed === 'knight') score += 34;
    else if (claimed === 'hunter') score += 30;
    else if (claimed === 'idiot') score += 24;

    if (player?.isSheriff) score += 22;
    if (ctx.publicState.sheriffCandidates.includes(seat)) score += 8;

    return { seat, score };
  });

  return pickSituationalTop(scored, 5).seat;
}

/**
 * Seer selects an unchecked living player to inspect.
 */
export function chooseSeerTarget(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number {
  const { publicState, playerPrivate } = ctx;
  const checked = new Set(
    (playerPrivate.seerChecks ?? []).map((c) => c.targetSeat)
  );
  const unchecked = publicState.players
    .filter((p) => p.isAlive && p.seat !== playerPrivate.mySeat && !checked.has(p.seat))
    .map((p) => p.seat);

  const fallback = publicState.players
    .filter((p) => p.isAlive && p.seat !== playerPrivate.mySeat)
    .map((p) => p.seat);

  const pool = unchecked.length > 0 ? unchecked : fallback;
  if (pool.length === 0) return playerPrivate.mySeat;

  const scored = pool.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    const susp = getSeatSuspicion(ctx, seat);
    let score = 40;

    if (plan.claimedRoles[seat] === 'seer') score += 38;
    if (player?.isSheriff) score += 26;
    if (publicState.sheriffCandidates.includes(seat)) score += 12;

    // Prioritize high-information focal or suspicious seats
    score += Math.abs(susp - 50) * 0.45 + (susp >= 55 ? 12 : 0);

    const speechCount = publicState.speeches.filter(
      (s) => s.seat === seat && !s.isWolfChat
    ).length;
    score += Math.min(16, speechCount * 5);

    if (publicState.day === 1) {
      score += (Math.random() - 0.5) * 10;
    }

    return { seat, score };
  });

  return pickSituationalTop(scored, publicState.day === 1 ? 8 : 3).seat;
}

/**
 * Witch decides antidote & poison purely from situation, rules, and hypotheses.
 */
export function chooseWitchAction(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): { useAntidote: boolean; poisonTarget: number | null } {
  const { publicState, playerPrivate } = ctx;
  const witchState = playerPrivate.witchState;
  if (!witchState) {
    return { useAntidote: false, poisonTarget: null };
  }

  let useAntidote = false;
  const victim = witchState.tonightVictimSeat;

  if (witchState.hasAntidote && victim !== null && witchState.canSaveTonightVictim) {
    const isSelf = victim === playerPrivate.mySeat;
    const selfSaveAllowed =
      !isSelf ||
      publicState.rules.witchCanSelfSave === 'always' ||
      (publicState.rules.witchCanSelfSave === 'first_night_only' && publicState.day === 1);

    if (selfSaveAllowed) {
      if (isSelf) {
        useAntidote = true;
      } else if (publicState.day === 1) {
        useAntidote = true;
      } else {
        const victimSusp = getSeatSuspicion(ctx, victim);
        const claimed = plan.claimedRoles[victim];
        const isValuable =
          claimed === 'seer' ||
          claimed === 'guard' ||
          claimed === 'knight' ||
          victimSusp <= 46;

        const guardOverlapRisk =
          publicState.rules.sameGuardSameSaveDies &&
          boardHasRole(ctx, 'guard') &&
          claimed === 'seer' &&
          publicState.day >= 3;

        if (isValuable && victimSusp < 70) {
          useAntidote = guardOverlapRisk ? Math.random() < 0.45 : true;
        }
      }
    }
  }

  let poisonTarget: number | null = null;
  const canPoisonTonight =
    witchState.hasPoison && (!useAntidote || publicState.rules.witchSameNightBothPotions);

  if (canPoisonTonight && publicState.day >= 2) {
    const topSeat = plan.primarySuspects[0];
    if (topSeat !== undefined) {
      const topSusp = getSeatSuspicion(ctx, topSeat);
      // Lower poison threshold slightly if good camp is losing round count (few alive players)
      const aliveCount = publicState.players.filter((p) => p.isAlive).length;
      const poisonThreshold = aliveCount <= 6 ? 66 : 72;
      if (topSusp >= poisonThreshold) {
        poisonTarget = topSeat;
      }
    }
  }

  return { useAntidote, poisonTarget };
}

/**
 * Guard chooses protection target (or null for empty guard), obeying consecutive-guard rules.
 */
export function chooseGuardTarget(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  const lastGuarded = playerPrivate.guardState?.lastGuardedSeat ?? null;

  const isEligible = (seat: number): boolean => {
    const player = publicState.players.find((p) => p.seat === seat);
    if (!player?.isAlive) return false;
    if (!publicState.rules.guardConsecutiveSameTarget && lastGuarded === seat) return false;
    return true;
  };

  // Night 1: avoid 同守同救奶穿 with Witch by usually empty-guarding or self-guarding
  if (publicState.day === 1) {
    if (publicState.rules.sameGuardSameSaveDies && Math.random() < 0.65) {
      return null;
    }
    if (isEligible(playerPrivate.mySeat) && Math.random() < 0.6) {
      return playerPrivate.mySeat;
    }
    return null;
  }

  const eligibleSeats = publicState.players
    .filter((p) => isEligible(p.seat))
    .map((p) => p.seat);

  if (eligibleSeats.length === 0) return null;

  const scored = eligibleSeats.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    const claimed = plan.claimedRoles[seat] ?? player?.revealedRole;
    const susp = getSeatSuspicion(ctx, seat);
    let score = 20 + (100 - susp) * 0.4;

    if (claimed === 'seer' && susp < 65) score += 50;
    else if (claimed === 'witch' && susp < 60) score += 42;
    else if (claimed === 'knight' && susp < 60) score += 30;
    else if (player?.isSheriff && susp < 65) score += 32;

    if (seat === playerPrivate.mySeat) score += 16;
    if (susp >= 70) score -= 45;

    return { seat, score };
  });

  const best = pickSituationalTop(scored, 3);
  return best.score >= 30 ? best.seat : null;
}

/**
 * Situational Sheriff signup decision (no fixed personality aggression/bluff rates).
 */
export function decideSheriffSignup(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): boolean {
  const { publicState, playerPrivate } = ctx;
  if (!publicState.rules.hasSheriff) return false;

  if (playerPrivate.myRole === 'seer') {
    return true;
  }

  if (playerPrivate.myCamp === 'wolf') {
    const teammateAlreadyUp = publicState.sheriffCandidates.some((s) =>
      plan.wolfTeammates.has(s)
    );
    if (teammateAlreadyUp) {
      return false;
    }
    // Prefer regular werewolf to take the Sheriff bluff risk; special wolves jump only if few candidates
    if (playerPrivate.myRole === 'werewolf') {
      return Math.random() < 0.65;
    }
    return publicState.sheriffCandidates.length <= 2 && Math.random() < 0.38;
  }

  // Good non-Seer players occasionally go up to compress wolf space if few candidates so far
  const candidateCount = publicState.sheriffCandidates.length;
  if (candidateCount <= 1) return Math.random() < 0.35;
  return Math.random() < 0.18;
}

/**
 * Situational Sheriff withdrawal before voting.
 */
export function decideSheriffWithdraw(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): boolean {
  const { publicState, playerPrivate } = ctx;
  if (!publicState.sheriffCandidates.includes(playerPrivate.mySeat)) return false;
  if (publicState.sheriffWithdrawn.includes(playerPrivate.mySeat)) return false;

  if (playerPrivate.myRole === 'seer') return false;

  const seerClaimants = plan.contestedSeers;

  if (playerPrivate.myCamp === 'wolf') {
    if (plan.claimedRoles[playerPrivate.mySeat] === 'seer' || plan.shouldBluffSeer) {
      return false;
    }
    if (seerClaimants.length >= 1) return true;
    return Math.random() < 0.55;
  }

  // Good non-Seers withdraw once Seers jump so good votes stay unified
  if (seerClaimants.length >= 1) return true;
  return publicState.sheriffCandidates.length > 2;
}

/**
 * Sheriff vote target selection.
 */
export function chooseSheriffVote(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  const pool =
    publicState.pkCandidates.length > 0
      ? publicState.pkCandidates
      : publicState.sheriffCandidates.filter((s) => !publicState.sheriffWithdrawn.includes(s));

  const valid = pool.filter((s) => {
    if (s === playerPrivate.mySeat) return false;
    const p = publicState.players.find((pl) => pl.seat === s);
    return Boolean(p?.isAlive);
  });

  if (valid.length === 0) return null;

  if (playerPrivate.myCamp === 'wolf') {
    const wolfCandidates = valid.filter((s) => plan.wolfTeammates.has(s));
    if (wolfCandidates.length > 0) {
      const wolfSeer = wolfCandidates.find((s) => plan.claimedRoles[s] === 'seer');
      return wolfSeer ?? wolfCandidates[0];
    }

    const scored = valid.map((seat) => ({
      seat,
      score:
        (plan.claimedRoles[seat] === 'seer' ? 10 : 40) +
        getSeatSuspicion(ctx, seat) * 0.4,
    }));
    return pickSituationalTop(scored, 5).seat;
  }

  const scored = valid.map((seat) => {
    const susp = getSeatSuspicion(ctx, seat);
    let score = 100 - susp;
    if (plan.claimedRoles[seat] === 'seer') score += 28;
    const gaveUsGold = plan.seerClaims.some(
      (c) =>
        c.seat === seat &&
        c.result === 'good' &&
        (c.checkedSeat === playerPrivate.mySeat || plan.confirmedGoodSeats.has(c.checkedSeat))
    );
    if (gaveUsGold) score += 24;
    return { seat, score };
  });

  const best = pickSituationalTop(scored, 3);
  if (best.score < 12) return null;
  return best.seat;
}

/**
 * Day exile vote target selection (respects `pkCandidates` and Idiot immunity).
 */
export function chooseDayVote(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  const me = publicState.players.find((p) => p.seat === playerPrivate.mySeat);
  if (me && !me.canVote) return null;

  const baseCandidates =
    publicState.pkCandidates.length > 0
      ? publicState.pkCandidates
      : publicState.players.filter((p) => p.isAlive).map((p) => p.seat);

  const eligible = baseCandidates.filter((seat) => {
    if (seat === playerPrivate.mySeat) return false;
    const p = publicState.players.find((pl) => pl.seat === seat);
    return Boolean(p?.isAlive);
  });

  if (eligible.length === 0) return null;

  if (playerPrivate.myCamp === 'wolf') {
    const goodTargets = eligible.filter((s) => !plan.wolfTeammates.has(s));
    const exposedTeammates = eligible.filter((s) => {
      if (!plan.wolfTeammates.has(s)) return false;
      const accusers = plan.accusedBy[s]?.size ?? 0;
      const checkedWolfByClaim = plan.seerClaims.some(
        (c) => c.checkedSeat === s && c.result === 'wolf'
      );
      return (
        publicState.pkCandidates.includes(s) ||
        accusers >= 3 ||
        checkedWolfByClaim
      );
    });

    // Situational bussing when teammate is fatally exposed and good cover is needed
    if (
      exposedTeammates.length > 0 &&
      (goodTargets.length === 0 || Math.random() < 0.45)
    ) {
      return exposedTeammates[0];
    }

    if (goodTargets.length > 0) {
      const scored = goodTargets.map((seat) => {
        const claimed = plan.claimedRoles[seat];
        const accusers = plan.accusedBy[seat]?.size ?? 0;
        let score = 35 + accusers * 14;
        if (claimed === 'seer') score += 26;
        else if (claimed === 'witch' || claimed === 'guard' || claimed === 'knight') {
          score += 18;
        }
        const player = publicState.players.find((p) => p.seat === seat);
        if (player?.isSheriff) score += 12;
        if (player?.revealedRole === 'idiot') score -= 45;
        return { seat, score };
      });
      return pickSituationalTop(scored, 5).seat;
    }

    return eligible[0];
  }

  // Good player: vote highest suspect among eligible targets
  const scored = eligible.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    let score = getSeatSuspicion(ctx, seat);
    if (player?.revealedRole === 'idiot') score -= 80;
    if (plan.confirmedGoodSeats.has(seat)) score -= 50;
    return { seat, score };
  });

  const best = pickSituationalTop(scored, 3);

  // If scarce info outside PK and nobody looks suspicious, rare cautious abstain
  if (
    publicState.pkCandidates.length === 0 &&
    best.score < 36 &&
    plan.infoRichness === 'scarce'
  ) {
    return null;
  }

  return best.seat;
}

/**
 * White Wolf King decides whether to self-destruct during daytime and whom to drag.
 */
export function decideWhiteWolfDestruct(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  if (playerPrivate.myRole !== 'white_wolf_king') return null;
  if (!publicState.rules.whiteWolfKingSelfDestruct) return null;
  if (playerPrivate.whiteWolfDestructAvailable === false) return null;

  const nonWolves = getAliveNonWolfSeats(ctx, plan);
  if (nonWolves.length === 0) return null;

  const scoredTargets = nonWolves.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    const claimed = plan.claimedRoles[seat] ?? player?.revealedRole;
    let value = 20;

    if (claimed === 'seer') value = 95;
    else if (claimed === 'witch') value = 88;
    else if (claimed === 'guard') value = 82;
    else if (claimed === 'knight') value = 80;
    else if (claimed === 'hunter') value = 76;
    else if (player?.isSheriff) value = 78;

    if (player?.isSheriff && claimed === 'seer') value = 100;
    return { seat, value };
  });

  scoredTargets.sort((a, b) => b.value - a.value || a.seat - b.seat);
  const bestTarget = scoredTargets[0];

  const myAccusers = plan.accusedBy[playerPrivate.mySeat]?.size ?? 0;
  const checkedWolfBySeer = plan.seerClaims.some(
    (c) => c.checkedSeat === playerPrivate.mySeat && c.result === 'wolf'
  );
  const amExposed =
    publicState.pkCandidates.includes(playerPrivate.mySeat) ||
    myAccusers >= 2 ||
    checkedWolfBySeer;

  if (amExposed && bestTarget.value >= 70) {
    return bestTarget.seat;
  }

  // Proactive destruct on confirmed/high-value god or Sheriff Seer
  if (bestTarget.value >= 86 && (publicState.day >= 2 || bestTarget.value >= 94)) {
    return bestTarget.seat;
  }

  return null;
}

/**
 * Knight decides whether to flip and duel a suspect during daytime speech.
 */
export function decideKnightDuel(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): number | null {
  const { publicState, playerPrivate } = ctx;
  if (playerPrivate.myRole !== 'knight') return null;
  if (!publicState.rules.knightCanDuel) return null;
  if (playerPrivate.knightDuelAvailable === false) return null;

  const topSuspect = plan.primarySuspects[0];
  if (topSuspect === undefined) return null;

  const topSusp = getSeatSuspicion(ctx, topSuspect);
  if (topSusp >= 82) {
    return topSuspect;
  }

  const aliveSeerClaimants = plan.contestedSeers.filter((seat) => {
    const p = publicState.players.find((pl) => pl.seat === seat);
    return Boolean(p?.isAlive) && seat !== playerPrivate.mySeat;
  });

  if (aliveSeerClaimants.length >= 2) {
    const sorted = [...aliveSeerClaimants].sort(
      (a, b) => getSeatSuspicion(ctx, b) - getSeatSuspicion(ctx, a)
    );
    const worstSeer = sorted[0];
    const bestSeer = sorted[sorted.length - 1];
    const gap = getSeatSuspicion(ctx, worstSeer) - getSeatSuspicion(ctx, bestSeer);

    if (
      getSeatSuspicion(ctx, worstSeer) >= 68 &&
      (gap >= 14 || publicState.day >= 2)
    ) {
      return worstSeer;
    }
  }

  return null;
}

/**
 * Chooses target for Hunter shot, Black Wolf King drag, or Sheriff badge handover.
 */
export function chooseDeathSkillTarget(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan,
  skillType: 'hunter' | 'black_wolf_king' | 'sheriff_handover'
): number | null {
  const { publicState, playerPrivate } = ctx;
  const aliveOthers = publicState.players
    .filter((p) => p.isAlive && p.seat !== playerPrivate.mySeat)
    .map((p) => p.seat);

  if (aliveOthers.length === 0) return null;

  if (skillType === 'hunter') {
    const top = plan.primarySuspects[0];
    if (top === undefined) return null;
    const topSusp = getSeatSuspicion(ctx, top);
    return topSusp >= 56 ? top : null;
  }

  if (skillType === 'black_wolf_king') {
    const nonWolves = getAliveNonWolfSeats(ctx, plan);
    if (nonWolves.length === 0) return null;

    const scored = nonWolves.map((seat) => {
      const player = publicState.players.find((p) => p.seat === seat);
      const claimed = plan.claimedRoles[seat] ?? player?.revealedRole;
      let score = 30;
      if (claimed === 'seer') score += 55;
      else if (claimed === 'witch') score += 48;
      else if (claimed === 'guard') score += 44;
      else if (claimed === 'knight') score += 42;
      else if (claimed === 'idiot') score += 26;
      if (player?.isSheriff) score += 25;
      return { seat, score };
    });

    return pickSituationalTop(scored, 3).seat;
  }

  // sheriff_handover
  if (playerPrivate.myCamp === 'wolf') {
    const aliveTeammates = aliveOthers.filter((s) => plan.wolfTeammates.has(s));
    if (aliveTeammates.length > 0) {
      aliveTeammates.sort(
        (a, b) => (plan.accusedBy[a]?.size ?? 0) - (plan.accusedBy[b]?.size ?? 0)
      );
      return aliveTeammates[0];
    }
    return null;
  }

  if (plan.trustedSeats.length === 0) return null;

  const scoredGood = plan.trustedSeats.map((seat) => {
    const player = publicState.players.find((p) => p.seat === seat);
    let score = 100 - getSeatSuspicion(ctx, seat);
    if (plan.confirmedGoodSeats.has(seat)) score += 35;
    if (plan.silverWaterSeats.has(seat)) score += 20;
    if (player?.revealedRole && getRoleDef(player.revealedRole).camp === 'good') {
      score += 30;
    }
    return { seat, score };
  });

  scoredGood.sort((a, b) => b.score - a.score || a.seat - b.seat);
  const bestSeat = scoredGood[0].seat;
  return getSeatSuspicion(ctx, bestSeat) >= 70 ? null : bestSeat;
}
