import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { io as createClient, type Socket } from 'socket.io-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type {
  ClientGameState,
  ClientRoomSession,
  ClientToServerEvents,
  RoomState,
  ServerToClientEvents,
  SocketAck,
} from '../shared/types';
import { createAppServer, type AppServerBundle } from '../server/index';
import { isWolfRole } from '../server/engine/RoleEngine';
import { MatchStore } from '../server/rooms/MatchStore';

type TestClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectClient(baseUrl: string): Promise<TestClientSocket> {
  return new Promise((resolve, reject) => {
    const socket: TestClientSocket = createClient(baseUrl, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
    });
    const timeout = setTimeout(() => {
      socket.disconnect();
      reject(new Error('Socket connection timed out'));
    }, 5000);

    socket.once('connect', () => {
      clearTimeout(timeout);
      resolve(socket);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timeout);
      reject(err);
    });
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

function assertStrictClientSecretIsolation(state: ClientGameState, expectedSeat: number): void {
  expect(state.players).toHaveLength(10);
  expect(state.privateInfo).not.toBeNull();
  expect(state.privateInfo!.mySeat).toBe(expectedSeat);

  for (const p of state.players) {
    // Must never carry raw server fields or legacy personality fields
    expect('role' in p).toBe(false);
    expect('camp' in p).toBe(false);
    expect('reconnectToken' in p).toBe(false);
    expect('aiPersonality' in p).toBe(false);
    // In active non-revealed state, hidden roles must remain undefined
    if (state.phase !== 'GAME_OVER') {
      expect(p.revealedRole).toBeUndefined();
      expect(p.revealedCamp).toBeUndefined();
    }
  }

  if (state.privateInfo!.myCamp === 'good') {
    expect(state.privateInfo!.wolfTeammates).toBeUndefined();
    expect(state.wolfChat).toEqual([]);
  } else {
    expect(Array.isArray(state.privateInfo!.wolfTeammates)).toBe(true);
    for (const tm of state.privateInfo!.wolfTeammates!) {
      expect(tm.seat).not.toBe(expectedSeat);
      expect(isWolfRole(tm.role)).toBe(true);
    }
  }
}

describe('Multiplayer Socket.IO Integration & Secret Isolation', () => {
  let bundle: AppServerBundle;
  let baseUrl: string;
  let tempDir: string;
  const openSockets: TestClientSocket[] = [];
  const activeRoomCodes = new Set<string>();

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'werewolf-arena-socket-test-'));
    const tempStore = new MatchStore(path.join(tempDir, 'history.json'));
    bundle = createAppServer({
      matchStore: tempStore,
      disconnectGraceMs: 60_000, // Keep disconnected human seat under grace period during reconnect test
    });

    await new Promise<void>((resolve) => {
      bundle.httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = bundle.httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(() => {
    for (const roomCode of activeRoomCodes) {
      bundle.gameSessionManager.cleanupSession(roomCode);
    }
    activeRoomCodes.clear();

    while (openSockets.length > 0) {
      const sock = openSockets.pop();
      if (sock && sock.connected) {
        sock.disconnect();
      }
    }
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      bundle.io.close(() => resolve());
    });
    if (bundle.httpServer.listening) {
      await new Promise<void>((resolve) => {
        bundle.httpServer.close(() => resolve());
      });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('supports room:create, room:join, room:ready, room:startGame with AI fill, strict secret isolation, and disconnect + room:reconnect', async () => {
    // 1. Connect Player 1 & create room
    const socket1 = await connectClient(baseUrl);
    openSockets.push(socket1);

    const createRes = await emitWithAck<ClientRoomSession>(socket1, 'room:create', {
      playerName: '房主阿明',
      roomName: '整合測試狼人殺房',
      isPublic: true,
      boardId: 'classic_guard',
      aiFillEnabled: true,
      aiSpeed: 'slow', // Keep ROLE_ASSIGNMENT active long enough to verify isolation & reconnect cleanly
    });

    expect(createRes.ok).toBe(true);
    expect(createRes.data).toBeDefined();

    const p1Session = createRes.data!;
    const roomCode = p1Session.room.roomCode;
    activeRoomCodes.add(roomCode);

    expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(p1Session.mySeat).toBe(1);
    expect(p1Session.myPlayerId).toBeTruthy();
    expect(p1Session.reconnectToken).toBeTruthy();
    expect(p1Session.room.seats).toHaveLength(10);
    expect(p1Session.room.seats[0].isHost).toBe(true);
    expect(p1Session.room.seats[0].isReady).toBe(true);

    // Verify REST endpoints reflect live room
    const healthResp = await fetch(`${baseUrl}/api/health`);
    const healthJson = (await healthResp.json()) as { ok: boolean; rooms: number };
    expect(healthJson.ok).toBe(true);
    expect(healthJson.rooms).toBeGreaterThanOrEqual(1);

    // 2. Connect Player 2 & join by 6-char room code
    const socket2 = await connectClient(baseUrl);
    openSockets.push(socket2);

    const p1RoomUpdateAfterJoin = waitForEvent(
      socket1,
      'room:updated',
      (r: RoomState) => r.seats[1].playerId !== null && r.seats[1].name === '二號小華'
    );

    const joinRes = await emitWithAck<ClientRoomSession>(socket2, 'room:join', {
      roomCode,
      playerName: '二號小華',
    });

    expect(joinRes.ok).toBe(true);
    expect(joinRes.data).toBeDefined();

    const p2Session = joinRes.data!;
    expect(p2Session.mySeat).toBe(2);
    expect(p2Session.myPlayerId).not.toBe(p1Session.myPlayerId);
    expect(p2Session.reconnectToken).toBeTruthy();
    expect(p2Session.reconnectToken).not.toBe(p1Session.reconnectToken);

    const updatedRoom = await p1RoomUpdateAfterJoin;
    expect(updatedRoom.seats[0].name).toBe('房主阿明');
    expect(updatedRoom.seats[1].name).toBe('二號小華');
    expect(updatedRoom.seats[1].isReady).toBe(false);

    // Cannot start game until Player 2 marks ready
    const earlyStartRes = await emitWithAck(socket1, 'room:startGame');
    expect(earlyStartRes.ok).toBe(false);

    // 3. Player 2 marks ready & Host starts game with AI fill
    const p1ReadyUpdate = waitForEvent(
      socket1,
      'room:updated',
      (r: RoomState) => r.seats[1].isReady === true
    );
    const readyRes = await emitWithAck(socket2, 'room:ready', { isReady: true });
    expect(readyRes.ok).toBe(true);
    await p1ReadyUpdate;

    // Listen for personalized game:state on both sockets before starting
    const p1StatePromise = waitForEvent(socket1, 'game:state');
    const p2StatePromise = waitForEvent(socket2, 'game:state');
    const roomPlayingPromise = waitForEvent(
      socket1,
      'room:updated',
      (r: RoomState) => r.status === 'playing'
    );

    const startRes = await emitWithAck(socket1, 'room:startGame');
    expect(startRes.ok).toBe(true);

    const [playingRoom, p1GameState, p2GameState] = await Promise.all([
      roomPlayingPromise,
      p1StatePromise,
      p2StatePromise,
    ]);

    // Verify 10-seat game started with 2 humans + 8 AI using neutral voiceId (zero personalities)
    expect(playingRoom.status).toBe('playing');
    expect(playingRoom.hostVoiceId).toBe('host_classic_taiwan');
    expect(playingRoom.seats.filter((s) => s.playerId !== null)).toHaveLength(10);
    const aiSeats = playingRoom.seats.filter((s) => s.isAI);
    expect(aiSeats).toHaveLength(8);
    expect(aiSeats.every((s) => typeof s.voiceId === 'string' && s.voiceId.startsWith('voice_'))).toBe(true);
    expect(playingRoom.seats.filter((s) => !s.isAI && s.playerId !== null)).toHaveLength(2);

    // Host can switch hostVoiceId cleanly via room:setHostVoice
    const hostVoiceRes = await emitWithAck(socket1, 'room:setHostVoice', {
      hostVoiceId: 'host_dramatic_male',
    });
    expect(hostVoiceRes.ok).toBe(true);

    // 4. Strict secret isolation between Player 1 and Player 2
    assertStrictClientSecretIsolation(p1GameState, 1);
    assertStrictClientSecretIsolation(p2GameState, 2);

    expect(p1GameState.gameId).toBe(p2GameState.gameId);
    expect(p1GameState.privateInfo).not.toEqual(p2GameState.privateInfo);
    expect(p1GameState.privateInfo!.mySeat).toBe(1);
    expect(p2GameState.privateInfo!.mySeat).toBe(2);

    const bothWolves =
      p1GameState.privateInfo!.myCamp === 'wolf' && p2GameState.privateInfo!.myCamp === 'wolf';

    if (bothWolves) {
      expect(p1GameState.privateInfo!.wolfTeammates!.some((t) => t.seat === 2)).toBe(true);
      expect(p2GameState.privateInfo!.wolfTeammates!.some((t) => t.seat === 1)).toBe(true);
    } else {
      // Neither player knows the other's hidden role
      if (p1GameState.privateInfo!.wolfTeammates) {
        expect(p1GameState.privateInfo!.wolfTeammates.some((t) => t.seat === 2)).toBe(false);
      }
      if (p2GameState.privateInfo!.wolfTeammates) {
        expect(p2GameState.privateInfo!.wolfTeammates.some((t) => t.seat === 1)).toBe(false);
      }
    }

    // Cross-check against authoritative engine state
    const engine = bundle.gameSessionManager.getEngine(roomCode);
    expect(engine).not.toBeNull();
    const authState = engine!.getState();
    expect(p1GameState.privateInfo!.myRole).toBe(authState.players[0].role);
    expect(p2GameState.privateInfo!.myRole).toBe(authState.players[1].role);

    // 5. Disconnect Player 2 & reconnect via room:reconnect with reconnectToken
    const p1SeesDisconnect = waitForEvent(
      socket1,
      'game:state',
      (st: ClientGameState) => st.players[1].isConnected === false
    );
    socket2.disconnect();
    const stateAfterDisconnect = await p1SeesDisconnect;
    expect(stateAfterDisconnect.players[1].isConnected).toBe(false);

    // Connect a brand-new socket for Player 2
    const socket2Reconnected = await connectClient(baseUrl);
    openSockets.push(socket2Reconnected);

    // Invalid token must be rejected
    const badReconnect = await emitWithAck(socket2Reconnected, 'room:reconnect', {
      roomCode,
      playerId: p2Session.myPlayerId,
      reconnectToken: 'invalid-token-xyz',
    });
    expect(badReconnect.ok).toBe(false);

    // Valid token restores session & filtered ClientGameState
    const p1SeesReconnect = waitForEvent(
      socket1,
      'game:state',
      (st: ClientGameState) => st.players[1].isConnected === true
    );
    const reconnectRes = await emitWithAck<ClientRoomSession & { gameState?: ClientGameState }>(
      socket2Reconnected,
      'room:reconnect',
      {
        roomCode,
        playerId: p2Session.myPlayerId,
        reconnectToken: p2Session.reconnectToken,
      }
    );

    expect(reconnectRes.ok).toBe(true);
    expect(reconnectRes.data).toBeDefined();
    expect(reconnectRes.data!.mySeat).toBe(2);
    expect(reconnectRes.data!.myPlayerId).toBe(p2Session.myPlayerId);
    expect(reconnectRes.data!.reconnectToken).toBe(p2Session.reconnectToken);
    expect(reconnectRes.data!.room.seats[1].isConnected).toBe(true);

    const restoredGameState = reconnectRes.data!.gameState;
    expect(restoredGameState).toBeDefined();
    assertStrictClientSecretIsolation(restoredGameState!, 2);
    expect(restoredGameState!.gameId).toBe(p2GameState.gameId);
    expect(restoredGameState!.privateInfo!.myRole).toBe(p2GameState.privateInfo!.myRole);
    expect(restoredGameState!.privateInfo!.myCamp).toBe(p2GameState.privateInfo!.myCamp);
    expect(restoredGameState!.players[1].isConnected).toBe(true);

    const stateAfterReconnect = await p1SeesReconnect;
    expect(stateAfterReconnect.players[1].isConnected).toBe(true);
  });
});
