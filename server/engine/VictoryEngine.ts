import type { Camp, RuleModules, ServerPlayer } from '../../shared/types';
import { isGodRole, isVillagerRole, isWolfRole } from './RoleEngine';

export interface VictoryCheckResult {
  winner: Camp | null;
  reason: string;
}

/**
 * Checks whether either camp has fulfilled the win condition.
 * Waits until Thief has picked a role before evaluating victory.
 */
export function checkVictory(players: ServerPlayer[], rules: RuleModules): VictoryCheckResult {
  const hasUnpickedThief = players.some((p) => p.isAlive && p.role === 'thief');
  if (hasUnpickedThief) {
    return { winner: null, reason: '' };
  }

  let aliveWolves = 0;
  let aliveGods = 0;
  let aliveVillagers = 0;

  for (const p of players) {
    if (!p.isAlive) {
      continue;
    }
    if (isWolfRole(p.role)) {
      aliveWolves++;
    } else if (isGodRole(p.role)) {
      aliveGods++;
    } else if (isVillagerRole(p.role)) {
      aliveVillagers++;
    }
  }

  if (aliveWolves === 0) {
    return {
      winner: 'good',
      reason: '所有狼人已出局，好人陣營獲得勝利！',
    };
  }

  if (rules.winCondition === 'side_kill') {
    if (aliveGods === 0) {
      return {
        winner: 'wolf',
        reason: '所有神職已出局，狼人陣營屠神勝利！',
      };
    }
    if (aliveVillagers === 0) {
      return {
        winner: 'wolf',
        reason: '所有平民已出局，狼人陣營屠民勝利！',
      };
    }
  } else {
    if (aliveGods + aliveVillagers === 0) {
      return {
        winner: 'wolf',
        reason: '所有好人已出局，狼人陣營屠城勝利！',
      };
    }
  }

  return { winner: null, reason: '' };
}
