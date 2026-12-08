import { randomUUID } from 'node:crypto';
import { BOARDS } from '../../shared/boards';
import type {
  AISpeed,
  BoardId,
  ClientRoomSession,
  HostVoiceId,
  RoomSeat,
  RoomState,
  RoomSummary,
  RuleModules,
} from '../../shared/types';
import { HOST_VOICE_PROFILES, pickDistinctAIVoiceIds } from '../../shared/voices';
import { pickAINicknames } from '../ai/aiNames';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_HOST_VOICE_ID: HostVoiceId = 'host_classic_taiwan';

export interface InternalSeat extends RoomSeat {
  socketId: string | null;
  reconnectToken?: string;
}

export interface InternalRoom extends Omit<RoomState, 'seats'> {
  isSoloAI: boolean;
  hostVoiceId: HostVoiceId;
  seats: InternalSeat[];
}

export interface SocketPlayerRef {
  roomCode: string;
  playerId: string;
  seat: number;
  isHost: boolean;
}

export interface CreateRoomOptions {
  socketId: string;
  playerName: string;
  roomName?: string;
  isPublic: boolean;
  boardId: BoardId;
  rules?: Partial<RuleModules>;
  aiFillEnabled: boolean;
  aiSpeed?: AISpeed;
  hostVoiceId?: HostVoiceId;
  isSoloAI?: boolean;
}

function createEmptySeat(seatNumber: number): InternalSeat {
  return {
    seat: seatNumber,
    playerId: null,
    name: '空位',
    avatarId: seatNumber,
    isAI: false,
    voiceId: undefined,
    isConnected: false,
    isReady: false,
    isHost: false,
    socketId: null,
    reconnectToken: undefined,
  };
}

function sanitizePlayerName(name: string): string {
  const trimmed = name.trim().slice(0, 16);
  return trimmed.length > 0 ? trimmed : '月夜旅人';
}

/**
 * In-memory multiplayer room & seat registry for 10-player Werewolf Arena.
 */
export class RoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private readonly socketToPlayer = new Map<string, SocketPlayerRef>();

  public generateRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    throw new Error('無法產生唯一房間代碼，請稍後再試');
  }

  public createRoom(options: CreateRoomOptions): ClientRoomSession {
    // Clean up any stale waiting association for this socket
    const existingRef = this.socketToPlayer.get(options.socketId);
    if (existingRef) {
      const existingRoom = this.rooms.get(existingRef.roomCode);
      if (existingRoom && existingRoom.status !== 'playing') {
        this.leaveRoom(options.socketId);
      } else {
        this.socketToPlayer.delete(options.socketId);
      }
    }

    const board = BOARDS[options.boardId] ?? BOARDS.classic_guard;
    const boardId: BoardId = BOARDS[options.boardId] ? options.boardId : 'classic_guard';
    const isSoloAI = Boolean(options.isSoloAI);
    const creatorName = sanitizePlayerName(options.playerName);
    const roomCode = this.generateRoomCode();
    const playerId = randomUUID();
    const reconnectToken = randomUUID();
    const resolvedHostVoice: HostVoiceId =
      options.hostVoiceId && HOST_VOICE_PROFILES[options.hostVoiceId]
        ? options.hostVoiceId
        : DEFAULT_HOST_VOICE_ID;

    const seats: InternalSeat[] = [];
    for (let seatNum = 1; seatNum <= 10; seatNum++) {
      seats.push(createEmptySeat(seatNum));
    }

    seats[0] = {
      seat: 1,
      playerId,
      name: creatorName,
      avatarId: 1,
      isAI: false,
      voiceId: undefined,
      isConnected: true,
      isReady: true,
      isHost: true,
      socketId: options.socketId,
      reconnectToken,
    };

    const room: InternalRoom = {
      roomCode,
      name: (options.roomName ?? '').trim().slice(0, 32) || `${creatorName} 的狼人殺房間`,
      isPublic: isSoloAI ? false : options.isPublic,
      hostPlayerId: playerId,
      boardId,
      rules: {
        ...board.defaultRules,
        ...(options.rules ?? {}),
      },
      aiFillEnabled: isSoloAI ? true : options.aiFillEnabled,
      aiSpeed: options.aiSpeed ?? 'normal',
      hostVoiceId: resolvedHostVoice,
      status: 'waiting',
      seats,
      createdAt: Date.now(),
      isSoloAI,
    };

    if (isSoloAI) {
      this.fillEmptySeats(room);
    }

    this.rooms.set(roomCode, room);
    this.socketToPlayer.set(options.socketId, {
      roomCode,
      playerId,
      seat: 1,
      isHost: true,
    });

    return {
      room: this.toPublicRoomState(room),
      myPlayerId: playerId,
      mySeat: 1,
      reconnectToken,
    };
  }

  public joinRoom(
    rawRoomCode: string,
    socketId: string,
    playerName: string
  ): { ok: true; session: ClientRoomSession } | { ok: false; error: string } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: `找不到房間代碼 ${roomCode}` };
    }
    if (room.status !== 'waiting') {
      return { ok: false, error: '該房間目前對局進行中或已結束，無法加入' };
    }

    // If this socket is already seated in another waiting room, leave it cleanly
    const prevRef = this.socketToPlayer.get(socketId);
    if (prevRef && prevRef.roomCode !== roomCode) {
      this.leaveRoom(socketId);
    }

    // Prevent duplicate join from same socket into same room
    const alreadyInRoom = room.seats.find((s) => s.socketId === socketId && s.playerId);
    if (alreadyInRoom && alreadyInRoom.playerId && alreadyInRoom.reconnectToken) {
      return {
        ok: true,
        session: {
          room: this.toPublicRoomState(room),
          myPlayerId: alreadyInRoom.playerId,
          mySeat: alreadyInRoom.seat,
          reconnectToken: alreadyInRoom.reconnectToken,
        },
      };
    }

    // Prefer an empty seat first; otherwise replace an AI seat while waiting
    let targetSeat = room.seats.find((s) => s.playerId === null && !s.isAI);
    if (!targetSeat) {
      targetSeat = room.seats.find((s) => s.isAI);
    }
    if (!targetSeat) {
      return { ok: false, error: '房間已滿（10/10 真人玩家）' };
    }

    const cleanName = sanitizePlayerName(playerName);
    const playerId = randomUUID();
    const reconnectToken = randomUUID();

    targetSeat.playerId = playerId;
    targetSeat.name = cleanName;
    targetSeat.isAI = false;
    targetSeat.voiceId = undefined;
    targetSeat.isConnected = true;
    targetSeat.isReady = false;
    targetSeat.isHost = false;
    targetSeat.socketId = socketId;
    targetSeat.reconnectToken = reconnectToken;

    this.socketToPlayer.set(socketId, {
      roomCode,
      playerId,
      seat: targetSeat.seat,
      isHost: false,
    });

    return {
      ok: true,
      session: {
        room: this.toPublicRoomState(room),
        myPlayerId: playerId,
        mySeat: targetSeat.seat,
        reconnectToken,
      },
    };
  }

  public reconnectPlayer(
    rawRoomCode: string,
    playerId: string,
    reconnectToken: string,
    newSocketId: string
  ): { ok: true; session: ClientRoomSession } | { ok: false; error: string } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: '房間已不存在或已解散' };
    }

    const seat = room.seats.find((s) => s.playerId === playerId && !s.isAI);
    if (!seat) {
      return { ok: false, error: '在該房間中找不到你的玩家席位' };
    }
    if (!seat.reconnectToken || seat.reconnectToken !== reconnectToken) {
      return { ok: false, error: '重連憑證無效或已過期' };
    }

    if (seat.socketId && seat.socketId !== newSocketId) {
      this.socketToPlayer.delete(seat.socketId);
    }

    seat.socketId = newSocketId;
    seat.isConnected = true;

    this.socketToPlayer.set(newSocketId, {
      roomCode,
      playerId,
      seat: seat.seat,
      isHost: seat.isHost,
    });

    return {
      ok: true,
      session: {
        room: this.toPublicRoomState(room),
        myPlayerId: playerId,
        mySeat: seat.seat,
        reconnectToken: seat.reconnectToken,
      },
    };
  }

  public leaveRoom(socketId: string): {
    roomCode: string;
    dissolved: boolean;
    updatedRoom?: RoomState;
    playerId?: string;
    seat?: number;
    wasHost?: boolean;
  } | null {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) {
      return null;
    }

    this.socketToPlayer.delete(socketId);
    const room = this.rooms.get(ref.roomCode);
    if (!room) {
      return null;
    }

    const seat = room.seats.find((s) => s.playerId === ref.playerId);
    if (!seat) {
      return null;
    }

    const wasHost = seat.isHost || room.hostPlayerId === ref.playerId;

    if (room.status === 'playing') {
      seat.isConnected = false;
      seat.socketId = null;
      return {
        roomCode: room.roomCode,
        dissolved: false,
        updatedRoom: this.toPublicRoomState(room),
        playerId: ref.playerId,
        seat: seat.seat,
        wasHost,
      };
    }

    // Waiting or finished: vacate the seat
    const seatNumber = seat.seat;
    Object.assign(seat, createEmptySeat(seatNumber));

    const remainingHumans = room.seats.filter((s) => s.playerId !== null && !s.isAI);
    if (remainingHumans.length === 0) {
      this.rooms.delete(room.roomCode);
      return {
        roomCode: room.roomCode,
        dissolved: true,
        playerId: ref.playerId,
        seat: seatNumber,
        wasHost,
      };
    }

    if (wasHost) {
      const nextHost =
        remainingHumans.find((s) => s.isConnected) ?? remainingHumans[0];
      nextHost.isHost = true;
      nextHost.isReady = true;
      room.hostPlayerId = nextHost.playerId!;
      if (nextHost.socketId) {
        const hostRef = this.socketToPlayer.get(nextHost.socketId);
        if (hostRef) {
          hostRef.isHost = true;
        }
      }
    }

    return {
      roomCode: room.roomCode,
      dissolved: false,
      updatedRoom: this.toPublicRoomState(room),
      playerId: ref.playerId,
      seat: seatNumber,
      wasHost,
    };
  }

  public handleDisconnect(socketId: string): {
    roomCode: string;
    playerId: string;
    seat: number;
    status: RoomState['status'];
    updatedRoom: RoomState;
  } | null {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) {
      return null;
    }
    this.socketToPlayer.delete(socketId);

    const room = this.rooms.get(ref.roomCode);
    if (!room) {
      return null;
    }

    const seat = room.seats.find((s) => s.playerId === ref.playerId);
    if (!seat) {
      return null;
    }

    seat.isConnected = false;
    seat.socketId = null;

    return {
      roomCode: room.roomCode,
      playerId: ref.playerId,
      seat: seat.seat,
      status: room.status,
      updatedRoom: this.toPublicRoomState(room),
    };
  }

  public dissolveRoom(
    rawRoomCode: string,
    requesterPlayerId: string
  ): { ok: boolean; error?: string; socketIds?: string[] } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: '找不到指定房間' };
    }
    if (room.hostPlayerId !== requesterPlayerId) {
      return { ok: false, error: '只有房主可以解散房間' };
    }

    const socketIds: string[] = [];
    for (const seat of room.seats) {
      if (seat.socketId) {
        socketIds.push(seat.socketId);
        this.socketToPlayer.delete(seat.socketId);
      }
    }

    this.rooms.delete(roomCode);
    return { ok: true, socketIds };
  }

  public setReady(
    socketId: string,
    isReady: boolean
  ): { ok: boolean; error?: string; room?: RoomState } {
    const ctx = this.getSocketRoomContext(socketId);
    if (!ctx) {
      return { ok: false, error: '你目前不在任何房間中' };
    }
    if (ctx.room.status !== 'waiting') {
      return { ok: false, error: '遊戲進行中無法更改準備狀態' };
    }

    ctx.seat.isReady = ctx.seat.isHost ? true : Boolean(isReady);
    return { ok: true, room: this.toPublicRoomState(ctx.room) };
  }

  public updateSettings(
    socketId: string,
    payload: {
      boardId?: BoardId;
      rules?: Partial<RuleModules>;
      aiFillEnabled?: boolean;
      aiSpeed?: AISpeed;
      isPublic?: boolean;
      roomName?: string;
      hostVoiceId?: HostVoiceId;
    }
  ): { ok: boolean; error?: string; room?: RoomState } {
    const ctx = this.getSocketRoomContext(socketId);
    if (!ctx) {
      return { ok: false, error: '你目前不在任何房間中' };
    }
    if (!ctx.seat.isHost) {
      return { ok: false, error: '只有房主可以更改房間設定' };
    }
    if (ctx.room.status !== 'waiting') {
      return { ok: false, error: '僅可在等待開局時更改設定' };
    }

    if (payload.boardId && payload.boardId !== ctx.room.boardId) {
      const nextBoard = BOARDS[payload.boardId];
      if (!nextBoard) {
        return { ok: false, error: '無效的遊戲板子' };
      }
      ctx.room.boardId = payload.boardId;
      ctx.room.rules = {
        ...nextBoard.defaultRules,
        ...(payload.rules ?? {}),
      };
    } else if (payload.rules) {
      ctx.room.rules = {
        ...ctx.room.rules,
        ...payload.rules,
      };
    }

    if (payload.aiFillEnabled !== undefined) {
      ctx.room.aiFillEnabled = payload.aiFillEnabled;
    }
    if (payload.aiSpeed !== undefined) {
      ctx.room.aiSpeed = payload.aiSpeed;
    }
    if (payload.isPublic !== undefined && !ctx.room.isSoloAI) {
      ctx.room.isPublic = payload.isPublic;
    }
    if (payload.roomName !== undefined) {
      const cleanRoomName = payload.roomName.trim().slice(0, 32);
      if (cleanRoomName.length > 0) {
        ctx.room.name = cleanRoomName;
      }
    }
    if (payload.hostVoiceId !== undefined) {
      if (!HOST_VOICE_PROFILES[payload.hostVoiceId]) {
        return { ok: false, error: '無效的主持人聲線設定' };
      }
      ctx.room.hostVoiceId = payload.hostVoiceId;
    }

    return { ok: true, room: this.toPublicRoomState(ctx.room) };
  }

  public setAISpeedLive(
    rawRoomCode: string,
    requesterPlayerId: string,
    aiSpeed: AISpeed
  ): { ok: boolean; error?: string; room?: RoomState } {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return { ok: false, error: '找不到指定房間' };
    }
    if (!room.isSoloAI && room.hostPlayerId !== requesterPlayerId) {
      return { ok: false, error: '只有房主可以變更 AI 發言速度' };
    }
    room.aiSpeed = aiSpeed;
    return { ok: true, room: this.toPublicRoomState(room) };
  }

  public setHostVoice(
    rawRoomCode: string,
    requesterPlayerId: string,
    hostVoiceId: HostVoiceId
  ): { ok: boolean; error?: string; room?: RoomState } {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return { ok: false, error: '找不到指定房間' };
    }
    if (!room.isSoloAI && room.hostPlayerId !== requesterPlayerId) {
      return { ok: false, error: '只有房主可以切換主持人聲線' };
    }
    if (!HOST_VOICE_PROFILES[hostVoiceId]) {
      return { ok: false, error: '無效的主持人聲線' };
    }
    room.hostVoiceId = hostVoiceId;
    return { ok: true, room: this.toPublicRoomState(room) };
  }

  public toggleAISeat(
    socketId: string,
    seatNumber: number,
    addAI: boolean
  ): { ok: boolean; error?: string; room?: RoomState } {
    const ctx = this.getSocketRoomContext(socketId);
    if (!ctx) {
      return { ok: false, error: '你目前不在任何房間中' };
    }
    if (!ctx.seat.isHost) {
      return { ok: false, error: '只有房主可以調整 AI 席位' };
    }
    if (ctx.room.status !== 'waiting') {
      return { ok: false, error: '僅可在等待開局時調整 AI 席位' };
    }
    if (!Number.isInteger(seatNumber) || seatNumber < 1 || seatNumber > 10) {
      return { ok: false, error: '無效的座位編號（必須為 1-10）' };
    }

    const targetSeat = ctx.room.seats[seatNumber - 1];
    if (addAI) {
      if (targetSeat.playerId !== null || targetSeat.isAI) {
        return { ok: false, error: `${seatNumber} 號座位已有玩家` };
      }

      const existingNames = ctx.room.seats
        .filter((s) => s.playerId !== null)
        .map((s) => s.name);
      const [nickname] = pickAINicknames(1, existingNames);
      const usedVoices = ctx.room.seats
        .filter((s) => s.isAI && s.voiceId)
        .map((s) => s.voiceId!);
      const [voiceId] = pickDistinctAIVoiceIds(1, usedVoices);

      targetSeat.playerId = `ai_${randomUUID()}`;
      targetSeat.name = nickname;
      targetSeat.isAI = true;
      targetSeat.voiceId = voiceId;
      targetSeat.isConnected = true;
      targetSeat.isReady = true;
      targetSeat.isHost = false;
      targetSeat.socketId = null;
      targetSeat.reconnectToken = undefined;
    } else {
      if (!targetSeat.isAI) {
        return { ok: false, error: `${seatNumber} 號座位不是 AI 玩家` };
      }
      Object.assign(targetSeat, createEmptySeat(seatNumber));
    }

    return { ok: true, room: this.toPublicRoomState(ctx.room) };
  }

  public fillRemainingSeatsWithAI(rawRoomCode: string): RoomState | null {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return null;
    }
    this.fillEmptySeats(room);
    return this.toPublicRoomState(room);
  }

  public listPublicRooms(): RoomSummary[] {
    const summaries: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic || room.status === 'finished') {
        continue;
      }
      const humanCount = room.seats.filter((s) => s.playerId !== null && !s.isAI).length;
      const aiCount = room.seats.filter((s) => s.isAI).length;
      const host = room.seats.find((s) => s.playerId === room.hostPlayerId);

      summaries.push({
        roomCode: room.roomCode,
        name: room.name,
        boardId: room.boardId,
        boardName: BOARDS[room.boardId].name,
        humanCount,
        aiCount,
        maxPlayers: 10,
        status: room.status,
        aiFillEnabled: room.aiFillEnabled,
        hostName: host?.name ?? '房主',
      });
    }

    return summaries.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'waiting' ? -1 : 1;
      }
      const roomA = this.rooms.get(a.roomCode);
      const roomB = this.rooms.get(b.roomCode);
      return (roomB?.createdAt ?? 0) - (roomA?.createdAt ?? 0);
    });
  }

  public getRoomByCode(rawRoomCode: string): RoomState | null {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    return room ? this.toPublicRoomState(room) : null;
  }

  public getInternalRoom(rawRoomCode: string): InternalRoom | null {
    return this.rooms.get(rawRoomCode.trim().toUpperCase()) ?? null;
  }

  public getPlayerBySocketId(socketId: string): SocketPlayerRef | null {
    return this.socketToPlayer.get(socketId) ?? null;
  }

  public getRoomSockets(rawRoomCode: string): { playerId: string; seat: number; socketId: string }[] {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return [];
    }
    const result: { playerId: string; seat: number; socketId: string }[] = [];
    for (const seat of room.seats) {
      if (seat.playerId && !seat.isAI && seat.isConnected && seat.socketId) {
        result.push({
          playerId: seat.playerId,
          seat: seat.seat,
          socketId: seat.socketId,
        });
      }
    }
    return result;
  }

  public setRoomStatus(rawRoomCode: string, status: RoomState['status']): RoomState | null {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return null;
    }
    room.status = status;
    return this.toPublicRoomState(room);
  }

  public resetRoomForRestart(rawRoomCode: string): {
    ok: boolean;
    error?: string;
    room?: RoomState;
    isSoloAI?: boolean;
  } {
    const room = this.rooms.get(rawRoomCode.trim().toUpperCase());
    if (!room) {
      return { ok: false, error: '找不到指定房間' };
    }

    // Clear disconnected human seats when returning from a finished/playing game to lobby
    for (const seat of room.seats) {
      if (seat.playerId && !seat.isAI && !seat.isConnected) {
        Object.assign(seat, createEmptySeat(seat.seat));
      } else if (seat.playerId && !seat.isAI) {
        seat.isReady = seat.isHost ? true : false;
      }
    }

    const remainingHumans = room.seats.filter((s) => s.playerId !== null && !s.isAI);
    if (remainingHumans.length === 0) {
      this.rooms.delete(room.roomCode);
      return { ok: false, error: '房間內已無連線玩家，房間已關閉' };
    }

    if (!remainingHumans.some((s) => s.playerId === room.hostPlayerId)) {
      const nextHost = remainingHumans[0];
      nextHost.isHost = true;
      nextHost.isReady = true;
      room.hostPlayerId = nextHost.playerId!;
      if (nextHost.socketId) {
        const ref = this.socketToPlayer.get(nextHost.socketId);
        if (ref) ref.isHost = true;
      }
    }

    room.status = 'waiting';
    return {
      ok: true,
      room: this.toPublicRoomState(room),
      isSoloAI: room.isSoloAI,
    };
  }

  public getRoomCount(): number {
    return this.rooms.size;
  }

  public toPublicRoomState(room: InternalRoom): RoomState {
    return {
      roomCode: room.roomCode,
      name: room.name,
      isPublic: room.isPublic,
      hostPlayerId: room.hostPlayerId,
      boardId: room.boardId,
      rules: { ...room.rules },
      aiFillEnabled: room.aiFillEnabled,
      aiSpeed: room.aiSpeed,
      hostVoiceId: room.hostVoiceId,
      status: room.status,
      seats: room.seats.map((s) => ({
        seat: s.seat,
        playerId: s.playerId,
        name: s.name,
        avatarId: s.avatarId,
        isAI: s.isAI,
        voiceId: s.voiceId,
        isConnected: s.isConnected,
        isReady: s.isReady,
        isHost: s.isHost,
      })),
      createdAt: room.createdAt,
    };
  }

  private getSocketRoomContext(
    socketId: string
  ): { room: InternalRoom; seat: InternalSeat; ref: SocketPlayerRef } | null {
    const ref = this.socketToPlayer.get(socketId);
    if (!ref) return null;
    const room = this.rooms.get(ref.roomCode);
    if (!room) return null;
    const seat = room.seats.find((s) => s.playerId === ref.playerId);
    if (!seat) return null;
    return { room, seat, ref };
  }

  private fillEmptySeats(room: InternalRoom): void {
    const emptySeats = room.seats.filter((s) => s.playerId === null && !s.isAI);
    if (emptySeats.length === 0) return;

    const existingNames = room.seats
      .filter((s) => s.playerId !== null)
      .map((s) => s.name);
    const nicknames = pickAINicknames(emptySeats.length, existingNames);
    const usedVoices = room.seats
      .filter((s) => s.isAI && s.voiceId)
      .map((s) => s.voiceId!);
    const voiceIds = pickDistinctAIVoiceIds(emptySeats.length, usedVoices);

    emptySeats.forEach((seat, idx) => {
      seat.playerId = `ai_${randomUUID()}`;
      seat.name = nicknames[idx];
      seat.isAI = true;
      seat.voiceId = voiceIds[idx];
      seat.isConnected = true;
      seat.isReady = true;
      seat.isHost = false;
      seat.socketId = null;
      seat.reconnectToken = undefined;
    });
  }
}
