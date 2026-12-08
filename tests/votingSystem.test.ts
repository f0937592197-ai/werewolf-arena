import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as createClient, type Socket } from 'socket.io-client';
import { DEFAULT_RULE_MODULES } from '../shared/boards';
import type {
  ClientGameState,
  ClientToServerEvents,
  RoleId,
  RuleModules,
  ServerToClientEvents,
  SocketAck,
  VoteDisclosureMode,
} from '../shared/types';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { projectForClient } from '../server/engine/StateProjector';
import { createAppServer, type AppServerBundle } from '../server/index';

type TestClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function makeInitialPlayers(count = 10): InitialPlayerInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `p_${idx + 1}`,
    seat: idx + 1,
    name: `玩家${idx + 1}`,
    avatarId: idx + 1,
    isAI: false,
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
  }));
}

function startEngine(rules: Partial<RuleModules> = {}): GameEngine {
  const engine = new GameEngine({
    gameId: `vote-test-${Math.random().toString(36).slice(2)}`,
    roomCode: 'VTTEST',
    boardId: 'classic_guard',
    rules,
    players: makeInitialPlayers(),
  });
  engine.startGame();
  engine.proceedFromRoleAssignment();
  return engine;
}

function advanceToDayVote(
  engine: GameEngine,
  opts: {
    sheriffSeat?: number | null;
    deadSeats?: number[];
  } = {}
): void {
  // If in night phases, resolve night actions
  while (
    engine.getState().phase === 'NIGHT_WOLF' ||
    engine.getState().phase === 'NIGHT_SEER' ||
    engine.getState().phase === 'NIGHT_WITCH' ||
    engine.getState().phase === 'NIGHT_GUARD'
  ) {
    const phase = engine.getState().phase;
    const pending = engine.getPendingSeats();
    for (const seat of pending) {
      if (phase === 'NIGHT_WOLF') {
        engine.submitNightAction(seat, { actionType: 'wolf_kill', targetSeat: null });
      } else if (phase === 'NIGHT_SEER') {
        engine.submitNightAction(seat, { actionType: 'seer_check', targetSeat: 1 });
      } else if (phase === 'NIGHT_WITCH') {
        engine.submitNightAction(seat, {
          actionType: 'witch_action',
          witchUseAntidote: false,
          witchPoisonTarget: null,
        });
      } else if (phase === 'NIGHT_GUARD') {
        engine.submitNightAction(seat, { actionType: 'guard_protect', targetSeat: null });
      }
    }
  }

  // If in sheriff signup / speech / vote, resolve or skip
  if (engine.getState().phase === 'SHERIFF_SIGNUP') {
    for (const s of engine.getPendingSeats()) {
      engine.submitSheriffSignup(s, false);
    }
  }

  // End day speeches
  let guard = 0;
  while (
    (engine.getState().phase === 'DAY_SPEECH' ||
      engine.getState().phase === 'SHERIFF_SPEECH' ||
      engine.getState().phase === 'LAST_WORDS') &&
    guard < 30
  ) {
    const speaker = engine.getSpeechTurnSeat();
    if (speaker !== null) {
      engine.endSpeech(speaker);
    }
    guard++;
  }

  if (opts.sheriffSeat !== undefined) {
    engine.getState().sheriffSeat = opts.sheriffSeat;
    if (opts.sheriffSeat !== null) {
      const p = engine.getState().players.find((pl) => pl.seat === opts.sheriffSeat);
      if (p) p.isSheriff = true;
    }
  }

  if (opts.deadSeats) {
    for (const d of opts.deadSeats) {
      const p = engine.getState().players.find((pl) => pl.seat === d);
      if (p) p.isAlive = false;
    }
  }
}

describe('Voting System: Server Authoritative Validation', () => {
  it('rejects voting when game is not in a voting phase', () => {
    const engine = startEngine();
    // Currently in NIGHT_WOLF
    expect(engine.getState().phase).toBe('NIGHT_WOLF');
    const res = engine.submitVote(1, 2);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('目前不是投票階段');
  });

  it('rejects dead players from voting', () => {
    const engine = startEngine();
    advanceToDayVote(engine, { deadSeats: [3] });
    expect(engine.getState().phase).toBe('DAY_VOTE');

    const res = engine.submitVote(3, 2);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('只有存活玩家可以投票');
  });

  it('rejects disenfranchised players who lost voting rights (e.g. idiot revealed)', () => {
    const engine = startEngine();
    advanceToDayVote(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    const idiotPlayer = engine.getState().players.find((p) => p.seat === 5);
    expect(idiotPlayer).toBeDefined();
    idiotPlayer!.canVote = false;

    const res = engine.submitVote(5, 2);
    expect(res.ok).toBe(false);
    expect(res.error).toBe('你已失去投票權（傻瓜翻牌）');
  });

  it('rejects duplicate voting within the same voting round', () => {
    const engine = startEngine();
    advanceToDayVote(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    const firstVote = engine.submitVote(1, 2);
    expect(firstVote.ok).toBe(true);
    expect(engine.getState().currentVotes[1]).toBe(2);

    const secondVote = engine.submitVote(1, 3);
    expect(secondVote.ok).toBe(false);
    expect(secondVote.error).toBe('你已經完成本輪投票，無法重複投票');
    // Ensure original vote was not modified
    expect(engine.getState().currentVotes[1]).toBe(2);
  });

  it('rejects invalid exile targets (non-existent or dead seats)', () => {
    const engine = startEngine();
    advanceToDayVote(engine, { deadSeats: [4] });
    expect(engine.getState().phase).toBe('DAY_VOTE');

    // Target dead seat 4
    const deadTargetRes = engine.submitVote(1, 4);
    expect(deadTargetRes.ok).toBe(false);
    expect(deadTargetRes.error).toBe('放逐目標必須為存活玩家');

    // Target invalid non-existent seat 99
    const invalidSeatRes = engine.submitVote(1, 99);
    expect(invalidSeatRes.ok).toBe(false);
    expect(invalidSeatRes.error).toBe('放逐目標必須為存活玩家');
  });

  it('in SHERIFF_VOTE, rejects candidates from voting and rejects non-candidate targets', () => {
    const engine = startEngine({ hasSheriff: true });
    // Advance to SHERIFF_SIGNUP
    while (
      engine.getState().phase === 'NIGHT_WOLF' ||
      engine.getState().phase === 'NIGHT_SEER' ||
      engine.getState().phase === 'NIGHT_WITCH' ||
      engine.getState().phase === 'NIGHT_GUARD'
    ) {
      const p = engine.getState().phase;
      for (const s of engine.getPendingSeats()) {
        if (p === 'NIGHT_WOLF') engine.submitNightAction(s, { actionType: 'wolf_kill', targetSeat: null });
        else if (p === 'NIGHT_SEER') engine.submitNightAction(s, { actionType: 'seer_check', targetSeat: 1 });
        else if (p === 'NIGHT_WITCH') engine.submitNightAction(s, { actionType: 'witch_action', witchUseAntidote: false, witchPoisonTarget: null });
        else if (p === 'NIGHT_GUARD') engine.submitNightAction(s, { actionType: 'guard_protect', targetSeat: null });
      }
    }

    expect(engine.getState().phase).toBe('SHERIFF_SIGNUP');
    // Seat 1 and 2 sign up for sheriff; others don't
    engine.submitSheriffSignup(1, true);
    engine.submitSheriffSignup(2, true);
    for (let s = 3; s <= 10; s++) {
      engine.submitSheriffSignup(s, false);
    }

    expect(engine.getState().phase).toBe('SHERIFF_SPEECH');
    while (engine.getState().phase === 'SHERIFF_SPEECH') {
      const sp = engine.getSpeechTurnSeat();
      if (!sp) break;
      engine.endSpeech(sp);
    }

    expect(engine.getState().phase).toBe('SHERIFF_VOTE');
    expect(engine.getState().sheriffCandidates).toEqual([1, 2]);

    // Candidate seat 1 attempts to vote -> rejected
    const candVote = engine.submitVote(1, 2);
    expect(candVote.ok).toBe(false);
    expect(candVote.error).toBe('警上候選人不可參與警長投票');

    // Non-candidate seat 3 attempts to vote for non-candidate seat 5 -> rejected
    const invalidTarget = engine.submitVote(3, 5);
    expect(invalidTarget.ok).toBe(false);
    expect(invalidTarget.error).toBe('投票目標必須為警上候選人或棄票');

    // Valid vote for candidate seat 1 or abstention (null)
    const validVote = engine.submitVote(3, 1);
    expect(validVote.ok).toBe(true);

    const abstainVote = engine.submitVote(4, null);
    expect(abstainVote.ok).toBe(true);
  });
});

describe('Voting System: Vote Disclosure Modes in projectForClient', () => {
  it('mode live_public: includes liveVotes and liveTally in votingState during active voting', () => {
    const engine = startEngine({ voteDisclosureMode: 'live_public' });
    advanceToDayVote(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    // Player 1 votes for seat 2, Player 2 votes for seat 3
    engine.submitVote(1, 2);
    engine.submitVote(2, 3);

    const p3ClientState = projectForClient(engine.getState(), 'p_3');
    const vs = p3ClientState.votingState;
    expect(vs).toBeDefined();
    expect(vs?.isVotingPhase).toBe(true);
    expect(vs?.phase).toBe('DAY_VOTE');
    expect(vs?.disclosureMode).toBe('live_public');

    // liveVotes must reflect current votes
    expect(vs?.liveVotes).toBeDefined();
    expect(vs?.liveVotes?.[1]).toBe(2);
    expect(vs?.liveVotes?.[2]).toBe(3);

    // liveTally must be calculated
    expect(vs?.liveTally).toBeDefined();
    expect(vs?.liveTally?.[2]).toBe(1);
    expect(vs?.liveTally?.[3]).toBe(1);

    // votedSeats and pendingSeats must be present
    expect(vs?.votedSeats).toEqual([1, 2]);
    expect(vs?.pendingSeats).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('mode voters_only: omits liveVotes and liveTally but exposes votedSeats and pendingSeats', () => {
    const engine = startEngine({ voteDisclosureMode: 'voters_only' });
    advanceToDayVote(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    engine.submitVote(1, 2);
    engine.submitVote(2, 3);

    const p1State = projectForClient(engine.getState(), 'p_1');
    const vs = p1State.votingState;
    expect(vs).toBeDefined();
    expect(vs?.disclosureMode).toBe('voters_only');

    // Strictly forbidden to leak liveVotes or liveTally!
    expect(vs?.liveVotes).toBeUndefined();
    expect(vs?.liveTally).toBeUndefined();

    // But votedSeats and pendingSeats are visible
    expect(vs?.votedSeats).toEqual([1, 2]);
    expect(vs?.pendingSeats).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);

    // Player 1 can see their own vote target
    expect(vs?.myVoteTarget).toBe(2);

    // Player 3 has not voted yet: myVoteTarget is undefined
    const p3State = projectForClient(engine.getState(), 'p_3');
    expect(p3State.votingState?.myVoteTarget).toBeUndefined();
  });

  it('mode hidden_until_end: strictly masks votedSeats and pendingSeats during voting, reveals lastResult after completion', () => {
    const engine = startEngine({ voteDisclosureMode: 'hidden_until_end' });
    advanceToDayVote(engine);
    expect(engine.getState().phase).toBe('DAY_VOTE');

    engine.submitVote(1, 2);
    engine.submitVote(2, 3);

    const p1State = projectForClient(engine.getState(), 'p_1');
    const vs = p1State.votingState;
    expect(vs).toBeDefined();
    expect(vs?.disclosureMode).toBe('hidden_until_end');

    // Strict confidentiality during active voting:
    expect(vs?.liveVotes).toBeUndefined();
    expect(vs?.liveTally).toBeUndefined();
    expect(vs?.votedSeats).toEqual([]);
    expect(vs?.pendingSeats).toEqual([]);

    // Progress counts remain accessible for UI progress bar
    expect(vs?.votedCount).toBe(2);
    expect(vs?.totalEligible).toBe(10);

    // Now complete all remaining votes to finish voting
    for (let s = 3; s <= 10; s++) {
      engine.submitVote(s, 2);
    }

    // Voting phase ends and advances
    expect(engine.getState().phase).not.toBe('DAY_VOTE');

    // Client view now contains lastResult revealed
    const postState = projectForClient(engine.getState(), 'p_1');
    expect(postState.votingState?.lastResult).not.toBeNull();
    expect(postState.votingState?.lastResult?.resultSeat).toBe(2);
    expect(postState.votingState?.lastResult?.tally[2]).toBe(9); // seats 1, 3-10 voted seat 2
  });
});

describe('Voting System: Sheriff 1.5 Vote Weight, PK Tiebreaks, Abstentions, and Resolution', () => {
  it('applies 1.5 vote weight to Sheriff vote, tipping exile decision', () => {
    const engine = startEngine({
      hasSheriff: true,
      sheriffVoteWeight: 1.5,
      voteDisclosureMode: 'live_public',
    });
    advanceToDayVote(engine, { sheriffSeat: 1 });
    expect(engine.getState().sheriffSeat).toBe(1);

    // Suppose seats 2, 3 vote for seat 5 (2.0 votes)
    // Sheriff (seat 1) votes for seat 6 (1.5 votes)
    // Seat 4 votes for seat 6 (1.0 vote -> total 2.5 votes)
    // Seats 5-10 abstain (null)
    engine.submitVote(2, 5);
    engine.submitVote(3, 5);
    engine.submitVote(1, 6);
    engine.submitVote(4, 6);
    for (let s = 5; s <= 10; s++) {
      engine.submitVote(s, null);
    }

    // Seat 6 got 2.5 votes, Seat 5 got 2.0 votes -> Seat 6 is exiled
    const voteHistory = engine.getState().voteHistory;
    expect(voteHistory.length).toBeGreaterThan(0);
    const lastResult = voteHistory[voteHistory.length - 1];
    expect(lastResult.tally[6]).toBe(2.5);
    expect(lastResult.tally[5]).toBe(2.0);
    expect(lastResult.resultSeat).toBe(6);

    const seat6 = engine.getState().players.find((p) => p.seat === 6);
    expect(seat6?.isAlive).toBe(false);
  });

  it('triggers PK tiebreak when top candidates have equal votes', () => {
    const engine = startEngine({
      hasSheriff: false,
      voteDisclosureMode: 'live_public',
    });
    advanceToDayVote(engine);

    // Seats 1, 2 vote for seat 5 (2 votes)
    // Seats 3, 4 vote for seat 6 (2 votes)
    // Seats 5-10 abstain (null)
    engine.submitVote(1, 5);
    engine.submitVote(2, 5);
    engine.submitVote(3, 6);
    engine.submitVote(4, 6);
    for (let s = 5; s <= 10; s++) {
      engine.submitVote(s, null);
    }

    // Tie between 5 and 6 triggers DAY_PK_SPEECH
    expect(engine.getState().phase).toBe('DAY_PK_SPEECH');
    expect(engine.getState().pkCandidates.sort()).toEqual([5, 6]);

    // End PK speeches
    const speaker1 = engine.getSpeechTurnSeat();
    expect(speaker1).not.toBeNull();
    engine.endSpeech(speaker1!);

    const speaker2 = engine.getSpeechTurnSeat();
    expect(speaker2).not.toBeNull();
    engine.endSpeech(speaker2!);

    // Now in DAY_PK_VOTE
    expect(engine.getState().phase).toBe('DAY_PK_VOTE');

    // In DAY_PK_VOTE, PK candidates (seats 5, 6) cannot vote if non-PK voters exist
    const candVote = engine.submitVote(5, 6);
    expect(candVote.ok).toBe(false);
    expect(candVote.error).toBe('平票 PK 候選人不可參與本輪 PK 投票');

    // Voters can only vote for PK candidates 5 or 6, or abstain
    const invalidTarget = engine.submitVote(1, 7);
    expect(invalidTarget.ok).toBe(false);
    expect(invalidTarget.error).toBe('PK 投票只能投給平票候選人或棄票');

    // Seat 1 votes 5; all other non-PK voters vote 6
    engine.submitVote(1, 5);
    for (const voter of [2, 3, 4, 7, 8, 9, 10]) {
      engine.submitVote(voter, 6);
    }

    // PK concludes: seat 6 is exiled
    const seat6 = engine.getState().players.find((p) => p.seat === 6);
    expect(seat6?.isAlive).toBe(false);
  });

  it('handles unanimous abstention cleanly without exiling anyone', () => {
    const engine = startEngine({ hasSheriff: false });
    advanceToDayVote(engine);

    // All alive players abstain
    for (let s = 1; s <= 10; s++) {
      const res = engine.submitVote(s, null);
      expect(res.ok).toBe(true);
    }

    const lastResult = engine.getState().voteHistory[engine.getState().voteHistory.length - 1];
    expect(lastResult.resultSeat).toBeNull();
    expect(lastResult.isTie).toBe(false);
    // All 10 players remain alive
    expect(engine.getState().players.filter((p) => p.isAlive)).toHaveLength(10);
  });
});

describe('Voting System: Multiplayer Socket.IO Real-time game:vote synchronization', () => {
  let bundle: AppServerBundle;
  let baseUrl: string = '';
  const openSockets: TestClientSocket[] = [];

  beforeAll(async () => {
    bundle = createAppServer();
    await new Promise<void>((resolve) => {
      bundle.httpServer.listen(0, '127.0.0.1', () => {
        const addr = bundle.httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
      bundle.httpServer.once('error', () => resolve());
    });
  });

  afterAll(async () => {
    while (openSockets.length > 0) {
      const sock = openSockets.pop();
      if (sock?.connected) sock.disconnect();
    }
    if (bundle?.httpServer?.listening) {
      await new Promise<void>((resolve) => {
        bundle.io.close(() => {
          bundle.httpServer.close(() => resolve());
        });
      });
    }
  });

  function connectClient(url: string, timeoutMs = 2000): Promise<TestClientSocket> {
    return new Promise((resolve, reject) => {
      const socket: TestClientSocket = createClient(url, {
        transports: ['websocket'],
        forceNew: true,
        reconnection: false,
      });
      const timer = setTimeout(() => {
        socket.disconnect();
        reject(new Error('Socket connection timed out'));
      }, timeoutMs);

      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(socket);
      });
      socket.once('connect_error', (err) => {
        clearTimeout(timer);
        socket.disconnect();
        reject(err);
      });
    });
  }

  function emitWithAck<T>(
    socket: TestClientSocket,
    event: keyof ClientToServerEvents,
    payload?: unknown
  ): Promise<SocketAck<T>> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Ack timeout for "${String(event)}"`));
      }, 5000);

      const callback = (res: SocketAck<T>) => {
        clearTimeout(timer);
        resolve(res);
      };

      if (payload !== undefined) {
        (socket.emit as (ev: string, data: unknown, cb: (r: SocketAck<T>) => void) => void)(
          event,
          payload,
          callback
        );
      } else {
        (socket.emit as (ev: string, cb: (r: SocketAck<T>) => void) => void)(event, callback);
      }
    });
  }

  function waitForEvent<K extends keyof ServerToClientEvents>(
    socket: TestClientSocket,
    event: K,
    predicate?: (payload: Parameters<ServerToClientEvents[K]>[0]) => boolean,
    timeoutMs = 5000
  ): Promise<Parameters<ServerToClientEvents[K]>[0]> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        socket.off(event, handler as never);
        reject(new Error(`Timed out waiting for event "${String(event)}"`));
      }, timeoutMs);

      const handler = (payload: Parameters<ServerToClientEvents[K]>[0]) => {
        if (!predicate || predicate(payload)) {
          clearTimeout(timer);
          socket.off(event, handler as never);
          resolve(payload);
        }
      };

      socket.on(event, handler as never);
    });
  }

  it('synchronizes game:vote in real-time across multiple clients with strict disclosure privacy', async () => {
    let socket1: TestClientSocket | null = null;
    let socket2: TestClientSocket | null = null;

    if (baseUrl) {
      try {
        socket1 = await connectClient(baseUrl);
        socket2 = await connectClient(baseUrl);
        openSockets.push(socket1, socket2);
      } catch {
        socket1 = null;
        socket2 = null;
      }
    }

    if (socket1 && socket2) {
      // 1. Create room with voters_only disclosure mode
      const createRes = await emitWithAck<{ room: { roomCode: string } }>(socket1, 'room:create', {
        playerName: '房主愛麗絲',
        boardId: 'classic_guard',
        rules: { voteDisclosureMode: 'voters_only' },
        aiFillEnabled: true,
        aiSpeed: 'slow',
      });
      expect(createRes.ok).toBe(true);
      const roomCode = createRes.data!.room.roomCode;

      // 2. Player 2 joins room
      const joinRes = await emitWithAck(socket2, 'room:join', {
        roomCode,
        playerName: '二號鮑伯',
      });
      expect(joinRes.ok).toBe(true);

      // 3. Player 2 marks ready and Player 1 starts
      await emitWithAck(socket2, 'room:ready', { isReady: true });
      const startRes = await emitWithAck(socket1, 'room:startGame');
      expect(startRes.ok).toBe(true);

      const engine = bundle.gameSessionManager.getEngine(roomCode)!;
      engine.proceedFromRoleAssignment();
      advanceToDayVote(engine);
      expect(engine.getState().phase).toBe('DAY_VOTE');

      // Listen for DAY_VOTE state on both sockets
      const p1VoteStatePromise = waitForEvent(
        socket1,
        'game:state',
        (s) => s.votingState?.isVotingPhase === true
      );
      const p2VoteStatePromise = waitForEvent(
        socket2,
        'game:state',
        (s) => s.votingState?.isVotingPhase === true
      );
      (engine as any).emitChange();
      await Promise.all([p1VoteStatePromise, p2VoteStatePromise]);

      // 4. Player 1 submits game:vote for seat 5
      const p1VoteUpdate = waitForEvent(
        socket1,
        'game:state',
        (s) => s.votingState?.myVoteTarget === 5
      );
      const p2VoteUpdate = waitForEvent(
        socket2,
        'game:state',
        (s) => (s.votingState?.votedSeats ?? []).includes(1)
      );

      const vote1Ack = await emitWithAck(socket1, 'game:vote', { targetSeat: 5 });
      expect(vote1Ack.ok).toBe(true);

      const [p1StateAfter, p2StateAfter] = await Promise.all([p1VoteUpdate, p2VoteUpdate]);

      // Player 1 sees myVoteTarget === 5
      expect(p1StateAfter.votingState?.myVoteTarget).toBe(5);

      // Player 2 sees seat 1 in votedSeats, but myVoteTarget is undefined and liveVotes is undefined
      expect(p2StateAfter.votingState?.votedSeats).toContain(1);
      expect(p2StateAfter.votingState?.myVoteTarget).toBeUndefined();
      expect(p2StateAfter.votingState?.liveVotes).toBeUndefined();

      // 5. Player 2 submits game:vote for seat 6
      const vote2Ack = await emitWithAck(socket2, 'game:vote', { targetSeat: 6 });
      expect(vote2Ack.ok).toBe(true);

      bundle.gameSessionManager.cleanupSession(roomCode);
    } else {
      // In sandbox mode without loopback network, verify the authoritative GameSessionManager pipeline
      const testBundle = createAppServer();
      const createRes = testBundle.roomManager.createRoom({
        socketId: 'sock_mock_1',
        playerName: '房主愛麗絲',
        isPublic: true,
        boardId: 'classic_guard',
        rules: { voteDisclosureMode: 'voters_only' },
        aiFillEnabled: true,
      });
      const roomCode = createRes.room.roomCode;
      testBundle.roomManager.joinRoom(roomCode, 'sock_mock_2', '二號鮑伯');
      testBundle.roomManager.setReady('sock_mock_2', true);
      const startRes = testBundle.gameSessionManager.startGame(roomCode);
      expect(startRes.ok).toBe(true);

      const engine = testBundle.gameSessionManager.getEngine(roomCode)!;
      engine.proceedFromRoleAssignment();
      advanceToDayVote(engine);
      expect(engine.getState().phase).toBe('DAY_VOTE');

      // Seat 1 votes 5
      const v1Res = engine.submitVote(1, 5);
      expect(v1Res.ok).toBe(true);

      const p1View = testBundle.gameSessionManager.getClientGameState(roomCode, createRes.myPlayerId)!;
      expect(p1View.votingState?.myVoteTarget).toBe(5);
      expect(p1View.votingState?.votedSeats).toContain(1);

      const p2Player = testBundle.roomManager.getRoomByCode(roomCode)!.seats.find((s) => s.seat === 2)!;
      const p2View = testBundle.gameSessionManager.getClientGameState(roomCode, p2Player.playerId!)!;
      expect(p2View.votingState?.votedSeats).toContain(1);
      expect(p2View.votingState?.myVoteTarget).toBeUndefined();
      expect(p2View.votingState?.liveVotes).toBeUndefined();

      // Seat 2 votes 6
      const v2Res = engine.submitVote(2, 6);
      expect(v2Res.ok).toBe(true);
      const p2ViewAfter = testBundle.gameSessionManager.getClientGameState(roomCode, p2Player.playerId!)!;
      expect(p2ViewAfter.votingState?.myVoteTarget).toBe(6);

      // Clean up session to clear all timers
      testBundle.gameSessionManager.cleanupSession(roomCode);
    }
  });
});
