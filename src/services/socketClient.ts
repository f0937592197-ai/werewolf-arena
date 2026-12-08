import { io, type Socket } from 'socket.io-client';
import type {
  AISpeed,
  BoardId,
  ClientGameState,
  ClientRoomSession,
  ClientToServerEvents,
  DeathSkillPayload,
  GameOverSummary,
  HostVoiceId,
  NightActionPayload,
  RoleId,
  RoomSummary,
  RuleModules,
  ServerToClientEvents,
  SocketAck,
} from '@shared/types';

const SESSION_KEY = 'werewolf_arena_session';

export interface StoredSession {
  roomCode: string;
  playerId: string;
  reconnectToken: string;
}

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || '/';

class SocketClientManager {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  private statusListeners = new Set<(status: ConnectionStatus) => void>();
  private currentStatus: ConnectionStatus = 'connecting';

  constructor() {
    this.socket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 20000,
    });

    this.socket.on('connect', () => {
      this.setStatus('connected');
    });

    this.socket.on('disconnect', () => {
      this.setStatus('disconnected');
    });

    this.socket.io.on('reconnect_attempt', () => {
      this.setStatus('connecting');
    });
  }

  private setStatus(status: ConnectionStatus): void {
    this.currentStatus = status;
    this.statusListeners.forEach((cb) => cb(status));
  }

  getStatus(): ConnectionStatus {
    return this.currentStatus;
  }

  subscribeStatus(cb: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.currentStatus);
    return () => {
      this.statusListeners.delete(cb);
    };
  }

  getSocket(): Socket<ServerToClientEvents, ClientToServerEvents> {
    return this.socket;
  }

  saveSession(session: StoredSession): void {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore storage errors
    }
  }

  getSession(): StoredSession | null {
    try {
      const raw = sessionStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as StoredSession;
      if (parsed.roomCode && parsed.playerId && parsed.reconnectToken) {
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  }

  clearSession(): void {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // ignore
    }
  }

  private emitWithAck<T = void>(
    fn: (ack: (res: SocketAck<T>) => void) => void
  ): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      fn((res) => {
        if (res?.ok) {
          resolve(res.data as T);
        } else {
          reject(new Error(res?.error || '伺服器無回應或操作失敗'));
        }
      });
    });
  }

  // ---- Room Actions ----

  async createRoom(payload: {
    playerName: string;
    roomName?: string;
    isPublic: boolean;
    boardId: BoardId;
    rules?: Partial<RuleModules>;
    aiFillEnabled: boolean;
    aiSpeed?: AISpeed;
    isSoloAI?: boolean;
  }): Promise<ClientRoomSession> {
    const session = await this.emitWithAck<ClientRoomSession>((ack) =>
      this.socket.emit('room:create', payload, ack)
    );
    this.saveSession({
      roomCode: session.room.roomCode,
      playerId: session.myPlayerId,
      reconnectToken: session.reconnectToken,
    });
    return session;
  }

  async joinRoom(payload: { roomCode: string; playerName: string }): Promise<ClientRoomSession> {
    const session = await this.emitWithAck<ClientRoomSession>((ack) =>
      this.socket.emit('room:join', payload, ack)
    );
    this.saveSession({
      roomCode: session.room.roomCode,
      playerId: session.myPlayerId,
      reconnectToken: session.reconnectToken,
    });
    return session;
  }

  async reconnectRoom(
    payload?: StoredSession
  ): Promise<ClientRoomSession & { gameState?: ClientGameState }> {
    const target = payload ?? this.getSession();
    if (!target) {
      throw new Error('找不到可重連的房間憑證');
    }
    const result = await this.emitWithAck<ClientRoomSession & { gameState?: ClientGameState }>(
      (ack) => this.socket.emit('room:reconnect', target, ack)
    );
    this.saveSession({
      roomCode: result.room.roomCode,
      playerId: result.myPlayerId,
      reconnectToken: result.reconnectToken,
    });
    return result;
  }

  async leaveRoom(): Promise<void> {
    try {
      await this.emitWithAck((ack) => this.socket.emit('room:leave', ack));
    } finally {
      this.clearSession();
    }
  }

  async dissolveRoom(): Promise<void> {
    try {
      await this.emitWithAck((ack) => this.socket.emit('room:dissolve', ack));
    } finally {
      this.clearSession();
    }
  }

  async setReady(isReady: boolean): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:ready', { isReady }, ack));
  }

  async updateRoomSettings(payload: {
    boardId?: BoardId;
    rules?: Partial<RuleModules>;
    aiFillEnabled?: boolean;
    aiSpeed?: AISpeed;
    isPublic?: boolean;
    roomName?: string;
  }): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:updateSettings', payload, ack));
  }

  async toggleAISeat(seat: number, addAI: boolean): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:toggleAISeat', { seat, addAI }, ack));
  }

  async startGame(): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:startGame', ack));
  }

  async restartGame(): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:restartGame', ack));
  }

  setFastWatch(enabled: boolean): void {
    this.socket.emit('room:setFastWatch', { enabled });
  }

  async setLiveAISpeed(aiSpeed: AISpeed): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:setAISpeed', { aiSpeed }, ack));
  }

  async setHostVoice(hostVoiceId: HostVoiceId): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('room:setHostVoice', { hostVoiceId }, ack));
  }

  // ---- Host Narration Sync ----

  emitHostNarrationComplete(narrationId: string): void {
    this.socket.emit('game:hostNarrationComplete', { narrationId });
  }

  async skipHostNarration(narrationId: string): Promise<void> {
    await this.emitWithAck((ack) =>
      this.socket.emit('game:hostNarrationSkip', { narrationId }, ack)
    );
  }

  // ---- AI Voice Sync ----

  emitSpeechComplete(speechId: string): void {
    this.socket.emit('game:speechComplete', { speechId });
  }

  async skipSpeech(speechId: string): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:speechSkip', { speechId }, ack));
  }

  setSpeechPaused(speechId: string, paused: boolean): void {
    this.socket.emit('game:speechPause', { speechId, paused });
  }

  // ---- Game Actions ----

  async thiefPick(chosenRole: RoleId): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:thiefPick', { chosenRole }, ack));
  }

  async nightAction(payload: NightActionPayload): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:nightAction', payload, ack));
  }

  async sendWolfChat(content: string): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:wolfChat', { content }, ack));
  }

  async sheriffSignup(join: boolean): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:sheriffSignup', { join }, ack));
  }

  async sheriffWithdraw(): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:sheriffWithdraw', ack));
  }

  async speak(content: string, endTurn = false): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:speak', { content, endTurn }, ack));
  }

  async endSpeech(): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:endSpeech', ack));
  }

  async vote(targetSeat: number | null): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:vote', { targetSeat }, ack));
  }

  async deathSkill(payload: DeathSkillPayload): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:deathSkill', payload, ack));
  }

  async whiteWolfDestruct(targetSeat: number): Promise<void> {
    await this.emitWithAck((ack) =>
      this.socket.emit('game:whiteWolfDestruct', { targetSeat }, ack)
    );
  }

  async knightDuel(targetSeat: number): Promise<void> {
    await this.emitWithAck((ack) => this.socket.emit('game:knightDuel', { targetSeat }, ack));
  }
}

export const socketClient = new SocketClientManager();

// ---- REST Fetch Helpers ----

const API_BASE = (import.meta.env.VITE_SERVER_URL || '').replace(/\/$/, '');

export async function fetchPublicRooms(): Promise<RoomSummary[]> {
  const res = await fetch(`${API_BASE}/api/rooms`);
  if (!res.ok) {
    throw new Error(`讀取公開房間失敗 (${res.status})`);
  }
  const data = (await res.json()) as RoomSummary[] | { rooms?: RoomSummary[] };
  return Array.isArray(data) ? data : (data.rooms ?? []);
}

export async function fetchMatchHistory(): Promise<GameOverSummary[]> {
  const res = await fetch(`${API_BASE}/api/history`);
  if (!res.ok) {
    throw new Error(`讀取歷史戰績失敗 (${res.status})`);
  }
  const data = (await res.json()) as GameOverSummary[] | { history?: GameOverSummary[] };
  return Array.isArray(data) ? data : (data.history ?? []);
}
