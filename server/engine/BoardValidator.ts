import { BOARDS, validateBoardComposition } from '../../shared/boards';
import { ROLES_MAP } from '../../shared/roles';
import type { BoardCompositionEntry, BoardId, RoleId, RuleModules } from '../../shared/types';
import { isWolfRole } from './RoleEngine';

export interface DealRolesResult {
  seatRoles: RoleId[]; // index 0..9 corresponds to seat 1..10
  thiefInfo: {
    thiefSeat: number; // 1..10
    options: [RoleId, RoleId];
  } | null;
}

function shuffleInPlace<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

function expandEntries(entries: BoardCompositionEntry[]): RoleId[] {
  const cards: RoleId[] = [];
  for (const entry of entries) {
    for (let i = 0; i < entry.count; i++) {
      cards.push(entry.roleId);
    }
  }
  return cards;
}

function checkUniqueRoles(entries: BoardCompositionEntry[], context: string): string | null {
  const counts = new Map<RoleId, number>();
  for (const entry of entries) {
    if (!ROLES_MAP[entry.roleId]) {
      return `${context}包含未知角色：${entry.roleId}`;
    }
    if (entry.count < 0) {
      return `${context}角色 ${entry.roleId} 數量不可為負數`;
    }
    const next = (counts.get(entry.roleId) ?? 0) + entry.count;
    counts.set(entry.roleId, next);
    if (ROLES_MAP[entry.roleId].isUnique && next > 1) {
      return `${context}唯一角色「${ROLES_MAP[entry.roleId].name}」不可超過 1 張`;
    }
  }
  return null;
}

function assertNoDuplicateUniqueRoles(roles: RoleId[]): void {
  const seen = new Set<RoleId>();
  for (const role of roles) {
    if (ROLES_MAP[role].isUnique) {
      if (seen.has(role)) {
        throw new Error(`發牌驗證失敗：出現重複的唯一角色 ${role}`);
      }
      seen.add(role);
    }
  }
}

/**
 * Validates that a board configuration exists, totals 10 players,
 * respects unique role limits, and has a valid 12-card thief pool if configured.
 */
export function validateBoard(boardId: BoardId): { valid: boolean; error?: string } {
  const board = BOARDS[boardId];
  if (!board) {
    return { valid: false, error: `找不到板子設定：${boardId}` };
  }

  const baseValidation = validateBoardComposition(board);
  if (!baseValidation.valid) {
    return { valid: false, error: baseValidation.error };
  }

  const roleErr = checkUniqueRoles(board.roles, `板子「${board.name}」`);
  if (roleErr) {
    return { valid: false, error: roleErr };
  }

  if (board.thiefPool) {
    const thiefErr = checkUniqueRoles(board.thiefPool.baseRoles, `板子「${board.name}」盜賊牌池`);
    if (thiefErr) {
      return { valid: false, error: thiefErr };
    }
    const thiefCount = board.thiefPool.baseRoles
      .filter((e) => e.roleId === 'thief')
      .reduce((sum, e) => sum + e.count, 0);
    if (thiefCount !== 1) {
      return { valid: false, error: `盜賊牌池必須包含剛好 1 張盜賊（目前為 ${thiefCount} 張）` };
    }
  }

  return { valid: true };
}

/**
 * Deals roles for all 10 seats (1..10) according to the board and rule modules.
 * For Thief boards, guarantees the 2 leftover bottom cards never contain 2 wolf-camp cards.
 */
export function dealRolesForBoard(boardId: BoardId, rules: RuleModules): DealRolesResult {
  const validation = validateBoard(boardId);
  if (!validation.valid) {
    throw new Error(validation.error ?? `無效的板子：${boardId}`);
  }

  const board = BOARDS[boardId];

  if (rules.hasThief && board.thiefPool) {
    const fullPool = expandEntries(board.thiefPool.baseRoles);
    const thiefIdx = fullPool.indexOf('thief');
    if (thiefIdx === -1) {
      throw new Error(`板子 ${boardId} 盜賊牌池缺少 thief`);
    }

    // Remove thief from the 12-card pool -> 11 remaining cards
    const remaining = [...fullPool];
    remaining.splice(thiefIdx, 1);
    shuffleInPlace(remaining);

    // Bottom 2 cards are indices 9 and 10
    if (isWolfRole(remaining[9]) && isWolfRole(remaining[10])) {
      // Prefer swapping with a villager, fallback to any non-wolf card among indices 0..8
      let swapIdx = remaining.findIndex((r, idx) => idx < 9 && r === 'villager');
      if (swapIdx === -1) {
        swapIdx = remaining.findIndex((r, idx) => idx < 9 && !isWolfRole(r));
      }
      if (swapIdx === -1) {
        throw new Error('盜賊牌池缺乏好人牌，無法避免雙狼底牌');
      }
      const bottomSlot = Math.random() < 0.5 ? 9 : 10;
      [remaining[swapIdx], remaining[bottomSlot]] = [remaining[bottomSlot], remaining[swapIdx]];
    }

    const dealtNine = remaining.slice(0, 9);
    const options: [RoleId, RoleId] = [remaining[9], remaining[10]];

    // Verify zero duplicate unique roles across dealt seats + options
    assertNoDuplicateUniqueRoles([...dealtNine, ...options, 'thief']);

    const thiefSeat = Math.floor(Math.random() * 10) + 1;
    const seatRoles: RoleId[] = new Array<RoleId>(10);
    let cursor = 0;
    for (let seat = 1; seat <= 10; seat++) {
      if (seat === thiefSeat) {
        seatRoles[seat - 1] = 'thief';
      } else {
        seatRoles[seat - 1] = dealtNine[cursor++];
      }
    }

    return {
      seatRoles,
      thiefInfo: {
        thiefSeat,
        options,
      },
    };
  }

  const cards = shuffleInPlace(expandEntries(board.roles));
  assertNoDuplicateUniqueRoles(cards);

  return {
    seatRoles: cards,
    thiefInfo: null,
  };
}
