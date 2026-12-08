import type { RuleModules, ServerPlayer } from '../../shared/types';

export interface DayVoteResolutionResult {
  tally: Record<number, number>;
  topSeats: number[];
  isTie: boolean;
  exiledSeat: number | null;
}

/**
 * Resolves daytime exile votes with Sheriff vote weighting.
 * Only players with isAlive && canVote have their votes counted.
 */
export function resolveDayVotes(
  votes: Record<number, number | null>,
  players: ServerPlayer[],
  sheriffSeat: number | null,
  rules: RuleModules
): DayVoteResolutionResult {
  const playerBySeat = new Map<number, ServerPlayer>();
  const aliveSet = new Set<number>();

  for (const p of players) {
    playerBySeat.set(p.seat, p);
    if (p.isAlive) {
      aliveSet.add(p.seat);
    }
  }

  const tally: Record<number, number> = {};
  const sheriffWeight = rules.sheriffVoteWeight ?? 1.5;

  for (const [voterStr, targetSeat] of Object.entries(votes)) {
    const voterSeat = Number(voterStr);
    const voter = playerBySeat.get(voterSeat);
    if (!voter || !voter.isAlive || !voter.canVote) {
      continue;
    }
    if (targetSeat === null || !aliveSet.has(targetSeat)) {
      continue;
    }
    const weight = sheriffSeat !== null && voterSeat === sheriffSeat ? sheriffWeight : 1;
    tally[targetSeat] = Math.round(((tally[targetSeat] ?? 0) + weight) * 100) / 100;
  }

  let maxVotes = 0;
  for (const score of Object.values(tally)) {
    if (score > maxVotes) {
      maxVotes = score;
    }
  }

  if (maxVotes === 0) {
    return {
      tally,
      topSeats: [],
      isTie: false,
      exiledSeat: null,
    };
  }

  const topSeats = Object.entries(tally)
    .filter(([, score]) => score === maxVotes)
    .map(([seatStr]) => Number(seatStr))
    .sort((a, b) => a - b);

  const isTie = topSeats.length > 1;
  return {
    tally,
    topSeats,
    isTie,
    exiledSeat: isTie ? null : topSeats[0],
  };
}
