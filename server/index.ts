import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express, { type Express, type Request, type Response, type NextFunction } from 'express';
import { Server, type Socket } from 'socket.io';
import { BOARD_LIST } from '../shared/boards';
import type {
  AIVoiceId,
  ClientToServerEvents,
  HostVoiceId,
  ServerToClientEvents,
  SocketAck,
} from '../shared/types';
import { getAIVoiceProfile, getHostVoiceProfile } from '../shared/voices';
import type { ActionResult, GameEngine } from './engine/GameEngine';
import { GameSessionManager } from './rooms/GameSessionManager';
import { MatchStore, matchStore as defaultMatchStore } from './rooms/MatchStore';
import { RoomManager } from './rooms/RoomManager';
import { ttsService } from './voice/TtsService';

export interface CreateAppServerOptions {
  matchStore?: MatchStore;
  disconnectGraceMs?: number;
}

export interface AppServerBundle {
  app: Express;
  httpServer: http.Server;
  io: Server<ClientToServerEvents, ServerToClientEvents>;
  roomManager: RoomManager;
  gameSessionManager: GameSessionManager;
  matchStore: MatchStore;
}

type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

/**
 * Creates and wires the Express REST API, Socket.IO multiplayer gateway,
 * RoomManager, GameSessionManager, and MatchStore.
 */
export function createAppServer(
  options: CreateAppServerOptions = {}
): AppServerBundle {
  const app = express();
  app.set('trust proxy', 1);

  const corsOrigin = process.env.CORS_ORIGIN || '*';
  app.use(cors({ origin: corsOrigin }));
  app.use(express.json());

  const httpServer = http.createServer(app);
  const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
    },
  });

  const matchStore = options.matchStore ?? defaultMatchStore;
  const roomManager = new RoomManager();
  const gameSessionManager = new GameSessionManager(io, roomManager, matchStore, {
    disconnectGraceMs: options.disconnectGraceMs,
  });

  const startTime = Date.now();

  // ---- REST Endpoints ----

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      status: 'healthy',
      uptimeSec: Math.floor((Date.now() - startTime) / 1000),
      rooms: roomManager.getRoomCount(),
      activeGames: gameSessionManager.getActiveGameCount(),
      tts: ttsService.getStatus(),
      aiMode: 'builtin-zero-cost',
      zeroCost: true,
    });
  });

  app.get('/api/boards', (_req: Request, res: Response) => {
    res.json(BOARD_LIST);
  });

  app.get('/api/rooms', (_req: Request, res: Response) => {
    res.json(roomManager.listPublicRooms());
  });

  app.get('/api/history', (_req: Request, res: Response) => {
    res.json(matchStore.listMatches(30));
  });

  app.get('/api/tts/status', (_req: Request, res: Response) => {
    res.json(ttsService.getStatus());
  });

  app.get('/api/tts/:speechId', (req: Request, res: Response) => {
    const rawId = Array.isArray(req.params.speechId)
      ? req.params.speechId[0]
      : req.params.speechId;
    const cached = ttsService.getCachedAudio(String(rawId ?? ''));
    if (!cached) {
      res.status(404).json({ error: '找不到語音音檔或已過期' });
      return;
    }
    res.setHeader('Content-Type', cached.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(cached.buffer);
  });

  app.post('/api/tts/preview', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        voiceId?: AIVoiceId;
        text?: string;
        taiwanOnly?: boolean;
        rateMultiplier?: number;
      };
      const profile = getAIVoiceProfile(body.voiceId ?? 'voice_1');
      const text = (body.text ?? profile.sampleText).trim() || profile.sampleText;
      const previewId = `preview-${profile.id}-${Date.now()}`;
      const result = await ttsService.synthesizeSpeech(previewId, text, profile, {
        taiwanOnly: Boolean(body.taiwanOnly),
        rateMultiplier: typeof body.rateMultiplier === 'number' ? body.rateMultiplier : 1,
        timeoutMs: 4500,
      });
      res.json(result);
    } catch {
      res.json({
        speechId: 'preview-fallback',
        audioUrl: null,
        provider: 'browser-fallback',
      });
    }
  });

  app.post('/api/tts/host-preview', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as {
        hostVoiceId?: HostVoiceId;
        text?: string;
        rateMultiplier?: number;
      };
      const profile = getHostVoiceProfile(body.hostVoiceId);
      const text = (body.text ?? profile.sampleText).trim() || profile.sampleText;
      const previewId = `host-preview-${profile.id}-${Date.now()}`;
      const result = await ttsService.synthesizeHostNarration(previewId, text, profile, {
        rateMultiplier: typeof body.rateMultiplier === 'number' ? body.rateMultiplier : 1,
        timeoutMs: 4500,
      });
      res.json(result);
    } catch {
      res.json({
        speechId: 'host-preview-fallback',
        audioUrl: null,
        provider: 'browser-fallback',
      });
    }
  });

  const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
  if (fs.existsSync(distDir) && fs.existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        return next();
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // ---- Socket Helpers ----

  const broadcastRoomUpdate = (roomCode: string) => {
    const updated = roomManager.getRoomByCode(roomCode);
    if (!updated) return;
    for (const sock of roomManager.getRoomSockets(roomCode)) {
      io.to(sock.socketId).emit('room:updated', updated);
    }
  };

  const runGameAction = (
    socket: TypedSocket,
    ack: ((res: SocketAck) => void) | undefined,
    handler: (engine: GameEngine, seat: number) => ActionResult
  ) => {
    const ref = roomManager.getPlayerBySocketId(socket.id);
    if (!ref) {
      const msg = '你目前不在任何房間中';
      ack?.({ ok: false, error: msg });
      if (!ack) socket.emit('game:error', { message: msg });
      return;
    }
    const engine = gameSessionManager.getEngine(ref.roomCode);
    if (!engine) {
      const msg = '目前沒有進行中的對局';
      ack?.({ ok: false, error: msg });
      if (!ack) socket.emit('game:error', { message: msg });
      return;
    }

    const result = handler(engine, ref.seat);
    ack?.(result);
    if (!result.ok && result.error && !ack) {
      socket.emit('game:error', { message: result.error });
    }
  };

  // ---- Socket.IO Events ----

  io.on('connection', (socket: TypedSocket) => {
    socket.on('room:create', (payload, ack) => {
      try {
        const session = roomManager.createRoom({
          socketId: socket.id,
          playerName: payload.playerName,
          roomName: payload.roomName,
          isPublic: payload.isPublic,
          boardId: payload.boardId,
          rules: payload.rules,
          aiFillEnabled: payload.aiFillEnabled,
          aiSpeed: payload.aiSpeed,
          isSoloAI: payload.isSoloAI,
        });
        socket.join(session.room.roomCode);
        ack?.({ ok: true, data: session });
      } catch (err) {
        ack?.({
          ok: false,
          error: err instanceof Error ? err.message : '建立房間失敗',
        });
      }
    });

    socket.on('room:join', (payload, ack) => {
      const res = roomManager.joinRoom(payload.roomCode, socket.id, payload.playerName);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      socket.join(res.session.room.roomCode);
      ack?.({ ok: true, data: res.session });
      broadcastRoomUpdate(res.session.room.roomCode);
    });

    socket.on('room:reconnect', (payload, ack) => {
      const res = roomManager.reconnectPlayer(
        payload.roomCode,
        payload.playerId,
        payload.reconnectToken,
        socket.id
      );
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }

      const { roomCode, myPlayerId, mySeat } = {
        roomCode: res.session.room.roomCode,
        myPlayerId: res.session.myPlayerId,
        mySeat: res.session.mySeat,
      };
      socket.join(roomCode);
      gameSessionManager.handlePlayerReconnect(roomCode, mySeat);

      const gameState = gameSessionManager.getClientGameState(roomCode, myPlayerId);
      ack?.({
        ok: true,
        data: {
          ...res.session,
          ...(gameState ? { gameState } : {}),
        },
      });
      broadcastRoomUpdate(roomCode);
    });

    socket.on('room:leave', (ack) => {
      const res = roomManager.leaveRoom(socket.id);
      if (!res) {
        ack?.({ ok: true });
        return;
      }
      socket.leave(res.roomCode);

      if (res.dissolved) {
        gameSessionManager.cleanupSession(res.roomCode);
      } else if (res.updatedRoom) {
        if (res.updatedRoom.status === 'playing' && res.seat !== undefined) {
          gameSessionManager.handlePlayerDisconnect(res.roomCode, res.seat);
        }
        broadcastRoomUpdate(res.roomCode);
      }
      ack?.({ ok: true });
    });

    socket.on('room:dissolve', (ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) {
        ack?.({ ok: false, error: '你目前不在任何房間中' });
        return;
      }

      const res = roomManager.dissolveRoom(ref.roomCode, ref.playerId);
      if (!res.ok) {
        ack?.({ ok: false, error: res.error });
        return;
      }

      gameSessionManager.cleanupSession(ref.roomCode);
      for (const targetSocketId of res.socketIds ?? []) {
        io.to(targetSocketId).emit('room:dissolved', { reason: '房主已解散房間' });
        const targetSocket = io.sockets.sockets.get(targetSocketId);
        targetSocket?.leave(ref.roomCode);
      }
      ack?.({ ok: true });
    });

    socket.on('room:ready', (payload, ack) => {
      const res = roomManager.setReady(socket.id, payload.isReady);
      if (!res.ok || !res.room) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      ack?.({ ok: true });
      broadcastRoomUpdate(res.room.roomCode);
    });

    socket.on('room:updateSettings', (payload, ack) => {
      const res = roomManager.updateSettings(socket.id, payload);
      if (!res.ok || !res.room) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      ack?.({ ok: true });
      broadcastRoomUpdate(res.room.roomCode);
    });

    socket.on('room:toggleAISeat', (payload, ack) => {
      const res = roomManager.toggleAISeat(socket.id, payload.seat, payload.addAI);
      if (!res.ok || !res.room) {
        ack?.({ ok: false, error: res.error });
        return;
      }
      ack?.({ ok: true });
      broadcastRoomUpdate(res.room.roomCode);
    });

    socket.on('room:startGame', (ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) {
        ack?.({ ok: false, error: '你目前不在任何房間中' });
        return;
      }
      if (!ref.isHost) {
        ack?.({ ok: false, error: '只有房主可以開始對局' });
        return;
      }
      const res = gameSessionManager.startGame(ref.roomCode);
      ack?.(res);
    });

    socket.on('room:restartGame', (ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) {
        ack?.({ ok: false, error: '你目前不在任何房間中' });
        return;
      }
      if (!ref.isHost) {
        ack?.({ ok: false, error: '只有房主可以重新開局' });
        return;
      }
      const res = gameSessionManager.restartGame(ref.roomCode);
      ack?.(res);
    });

    socket.on('room:setFastWatch', (payload) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) return;
      gameSessionManager.setFastWatch(ref.roomCode, ref.playerId, Boolean(payload?.enabled));
    });

    socket.on('room:setAISpeed', (payload, ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) {
        ack?.({ ok: false, error: '你目前不在任何房間中' });
        return;
      }
      const res = gameSessionManager.setLiveAISpeed(
        ref.roomCode,
        ref.playerId,
        payload.aiSpeed
      );
      ack?.(res);
    });

    socket.on('room:setHostVoice', (payload, ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref) {
        ack?.({ ok: false, error: '你目前不在任何房間中' });
        return;
      }
      const res = gameSessionManager.setLiveHostVoice(
        ref.roomCode,
        ref.playerId,
        payload.hostVoiceId
      );
      ack?.(res);
    });

    // ---- Host Narration Sync Events ----

    socket.on('game:hostNarrationComplete', (payload) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref || !payload?.narrationId) return;
      gameSessionManager.handleHostNarrationComplete(
        ref.roomCode,
        ref.playerId,
        payload.narrationId
      );
    });

    socket.on('game:hostNarrationSkip', (payload, ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref || !payload?.narrationId) {
        ack?.({ ok: false, error: '無法跳過主持播報' });
        return;
      }
      const res = gameSessionManager.handleHostNarrationSkip(
        ref.roomCode,
        ref.playerId,
        payload.narrationId
      );
      ack?.(res);
    });

    // ---- AI Voice Sync Events ----

    socket.on('game:speechComplete', (payload) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref || !payload?.speechId) return;
      gameSessionManager.handleSpeechComplete(ref.roomCode, ref.playerId, payload.speechId);
    });

    socket.on('game:speechSkip', (payload, ack) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref || !payload?.speechId) {
        ack?.({ ok: false, error: '無法跳過發言' });
        return;
      }
      const res = gameSessionManager.handleSpeechSkip(
        ref.roomCode,
        ref.playerId,
        payload.speechId
      );
      ack?.(res);
    });

    socket.on('game:speechPause', (payload) => {
      const ref = roomManager.getPlayerBySocketId(socket.id);
      if (!ref || !payload?.speechId) return;
      gameSessionManager.handleSpeechPause(
        ref.roomCode,
        ref.playerId,
        payload.speechId,
        Boolean(payload.paused)
      );
    });

    // ---- Game Actions ----

    socket.on('game:thiefPick', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitThiefPick(seat, payload.chosenRole)
      );
    });

    socket.on('game:nightAction', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitNightAction(seat, payload)
      );
    });

    socket.on('game:wolfChat', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitWolfChat(seat, payload.content)
      );
    });

    socket.on('game:sheriffSignup', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitSheriffSignup(seat, payload.join)
      );
    });

    socket.on('game:sheriffWithdraw', (ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitSheriffWithdraw(seat)
      );
    });

    socket.on('game:speak', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitSpeech(seat, payload.content, payload.endTurn ?? true)
      );
    });

    socket.on('game:endSpeech', (ack) => {
      runGameAction(socket, ack, (engine, seat) => engine.endSpeech(seat));
    });

    socket.on('game:vote', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitVote(seat, payload.targetSeat)
      );
    });

    socket.on('game:deathSkill', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitDeathSkill(seat, payload)
      );
    });

    socket.on('game:whiteWolfDestruct', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitWhiteWolfDestruct(seat, payload.targetSeat)
      );
    });

    socket.on('game:knightDuel', (payload, ack) => {
      runGameAction(socket, ack, (engine, seat) =>
        engine.submitKnightDuel(seat, payload.targetSeat)
      );
    });

    socket.on('disconnect', () => {
      const res = roomManager.handleDisconnect(socket.id);
      if (!res) return;

      broadcastRoomUpdate(res.roomCode);
      if (res.status === 'playing') {
        gameSessionManager.handlePlayerDisconnect(res.roomCode, res.seat);
      }
    });
  });

  return {
    app,
    httpServer,
    io,
    roomManager,
    gameSessionManager,
    matchStore,
  };
}

// Auto-listen only when executed directly as server entry point
const isEntryModule =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntryModule) {
  const host = process.env.HOST || '0.0.0.0';
  const port = Number(process.env.PORT) || 3001;
  const { httpServer } = createAppServer();
  const server = httpServer.listen(port, host, () => {
    console.log(`[Werewolf Arena] Server listening on http://${host}:${port}`);
  });

  const shutdown = (signal: string) => {
    console.log(`[Werewolf Arena] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      console.log('[Werewolf Arena] HTTP server closed cleanly.');
      process.exit(0);
    });
    setTimeout(() => {
      console.error('[Werewolf Arena] Force exit after timeout during shutdown.');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}
