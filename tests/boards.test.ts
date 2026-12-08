import { describe, expect, it } from 'vitest';
import { BOARDS, BOARD_LIST, validateBoardComposition } from '../shared/boards';
import { ROLES_MAP } from '../shared/roles';
import type { BoardId, RoleId } from '../shared/types';
import { dealRolesForBoard, validateBoard } from '../server/engine/BoardValidator';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { isWolfRole } from '../server/engine/RoleEngine';

const ALL_BOARD_IDS: BoardId[] = [
  'classic_guard',
  'yule_thief_sheriff',
  'white_wolf_king',
  'advanced_knight_mix',
];

function makeInitialPlayers(count = 10): InitialPlayerInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx + 1}`,
    seat: idx + 1,
    name: `玩家${idx + 1}`,
    avatarId: (idx % 10) + 1,
    isAI: true,
    voiceId: 'voice_1',
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
  }));
}

function assertZeroDuplicateUniqueRoles(roles: RoleId[]): void {
  const seen = new Set<RoleId>();
  for (const role of roles) {
    if (ROLES_MAP[role].isUnique) {
      expect(seen.has(role), `Duplicate unique role found: ${role}`).toBe(false);
      seen.add(role);
    }
  }
}

describe('Board Validation & Role Dealing (10-Player Strictness)', () => {
  it('validates all 4 boards strictly produce 10 active seats', () => {
    expect(BOARD_LIST).toHaveLength(4);

    for (const boardId of ALL_BOARD_IDS) {
      const board = BOARDS[boardId];
      expect(board).toBeDefined();
      expect(board.totalPlayers).toBe(10);

      const compCheck = validateBoardComposition(board);
      expect(compCheck.valid, compCheck.error).toBe(true);
      expect(compCheck.totalSeats).toBe(10);

      const boardCheck = validateBoard(boardId);
      expect(boardCheck.valid, boardCheck.error).toBe(true);

      const deal = dealRolesForBoard(boardId, board.defaultRules);
      expect(deal.seatRoles).toHaveLength(10);
      assertZeroDuplicateUniqueRoles(deal.seatRoles);
    }
  });

  it('rejects non-10 player counts when constructing GameEngine', () => {
    expect(
      () =>
        new GameEngine({
          gameId: 'invalid-9',
          roomCode: 'TEST09',
          boardId: 'classic_guard',
          players: makeInitialPlayers(9),
        })
    ).toThrow(/10/);

    expect(
      () =>
        new GameEngine({
          gameId: 'invalid-11',
          roomCode: 'TEST11',
          boardId: 'classic_guard',
          players: makeInitialPlayers(11),
        })
    ).toThrow(/10/);
  });

  it('deals exact expected compositions for non-Thief boards (A, C, D)', () => {
    const nonThiefBoards: BoardId[] = ['classic_guard', 'white_wolf_king', 'advanced_knight_mix'];

    for (const boardId of nonThiefBoards) {
      const board = BOARDS[boardId];
      const deal = dealRolesForBoard(boardId, board.defaultRules);
      expect(deal.thiefInfo).toBeNull();
      expect(deal.seatRoles).toHaveLength(10);

      const counts = new Map<RoleId, number>();
      for (const role of deal.seatRoles) {
        counts.set(role, (counts.get(role) ?? 0) + 1);
      }

      for (const entry of board.roles) {
        expect(counts.get(entry.roleId)).toBe(entry.count);
      }
      const wolfCount = deal.seatRoles.filter((r) => isWolfRole(r)).length;
      expect(wolfCount).toBe(3);
    }
  });

  it('runs 100 randomized Thief deals on Board B verifying invariants and thiefMustPickWolf', () => {
    const board = BOARDS.yule_thief_sheriff;
    const expectedPoolCounts = new Map<RoleId, number>();
    for (const entry of board.thiefPool!.baseRoles) {
      expectedPoolCounts.set(entry.roleId, entry.count);
    }

    let wolfOptionEncountered = 0;

    for (let run = 0; run < 100; run++) {
      const deal = dealRolesForBoard('yule_thief_sheriff', board.defaultRules);

      // Exactly 10 dealt seats
      expect(deal.seatRoles).toHaveLength(10);
      expect(deal.thiefInfo).not.toBeNull();

      const { thiefSeat, options } = deal.thiefInfo!;
      expect(thiefSeat).toBeGreaterThanOrEqual(1);
      expect(thiefSeat).toBeLessThanOrEqual(10);

      // Thief is dealt to strictly 1 seat matching thiefSeat
      const thiefSeats = deal.seatRoles
        .map((role, idx) => (role === 'thief' ? idx + 1 : -1))
        .filter((s) => s !== -1);
      expect(thiefSeats).toEqual([thiefSeat]);

      // Bottom 2 cards NEVER contain 2 wolves
      const [opt0, opt1] = options;
      expect(isWolfRole(opt0) && isWolfRole(opt1)).toBe(false);

      // Zero duplicate unique roles across all 12 cards (10 seats + 2 bottom cards)
      const allTwelve: RoleId[] = [...deal.seatRoles, opt0, opt1];
      expect(allTwelve).toHaveLength(12);
      assertZeroDuplicateUniqueRoles(allTwelve);

      // Pool frequencies match the 12-card definition exactly
      const actualPoolCounts = new Map<RoleId, number>();
      for (const r of allTwelve) {
        actualPoolCounts.set(r, (actualPoolCounts.get(r) ?? 0) + 1);
      }
      for (const [roleId, count] of expectedPoolCounts.entries()) {
        expect(actualPoolCounts.get(roleId)).toBe(count);
      }

      // Now verify GameEngine enforces thiefMustPickWolf and produces 3 wolves & 10 final players
      const engine = new GameEngine({
        gameId: `thief-run-${run}`,
        roomCode: `TH${String(run).padStart(4, '0')}`,
        boardId: 'yule_thief_sheriff',
        rules: { thiefMustPickWolf: true },
        players: makeInitialPlayers(10),
      });
      engine.startGame();
      const proceedRes = engine.proceedFromRoleAssignment();
      expect(proceedRes.ok).toBe(true);

      const state = engine.getState();
      expect(state.phase).toBe('THIEF_SELECTION');
      expect(state.thiefInfo).not.toBeNull();

      const engineThiefSeat = state.thiefInfo!.thiefSeat;
      const [eOpt0, eOpt1] = state.thiefInfo!.options;
      expect(isWolfRole(eOpt0) && isWolfRole(eOpt1)).toBe(false);

      const opt0IsWolf = isWolfRole(eOpt0);
      const opt1IsWolf = isWolfRole(eOpt1);

      let chosen: RoleId;
      if (opt0IsWolf || opt1IsWolf) {
        wolfOptionEncountered++;
        const wolfRole = opt0IsWolf ? eOpt0 : eOpt1;
        const goodRole = opt0IsWolf ? eOpt1 : eOpt0;

        // Picking the non-wolf option MUST be rejected under thiefMustPickWolf
        const badPick = engine.submitThiefPick(engineThiefSeat, goodRole);
        expect(badPick.ok).toBe(false);
        expect(engine.getState().phase).toBe('THIEF_SELECTION');

        chosen = wolfRole;
      } else {
        chosen = eOpt0;
      }

      const goodPick = engine.submitThiefPick(engineThiefSeat, chosen);
      expect(goodPick.ok, goodPick.error).toBe(true);

      const postPickState = engine.getState();
      expect(postPickState.players).toHaveLength(10);
      expect(postPickState.players.some((p) => p.role === 'thief')).toBe(false);

      const finalRoles = postPickState.players.map((p) => p.role);
      assertZeroDuplicateUniqueRoles(finalRoles);

      // Strictly 3 wolves guaranteed when thiefMustPickWolf = true
      const finalWolfCount = postPickState.players.filter((p) => isWolfRole(p.role)).length;
      expect(finalWolfCount).toBe(3);
      expect(postPickState.phase).toBe('NIGHT_WOLF');
    }

    // Sanity check: across 100 random deals, wolf options should have appeared multiple times
    expect(wolfOptionEncountered).toBeGreaterThan(0);
  });

  it('allows Thief to pick non-wolf option when thiefMustPickWolf is false', () => {
    // Repeat until we get a deal with 1 wolf + 1 non-wolf in options
    let tested = false;
    for (let attempt = 0; attempt < 200; attempt++) {
      const engine = new GameEngine({
        gameId: `thief-free-${attempt}`,
        roomCode: 'THFREE',
        boardId: 'yule_thief_sheriff',
        rules: { thiefMustPickWolf: false },
        players: makeInitialPlayers(10),
      });
      engine.startGame();
      engine.proceedFromRoleAssignment();
      const info = engine.getState().thiefInfo!;
      const [opt0, opt1] = info.options;

      if (isWolfRole(opt0) !== isWolfRole(opt1)) {
        const goodOption = isWolfRole(opt0) ? opt1 : opt0;
        const res = engine.submitThiefPick(info.thiefSeat, goodOption);
        expect(res.ok, res.error).toBe(true);
        expect(engine.getState().players[info.thiefSeat - 1].role).toBe(goodOption);
        tested = true;
        break;
      }
    }
    expect(tested).toBe(true);
  });
});
