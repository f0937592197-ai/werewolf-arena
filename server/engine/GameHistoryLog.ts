import type {
  Camp,
  DeathCause,
  GamePhase,
  RoleId,
  SpeechClaim,
  SpeechMessage,
  StructuredGameHistory,
  StructuredHistoryEntry,
  VoteRoundRecord,
} from '../../shared/types';
import type { GameState } from './GameEngine';

/**
 * Builds an authoritative, strictly public structured game history from GameState.
 * ZERO role secrets or private night actions are included.
 */
export function buildStructuredGameHistory(state: GameState): StructuredGameHistory {
  const speechesBySeat: Record<number, SpeechMessage[]> = {};
  const claimsBySeat: Record<number, { day: number; phase: GamePhase; claim: SpeechClaim }[]> = {};
  const votesBySeat: Record<
    number,
    { day: number; phase: VoteRoundRecord['phase']; targetSeat: number | null }[]
  > = {};

  for (let seat = 1; seat <= 10; seat++) {
    speechesBySeat[seat] = [];
    claimsBySeat[seat] = [];
    votesBySeat[seat] = [];
  }

  // 1. Process public speeches (strictly exclude wolfChat)
  const publicSpeeches: SpeechMessage[] = [];
  const speechOrderCounters: Record<string, number> = {};

  for (const s of state.speeches) {
    if (s.isWolfChat) continue;

    const clonedSpeech: SpeechMessage = {
      ...s,
      claim: s.claim ? { ...s.claim } : undefined,
    };
    publicSpeeches.push(clonedSpeech);

    if (!speechesBySeat[s.seat]) {
      speechesBySeat[s.seat] = [];
    }
    speechesBySeat[s.seat].push(clonedSpeech);

    if (s.claim) {
      if (!claimsBySeat[s.seat]) {
        claimsBySeat[s.seat] = [];
      }
      claimsBySeat[s.seat].push({
        day: s.day,
        phase: s.phase,
        claim: { ...s.claim },
      });
    }
  }

  // 2. Process vote rounds
  for (const round of state.voteHistory) {
    for (const [seatStr, targetSeat] of Object.entries(round.votes)) {
      const seat = Number(seatStr);
      if (!votesBySeat[seat]) {
        votesBySeat[seat] = [];
      }
      votesBySeat[seat].push({
        day: round.day,
        phase: round.phase,
        targetSeat,
      });
    }
  }

  // 3. Process public deaths
  const publicDeaths = state.deathHistory.map((d) => ({
    day: d.day,
    seat: d.seat,
    cause: d.cause,
  }));

  // 4. Construct unified chronological entries
  const rawEntries: Omit<StructuredHistoryEntry, 'seq'>[] = [];

  // Speeches
  for (const s of publicSpeeches) {
    const key = `${s.day}_${s.phase}`;
    speechOrderCounters[key] = (speechOrderCounters[key] ?? 0) + 1;
    const orderIndex = speechOrderCounters[key];

    rawEntries.push({
      day: s.day,
      phase: s.phase,
      type: 'speech',
      timestamp: s.timestamp,
      actorSeat: s.seat,
      targetSeats: s.claim?.voteIntent !== undefined
        ? [s.claim.voteIntent]
        : (s.claim?.accusedSeats && s.claim.accusedSeats.length > 0 ? [...s.claim.accusedSeats] : undefined),
      summary: `${s.seat}號玩家發言${s.claim?.claimedRole ? `（宣告身分：${s.claim.claimedRole}）` : ''}`,
      speech: {
        id: s.id,
        seat: s.seat,
        playerName: s.playerName,
        orderIndex,
        content: s.content,
        claim: s.claim ? { ...s.claim } : undefined,
      },
    });
  }

  // Vote rounds
  for (const v of state.voteHistory) {
    // Try to find matching vote event timestamp
    const matchingEvent = state.events.find(
      (e) => e.isPublic && e.type === 'vote' && e.day === v.day && e.phase === v.phase
    );
    const timestamp = matchingEvent ? matchingEvent.timestamp : 0;

    rawEntries.push({
      day: v.day,
      phase: v.phase,
      type: 'vote_round',
      timestamp,
      actorSeat: undefined,
      targetSeats: v.resultSeat !== null ? [v.resultSeat] : v.tiedSeats,
      summary: v.resultSeat !== null
        ? `第 ${v.day} 天 ${v.phase} 投票結果：${v.resultSeat}號出局/當選`
        : `第 ${v.day} 天 ${v.phase} 投票結果：平票`,
      voteRound: {
        day: v.day,
        phase: v.phase,
        votes: { ...v.votes },
        tally: { ...v.tally },
        resultSeat: v.resultSeat,
        isTie: v.isTie,
        tiedSeats: v.tiedSeats ? [...v.tiedSeats] : undefined,
      },
    });
  }

  // Sheriff events
  for (const sh of state.sheriffHistory) {
    rawEntries.push({
      day: sh.day,
      phase: 'SHERIFF_VOTE',
      type: 'sheriff_event',
      timestamp: 0,
      actorSeat: sh.fromSeat ?? undefined,
      targetSeats: sh.toSeat !== null && sh.toSeat !== undefined ? [sh.toSeat] : undefined,
      summary: sh.note,
    });
  }

  // Public deaths
  for (const d of state.deathHistory) {
    const matchingEvent = state.events.find(
      (e) => e.isPublic && e.type === 'death' && e.day === d.day && e.involvedSeats?.includes(d.seat)
    );
    const timestamp = matchingEvent ? matchingEvent.timestamp : 0;

    rawEntries.push({
      day: d.day,
      phase: d.cause === 'exile' ? 'DAY_VOTE' : 'DAY_ANNOUNCE',
      type: 'death',
      timestamp,
      actorSeat: d.seat,
      summary: `第 ${d.day} 天 ${d.seat}號死亡（原因：${d.cause}）`,
      death: { ...d },
    });
  }

  // Public skill events (e.g. Knight duel, Hunter shot, Idiot reveal)
  for (const ev of state.events) {
    if (!ev.isPublic) continue;
    if (ev.type === 'skill') {
      rawEntries.push({
        day: ev.day,
        phase: ev.phase,
        type: 'skill',
        timestamp: ev.timestamp,
        actorSeat: ev.involvedSeats?.[0],
        targetSeats: ev.involvedSeats && ev.involvedSeats.length > 1 ? ev.involvedSeats.slice(1) : undefined,
        summary: ev.text,
      });
    }
  }

  // Sort entries: primary by day, secondary by timestamp (if both > 0)
  rawEntries.sort((a, b) => {
    if (a.day !== b.day) return a.day - b.day;
    if (a.timestamp > 0 && b.timestamp > 0 && a.timestamp !== b.timestamp) {
      return a.timestamp - b.timestamp;
    }
    return 0;
  });

  const entries: StructuredHistoryEntry[] = rawEntries.map((entry, idx) => ({
    ...entry,
    seq: idx + 1,
  }));

  return {
    entries,
    speechesBySeat,
    claimsBySeat,
    votesBySeat,
    publicDeaths,
  };
}

// ============================================================================
// Query Helper Functions
// ============================================================================

/**
 * Returns all public speeches in the given day and phase in order.
 */
export function getSpeechesInPhase(
  history: StructuredGameHistory,
  day: number,
  phase: GamePhase
): SpeechMessage[] {
  const result: SpeechMessage[] = [];
  for (const entry of history.entries) {
    if (entry.type === 'speech' && entry.day === day && entry.phase === phase && entry.speech) {
      result.push({
        id: entry.speech.id,
        day: entry.day,
        phase: entry.phase,
        seat: entry.speech.seat,
        playerName: entry.speech.playerName,
        content: entry.speech.content,
        timestamp: entry.timestamp,
        claim: entry.speech.claim,
      });
    }
  }
  return result;
}

/**
 * Returns all prior speeches made today up to currentSpeakerSeat (or all today if seat is omitted).
 */
export function getPriorSpeechesToday(
  history: StructuredGameHistory,
  day: number,
  currentSpeakerSeat?: number
): SpeechMessage[] {
  const todaySpeeches: SpeechMessage[] = [];
  for (const entry of history.entries) {
    if (entry.type === 'speech' && entry.day === day && entry.speech) {
      if (currentSpeakerSeat !== undefined && entry.speech.seat === currentSpeakerSeat) {
        break;
      }
      todaySpeeches.push({
        id: entry.speech.id,
        day: entry.day,
        phase: entry.phase,
        seat: entry.speech.seat,
        playerName: entry.speech.playerName,
        content: entry.speech.content,
        timestamp: entry.timestamp,
        claim: entry.speech.claim,
      });
    }
  }
  return todaySpeeches;
}

/**
 * Returns all recorded role claims and statements made by a specific seat.
 */
export function getClaimsForSeat(
  history: StructuredGameHistory,
  seat: number
): { day: number; phase: GamePhase; claim: SpeechClaim }[] {
  return history.claimsBySeat[seat] ?? [];
}

/**
 * Returns the latest role claimed by a seat, or undefined if no claim was made.
 */
export function getLastClaimedRole(
  history: StructuredGameHistory,
  seat: number
): RoleId | undefined {
  const claims = history.claimsBySeat[seat];
  if (!claims || claims.length === 0) return undefined;
  for (let i = claims.length - 1; i >= 0; i--) {
    if (claims[i].claim.claimedRole) {
      return claims[i].claim.claimedRole;
    }
  }
  return undefined;
}

/**
 * Returns the complete voting record of a specific seat across rounds.
 */
export function getVoteHistoryForSeat(
  history: StructuredGameHistory,
  seat: number
): { day: number; phase: VoteRoundRecord['phase']; targetSeat: number | null }[] {
  return history.votesBySeat[seat] ?? [];
}

/**
 * Checks whether voterSeat voted for targetSeat (optionally matching specific day and/or phase).
 */
export function didSeatVoteFor(
  history: StructuredGameHistory,
  voterSeat: number,
  targetSeat: number,
  day?: number,
  phase?: VoteRoundRecord['phase']
): boolean {
  const votes = history.votesBySeat[voterSeat];
  if (!votes) return false;
  return votes.some((v) => {
    if (day !== undefined && v.day !== day) return false;
    if (phase !== undefined && v.phase !== phase) return false;
    return v.targetSeat === targetSeat;
  });
}

/**
 * Checks whether a seat has claimed a specific role in any of their public speeches.
 */
export function didSeatClaimRole(
  history: StructuredGameHistory,
  seat: number,
  roleId: RoleId
): boolean {
  const claims = history.claimsBySeat[seat];
  if (!claims) return false;
  return claims.some((c) => c.claim.claimedRole === roleId);
}

/**
 * Checks whether a seat was eliminated on a specific day (or any day if day is omitted).
 */
export function wasSeatEliminatedOnDay(
  history: StructuredGameHistory,
  seat: number,
  day?: number
): boolean {
  return history.publicDeaths.some((d) => {
    if (d.seat !== seat) return false;
    if (day !== undefined && d.day !== day) return false;
    return true;
  });
}
