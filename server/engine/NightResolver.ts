import type { Camp, DeathCause, RuleModules, ServerPlayer } from '../../shared/types';
import { getCamp } from './RoleEngine';

export interface NightActionsInput {
  wolfVotes: Record<number, number | null>;
  wolfBeautyTarget: number | null;
  seerTarget: number | null;
  witchSave: boolean;
  witchPoisonTarget: number | null;
  guardTarget: number | null;
}

export interface NightResolutionResult {
  wolfTarget: number | null;
  deaths: { seat: number; cause: DeathCause }[];
  savedByWitch: boolean;
  blockedByGuard: boolean;
  sameGuardSave: boolean;
  seerResult: { targetSeat: number; camp: Camp } | null;
  charmedSeat: number | null;
}

/**
 * Resolves the werewolf camp's night kill target from their individual votes.
 * Returns null if no votes were cast or all wolves voted for an empty kill.
 * Ties among non-null alive targets are broken randomly among top candidates.
 */
export function resolveWolfVotes(
  wolfVotes: Record<number, number | null>,
  players: ServerPlayer[],
  rules: RuleModules
): number | null {
  const aliveSet = new Set(players.filter((p) => p.isAlive).map((p) => p.seat));
  const counts = new Map<number, number>();

  for (const target of Object.values(wolfVotes)) {
    if (target !== null && aliveSet.has(target)) {
      counts.set(target, (counts.get(target) ?? 0) + 1);
    }
  }

  if (counts.size === 0) {
    if (rules.wolfCanEmptyKill) {
      return null;
    }
    return null;
  }

  let maxVotes = 0;
  for (const count of counts.values()) {
    if (count > maxVotes) {
      maxVotes = count;
    }
  }

  const topTargets: number[] = [];
  for (const [seat, count] of counts.entries()) {
    if (count === maxVotes) {
      topTargets.push(seat);
    }
  }

  if (topTargets.length === 1) {
    return topTargets[0];
  }
  const randomIdx = Math.floor(Math.random() * topTargets.length);
  return topTargets[randomIdx];
}

/**
 * Pure function resolving all simultaneous night actions (wolf kill, guard protect,
 * witch antidote/poison, seer check, and wolf beauty charm).
 */
export function resolveNight(
  actions: NightActionsInput,
  players: ServerPlayer[],
  rules: RuleModules
): NightResolutionResult {
  const playerBySeat = new Map<number, ServerPlayer>();
  for (const p of players) {
    playerBySeat.set(p.seat, p);
  }

  const wolfTarget = resolveWolfVotes(actions.wolfVotes, players, rules);

  const validGuardTarget =
    actions.guardTarget !== null && playerBySeat.get(actions.guardTarget)?.isAlive
      ? actions.guardTarget
      : null;

  const blockedByGuard = wolfTarget !== null && validGuardTarget !== null && validGuardTarget === wolfTarget;
  const savedByWitch = wolfTarget !== null && actions.witchSave;
  const sameGuardSave = blockedByGuard && savedByWitch;

  const deathMap = new Map<number, DeathCause>();

  if (wolfTarget !== null) {
    if (sameGuardSave) {
      if (rules.sameGuardSameSaveDies) {
        deathMap.set(wolfTarget, 'same_guard_save');
      }
    } else if (!blockedByGuard && !savedByWitch) {
      deathMap.set(wolfTarget, 'wolf_kill');
    }
  }

  // Witch poison ignores guard protection and takes precedence over wolf kill
  if (actions.witchPoisonTarget !== null) {
    const poisonTarget = playerBySeat.get(actions.witchPoisonTarget);
    if (poisonTarget && poisonTarget.isAlive) {
      deathMap.set(actions.witchPoisonTarget, 'witch_poison');
    }
  }

  const deaths = Array.from(deathMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([seat, cause]) => ({ seat, cause }));

  let seerResult: { targetSeat: number; camp: Camp } | null = null;
  if (actions.seerTarget !== null) {
    const seerTargetPlayer = playerBySeat.get(actions.seerTarget);
    if (seerTargetPlayer) {
      seerResult = {
        targetSeat: actions.seerTarget,
        camp: getCamp(seerTargetPlayer.role),
      };
    }
  }

  const charmedPlayer =
    actions.wolfBeautyTarget !== null ? playerBySeat.get(actions.wolfBeautyTarget) : undefined;
  const charmedSeat = charmedPlayer && charmedPlayer.isAlive ? charmedPlayer.seat : null;

  return {
    wolfTarget,
    deaths,
    savedByWitch,
    blockedByGuard,
    sameGuardSave,
    seerResult,
    charmedSeat,
  };
}
