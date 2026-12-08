export interface SheriffVoteTallyResult {
  tally: Record<number, number>;
  topSeats: number[];
  isTie: boolean;
}

/**
 * Tallies Sheriff election votes.
 * Only votes cast by non-candidates targeting valid candidates are counted.
 */
export function tallySheriffVotes(
  votes: Record<number, number | null>,
  candidates: number[]
): SheriffVoteTallyResult {
  const candidateSet = new Set(candidates);
  const tally: Record<number, number> = {};
  for (const seat of candidates) {
    tally[seat] = 0;
  }

  for (const [voterStr, targetSeat] of Object.entries(votes)) {
    const voterSeat = Number(voterStr);
    if (candidateSet.has(voterSeat)) {
      continue;
    }
    if (targetSeat !== null && candidateSet.has(targetSeat)) {
      tally[targetSeat] = (tally[targetSeat] ?? 0) + 1;
    }
  }

  let maxVotes = 0;
  for (const count of Object.values(tally)) {
    if (count > maxVotes) {
      maxVotes = count;
    }
  }

  if (maxVotes === 0) {
    return { tally, topSeats: [], isTie: false };
  }

  const topSeats = Object.entries(tally)
    .filter(([, count]) => count === maxVotes)
    .map(([seatStr]) => Number(seatStr))
    .sort((a, b) => a - b);

  return {
    tally,
    topSeats,
    isTie: topSeats.length > 1,
  };
}

/**
 * Determines whether the Sheriff election proceeds based on signup count.
 * Zero candidates or all alive players running results in no Sheriff ('no_sheriff').
 */
export function resolveSheriffSignupResult(
  candidates: number[],
  totalAlive: number
): 'proceed' | 'no_sheriff' {
  if (candidates.length === 0 || candidates.length >= totalAlive) {
    return 'no_sheriff';
  }
  return 'proceed';
}
