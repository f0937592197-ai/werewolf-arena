import { randomUUID } from 'node:crypto';
import type { Server } from 'socket.io';
import type {
  ActiveAISpeechInfo,
  AISpeed,
  ClientGameState,
  ClientToServerEvents,
  GameEvent,
  GamePhase,
  HostNarrationCue,
  HostVoiceId,
  RoleId,
  ServerToClientEvents,
} from '../../shared/types';
import {
  estimateSpeechDurationMs,
  getAIVoiceProfile,
  getHostVoiceProfile,
} from '../../shared/voices';
import { aiController } from '../ai/AIController';
import { GameEngine, type GameState, type InitialPlayerInput } from '../engine/GameEngine';
import { projectForAI, projectForClient } from '../engine/StateProjector';
import { HostNarrationEngine } from '../host/HostNarrationEngine';
import { ttsService } from '../voice/TtsService';
import type { MatchStore } from './MatchStore';
import type { InternalRoom, RoomManager } from './RoomManager';

const DISCONNECT_GRACE_MS = 20_000;

interface LiveGameSession {
  roomCode: string;
  engine: GameEngine;
  hostNarrationEngine: HostNarrationEngine;
  hostNarrationQueue: HostNarrationCue[];
  hostNarrationHistory: HostNarrationCue[];
  activeHostNarration: HostNarrationCue | null;
  narrationAckClients: Set<string>;
  narrationSafetyTimer: ReturnType<typeof setTimeout> | null;
  narrationPostTimer: ReturnType<typeof setTimeout> | null;
  narrationGeneration: number;
  isPumpingNarration: boolean;
  aiTimers: Set<ReturnType<typeof setTimeout>>;
  roleAssignmentTimer: ReturnType<typeof setTimeout> | null;
  disconnectTimers: Map<number, ReturnType<typeof setTimeout>>;
  takeoverSeats: Set<number>;
  fastWatchPlayers: Set<string>;
  scheduledTurnKeys: Set<string>;
  activeSpeech: ActiveAISpeechInfo | null;
  speechAckClients: Set<string>;
  speechSafetyTimer: ReturnType<typeof setTimeout> | null;
  speechPostTimer: ReturnType<typeof setTimeout> | null;
  speechPaused: boolean;
  speechRemainingSafetyMs: number;
  speechSafetyStartedAt: number;
  lastPhase: GamePhase | null;
  lastTurnKey: string | null;
  lastDeadline: number | null;
  lastNightBannerDay: number;
  lastDayBannerDay: number;
  processedEventCount: number;
  savedToStore: boolean;
  disposed: boolean;
}

export interface GameSessionManagerOptions {
  disconnectGraceMs?: number;
}

function randomInRange(min: number, max: number): number {
  return Math.floor(min + Math.random() * (max - min + 1));
}

function isNightPhase(phase: GamePhase): boolean {
  return (
    phase === 'NIGHT_START' ||
    phase === 'NIGHT_WOLF' ||
    phase === 'NIGHT_WOLF_BEAUTY' ||
    phase === 'NIGHT_SEER' ||
    phase === 'NIGHT_WITCH' ||
    phase === 'NIGHT_GUARD'
  );
}

function isSpeechPhase(phase: GamePhase): boolean {
  return (
    phase === 'SHERIFF_SPEECH' ||
    phase === 'SHERIFF_PK_SPEECH' ||
    phase === 'DAY_SPEECH' ||
    phase === 'DAY_PK_SPEECH' ||
    phase === 'LAST_WORDS'
  );
}

function isVotePhase(phase: GamePhase): boolean {
  return (
    phase === 'SHERIFF_VOTE' ||
    phase === 'SHERIFF_PK_VOTE' ||
    phase === 'DAY_VOTE' ||
    phase === 'DAY_PK_VOTE'
  );
}

function isDeathSkillPhase(phase: GamePhase): boolean {
  return (
    phase === 'NIGHT_DEATH_SKILL' ||
    phase === 'DAY_DEATH_SKILL' ||
    phase === 'SHERIFF_HANDOVER'
  );
}

/**
 * Orchestrates active GameEngine instances, AI decision timers, phase deadlines,
 * disconnect AI takeover, per-player state projection, and match persistence.
 */
export class GameSessionManager {
  private readonly sessions = new Map<string, LiveGameSession>();
  private readonly io: Server<ClientToServerEvents, ServerToClientEvents>;
  private readonly roomManager: RoomManager;
  private readonly matchStore: MatchStore;
  private readonly disconnectGraceMs: number;

  constructor(
    io: Server<ClientToServerEvents, ServerToClientEvents>,
    roomManager: RoomManager,
    matchStore: MatchStore,
    options: GameSessionManagerOptions = {}
  ) {
    this.io = io;
    this.roomManager = roomManager;
    this.matchStore = matchStore;
    this.disconnectGraceMs = options.disconnectGraceMs ?? DISCONNECT_GRACE_MS;
  }

  public startGame(rawRoomCode: string): { ok: boolean; error?: string } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const room = this.roomManager.getInternalRoom(roomCode);
    if (!room) {
      return { ok: false, error: '找不到指定房間' };
    }
    if (room.status !== 'waiting') {
      return { ok: false, error: '房間目前不在等待開局狀態' };
    }

    const unreadyHumans = room.seats.filter(
      (s) => s.playerId !== null && !s.isAI && !s.isHost && !s.isReady
    );
    if (unreadyHumans.length > 0) {
      return { ok: false, error: '尚有真人玩家未準備就緒' };
    }

    if (room.aiFillEnabled) {
      this.roomManager.fillRemainingSeatsWithAI(roomCode);
    }

    const emptySeats = room.seats.filter((s) => s.playerId === null && !s.isAI);
    if (emptySeats.length > 0) {
      return {
        ok: false,
        error: `目前僅 ${10 - emptySeats.length}/10 人，請開啟 AI 補位或等待玩家加入`,
      };
    }

    // Cleanup any stale session from an earlier run in this room
    this.cleanupSession(roomCode);

    const updatedRoom = this.roomManager.setRoomStatus(roomCode, 'playing');
    if (updatedRoom) {
      this.emitRoomUpdate(roomCode, updatedRoom);
    }

    const players: InitialPlayerInput[] = room.seats.map((seat) => ({
      id: seat.playerId!,
      seat: seat.seat,
      name: seat.name,
      avatarId: seat.avatarId,
      isAI: seat.isAI,
      voiceId: seat.voiceId,
      isConnected: seat.isConnected,
      isReady: seat.isReady,
      isHost: seat.isHost,
      reconnectToken: seat.reconnectToken,
    }));

    const engine = new GameEngine({
      gameId: randomUUID(),
      roomCode,
      boardId: room.boardId,
      rules: room.rules,
      players,
      onStateChange: (eng) => {
        this.onEngineStateChange(roomCode, eng);
      },
    });

    const hostNarrationEngine = new HostNarrationEngine({
      boardId: room.boardId,
      rules: room.rules,
    });

    const session: LiveGameSession = {
      roomCode,
      engine,
      hostNarrationEngine,
      hostNarrationQueue: [],
      hostNarrationHistory: [],
      activeHostNarration: null,
      narrationAckClients: new Set(),
      narrationSafetyTimer: null,
      narrationPostTimer: null,
      narrationGeneration: 0,
      isPumpingNarration: false,
      aiTimers: new Set(),
      roleAssignmentTimer: null,
      disconnectTimers: new Map(),
      takeoverSeats: new Set(),
      fastWatchPlayers: new Set(),
      scheduledTurnKeys: new Set(),
      activeSpeech: null,
      speechAckClients: new Set(),
      speechSafetyTimer: null,
      speechPostTimer: null,
      speechPaused: false,
      speechRemainingSafetyMs: 0,
      speechSafetyStartedAt: 0,
      lastPhase: null,
      lastTurnKey: null,
      lastDeadline: null,
      lastNightBannerDay: -1,
      lastDayBannerDay: -1,
      processedEventCount: 0,
      savedToStore: false,
      disposed: false,
    };

    this.sessions.set(roomCode, session);
    engine.startGame();

    return { ok: true };
  }

  public restartGame(rawRoomCode: string): { ok: boolean; error?: string } {
    const roomCode = rawRoomCode.trim().toUpperCase();
    this.cleanupSession(roomCode);

    const reset = this.roomManager.resetRoomForRestart(roomCode);
    if (!reset.ok || !reset.room) {
      return { ok: false, error: reset.error ?? '無法重置房間' };
    }

    if (reset.isSoloAI) {
      return this.startGame(roomCode);
    }

    this.emitRoomUpdate(roomCode, reset.room);
    return { ok: true };
  }

  public getEngine(rawRoomCode: string): GameEngine | null {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed) {
      return null;
    }
    return session.engine;
  }

  public getClientGameState(
    rawRoomCode: string,
    playerId: string | null
  ): ClientGameState | undefined {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed) {
      return undefined;
    }
    const projected = projectForClient(session.engine.getState(), playerId);
    projected.activeSpeech = session.activeSpeech ? { ...session.activeSpeech } : null;
    projected.activeHostNarration = session.activeHostNarration
      ? { ...session.activeHostNarration }
      : null;
    projected.hostNarrationHistory = session.hostNarrationHistory.map((c) => ({ ...c }));
    return projected;
  }

  public setFastWatch(rawRoomCode: string, playerId: string, enabled: boolean): void {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed) return;

    if (enabled) {
      session.fastWatchPlayers.add(playerId);
      const room = this.roomManager.getInternalRoom(session.roomCode);
      if (room && this.isFastWatchActive(room, session, session.engine.getState())) {
        if (session.activeSpeech) {
          const currentSpeechId = session.activeSpeech.speechId;
          this.finishActiveAISpeech(session, currentSpeechId);
        }
        if (this.isHostNarrationBlocking(session)) {
          this.drainHostNarrationQueueToHistory(session);
        }
      }
    } else {
      session.fastWatchPlayers.delete(playerId);
    }
  }

  public setLiveAISpeed(
    rawRoomCode: string,
    requesterPlayerId: string,
    aiSpeed: AISpeed
  ): { ok: boolean; error?: string } {
    const res = this.roomManager.setAISpeedLive(rawRoomCode, requesterPlayerId, aiSpeed);
    if (!res.ok || !res.room) {
      return { ok: false, error: res.error };
    }
    this.emitRoomUpdate(res.room.roomCode, res.room);
    return { ok: true };
  }

  public setLiveHostVoice(
    rawRoomCode: string,
    requesterPlayerId: string,
    hostVoiceId: HostVoiceId
  ): { ok: boolean; error?: string } {
    const res = this.roomManager.setHostVoice(rawRoomCode, requesterPlayerId, hostVoiceId);
    if (!res.ok || !res.room) {
      return { ok: false, error: res.error };
    }
    this.emitRoomUpdate(res.room.roomCode, res.room);
    return { ok: true };
  }

  public handleHostNarrationComplete(
    rawRoomCode: string,
    playerId: string,
    narrationId: string
  ): void {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed || !session.activeHostNarration) return;
    if (session.activeHostNarration.id !== narrationId) return;

    session.narrationAckClients.add(playerId);
    this.checkHostNarrationAckCompletion(session, narrationId);
  }

  public handleHostNarrationSkip(
    rawRoomCode: string,
    playerId: string,
    narrationId: string
  ): { ok: boolean; error?: string } {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed || !session.activeHostNarration) {
      return { ok: false, error: '目前沒有可跳過的主持播報' };
    }
    if (session.activeHostNarration.id !== narrationId) {
      return { ok: false, error: '該主持播報已切換或結束' };
    }

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const canSkip =
      !room ||
      room.isSoloAI ||
      room.hostPlayerId === playerId ||
      connectedHumans.length <= 1;

    if (!canSkip) {
      return { ok: false, error: '多人房間僅限房主可以跳過主持播報' };
    }

    this.finishActiveHostNarration(session, narrationId);
    return { ok: true };
  }

  public handleSpeechComplete(
    rawRoomCode: string,
    playerId: string,
    speechId: string
  ): void {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed || !session.activeSpeech) return;
    if (session.activeSpeech.speechId !== speechId) return;
    if (session.activeSpeech.status === 'thinking') return;

    session.speechAckClients.add(playerId);
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const allAcked =
      connectedHumans.length === 0 ||
      connectedHumans.every((id) => session.speechAckClients.has(id));

    if (!allAcked || session.speechPostTimer) return;

    this.clearSingleTimer(session.speechSafetyTimer);
    session.speechSafetyTimer = null;

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const postDelayMs = this.getPostSpeechPauseMs(room, session);

    session.speechPostTimer = setTimeout(() => {
      session.speechPostTimer = null;
      this.finishActiveAISpeech(session, speechId);
    }, postDelayMs);
  }

  public handleSpeechSkip(
    rawRoomCode: string,
    playerId: string,
    speechId: string
  ): { ok: boolean; error?: string } {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed || !session.activeSpeech) {
      return { ok: false, error: '目前沒有可跳過的 AI 語音發言' };
    }
    if (session.activeSpeech.speechId !== speechId) {
      return { ok: false, error: '該發言已切換或結束' };
    }

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const canSkip =
      !room ||
      room.isSoloAI ||
      room.hostPlayerId === playerId ||
      connectedHumans.length <= 1;

    if (!canSkip) {
      return { ok: false, error: '多人房間僅限房主可以跳過 AI 發言' };
    }

    if (session.activeSpeech.status === 'thinking') {
      return { ok: false, error: 'AI 正在生成發言內容，請稍候片刻' };
    }

    this.finishActiveAISpeech(session, speechId);
    return { ok: true };
  }

  public handleSpeechPause(
    rawRoomCode: string,
    _playerId: string,
    speechId: string,
    paused: boolean
  ): void {
    const session = this.sessions.get(rawRoomCode.trim().toUpperCase());
    if (!session || session.disposed || !session.activeSpeech) return;
    if (session.activeSpeech.speechId !== speechId) return;
    if (session.activeSpeech.status === 'thinking') return;
    if (session.speechPaused === paused) return;

    session.speechPaused = paused;
    if (paused) {
      this.clearSingleTimer(session.speechPostTimer);
      session.speechPostTimer = null;

      if (session.speechSafetyTimer) {
        const elapsed = Date.now() - session.speechSafetyStartedAt;
        session.speechRemainingSafetyMs = Math.max(
          4000,
          session.speechRemainingSafetyMs - elapsed
        );
        this.clearSingleTimer(session.speechSafetyTimer);
        session.speechSafetyTimer = null;
      }
      session.activeSpeech = {
        ...session.activeSpeech,
        status: 'paused',
      };
      this.broadcastProjectedStates(session);
    } else {
      session.activeSpeech = {
        ...session.activeSpeech,
        status: 'speaking',
      };
      const resumeSafetyMs = Math.max(6000, session.speechRemainingSafetyMs || 12000);
      this.armSpeechSafetyTimer(session, speechId, resumeSafetyMs);
      this.broadcastProjectedStates(session);
    }
  }

  public handlePlayerDisconnect(rawRoomCode: string, seatNumber: number): void {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const session = this.sessions.get(roomCode);
    if (!session || session.disposed) return;

    const state = session.engine.getState();
    const player = state.players.find((p) => p.seat === seatNumber);
    if (player) {
      player.isConnected = false;
    }

    if (state.phase === 'GAME_OVER') return;

    this.broadcastProjectedStates(session);

    if (session.activeHostNarration) {
      this.checkHostNarrationAckCompletion(session, session.activeHostNarration.id);
    }

    const existingTimer = session.disconnectTimers.get(seatNumber);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const graceTimer = setTimeout(() => {
      session.disconnectTimers.delete(seatNumber);
      if (session.disposed) return;

      const currentState = session.engine.getState();
      if (currentState.phase === 'GAME_OVER') return;

      const targetPlayer = currentState.players.find((p) => p.seat === seatNumber);
      if (!targetPlayer || targetPlayer.isConnected) return;

      session.takeoverSeats.add(seatNumber);
      this.scheduleAIForCurrentState(session, seatNumber);
    }, this.disconnectGraceMs);

    session.disconnectTimers.set(seatNumber, graceTimer);
  }

  public handlePlayerReconnect(rawRoomCode: string, seatNumber: number): void {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const session = this.sessions.get(roomCode);
    if (!session || session.disposed) return;

    const graceTimer = session.disconnectTimers.get(seatNumber);
    if (graceTimer) {
      clearTimeout(graceTimer);
      session.disconnectTimers.delete(seatNumber);
    }
    session.takeoverSeats.delete(seatNumber);

    const state = session.engine.getState();
    const player = state.players.find((p) => p.seat === seatNumber);
    if (player) {
      player.isConnected = true;
    }

    this.broadcastProjectedStates(session);
  }

  public cleanupSession(rawRoomCode: string): void {
    const roomCode = rawRoomCode.trim().toUpperCase();
    const session = this.sessions.get(roomCode);
    if (!session) return;

    session.disposed = true;
    this.clearPhaseTimers(session);
    session.hostNarrationQueue = [];
    this.clearHostNarrationSyncState(session);

    for (const timer of session.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    session.disconnectTimers.clear();

    aiController.clearGame(session.engine.getState().gameId);
    this.sessions.delete(roomCode);
  }

  public getActiveGameCount(): number {
    let count = 0;
    for (const session of this.sessions.values()) {
      if (!session.disposed && session.engine.getState().phase !== 'GAME_OVER') {
        count++;
      }
    }
    return count;
  }

  // ============================================================================
  // Core Engine State Orchestration
  // ============================================================================

  private onEngineStateChange(roomCode: string, engine: GameEngine): void {
    const session = this.sessions.get(roomCode);
    if (!session || session.disposed) return;

    const state = engine.getState();
    const turnKey = `${state.phase}:${state.day}:${state.currentSpeakerSeat ?? 'none'}:${state.pendingSkill?.seat ?? 'none'}`;
    const phaseChanged = session.lastPhase !== state.phase;
    const turnChanged = session.lastTurnKey !== turnKey;
    const deadlineChanged = session.lastDeadline !== state.phaseDeadline;

    if (phaseChanged || turnChanged || state.phase === 'GAME_OVER') {
      this.clearSpeechSyncState(session);
      this.clearPhaseTimers(session);
      session.scheduledTurnKeys.clear();
      session.lastPhase = state.phase;
      session.lastTurnKey = turnKey;
      session.lastDeadline = state.phaseDeadline;
    } else if (deadlineChanged) {
      session.lastDeadline = state.phaseDeadline;
    }

    const activeRoles = this.getEngineActiveRoles(engine, state);
    const newCues = session.hostNarrationEngine.processStateTransition(state, activeRoles);
    this.enqueueHostNarrationCues(session, state, newCues);

    // Broadcast personalized redacted views (including activeSpeech & activeHostNarration)
    this.broadcastProjectedStates(session);

    // Emit phase/event banners for major transitions
    this.emitPhaseBannersIfNeeded(session, state, phaseChanged);

    if (state.phase === 'GAME_OVER') {
      this.handleGameOver(session, state);
      return;
    }

    // Hold AI actions and role-assignment progression while blocking Host cues are speaking
    if (this.isHostNarrationBlocking(session)) {
      return;
    }

    this.resumePostHostNarrationWork(session);
  }

  private resumePostHostNarrationWork(session: LiveGameSession): void {
    if (session.disposed) return;
    const state = session.engine.getState();
    if (state.phase === 'GAME_OVER') return;

    if (state.phase === 'ROLE_ASSIGNMENT') {
      if (!session.roleAssignmentTimer) {
        const room = this.roomManager.getInternalRoom(session.roomCode);
        const delayMs = this.getRoleAssignmentDelayMs(room);
        session.roleAssignmentTimer = setTimeout(() => {
          session.roleAssignmentTimer = null;
          if (session.disposed) return;
          if (session.engine.getState().phase === 'ROLE_ASSIGNMENT') {
            session.engine.proceedFromRoleAssignment();
          }
        }, delayMs);
      }
      return;
    }

    this.scheduleAIForCurrentState(session);
  }

  private broadcastProjectedStates(session: LiveGameSession): void {
    const state = session.engine.getState();
    const sockets = this.roomManager.getRoomSockets(session.roomCode);
    for (const sock of sockets) {
      const projected = projectForClient(state, sock.playerId);
      projected.activeSpeech = session.activeSpeech ? { ...session.activeSpeech } : null;
      projected.activeHostNarration = session.activeHostNarration
        ? { ...session.activeHostNarration }
        : null;
      projected.hostNarrationHistory = session.hostNarrationHistory.map((c) => ({ ...c }));
      this.io.to(sock.socketId).emit('game:state', projected);
    }
  }

  private emitRoomUpdate(roomCode: string, roomState: ReturnType<RoomManager['toPublicRoomState']>): void {
    for (const sock of this.roomManager.getRoomSockets(roomCode)) {
      this.io.to(sock.socketId).emit('room:updated', roomState);
    }
  }

  private emitPhaseBannersIfNeeded(
    session: LiveGameSession,
    state: GameState,
    phaseChanged: boolean
  ): void {
    const newEvents = state.events.slice(session.processedEventCount);
    session.processedEventCount = state.events.length;

    const sockets = this.roomManager.getRoomSockets(session.roomCode);
    const emitBanner = (phase: GamePhase, title: string, subtitle: string) => {
      for (const sock of sockets) {
        this.io.to(sock.socketId).emit('game:phaseBanner', {
          phase,
          title,
          subtitle,
          day: state.day,
        });
      }
    };

    if (state.phase === 'GAME_OVER') {
      emitBanner(
        'GAME_OVER',
        state.winner === 'good' ? '好人陣營勝利' : '狼人陣營勝利',
        state.winReason || '對局結束'
      );
      return;
    }

    const specialBanner = this.findSpecialEventBanner(newEvents);
    if (specialBanner) {
      emitBanner(state.phase, specialBanner.title, specialBanner.subtitle);
      return;
    }

    if (isNightPhase(state.phase) && session.lastNightBannerDay !== state.day) {
      session.lastNightBannerDay = state.day;
      emitBanner(
        'NIGHT_START',
        `第 ${state.day} 夜降臨`,
        '天黑請閉眼，夜晚行動依序展開'
      );
      return;
    }

    if (
      phaseChanged &&
      state.day >= 1 &&
      session.lastDayBannerDay !== state.day &&
      (state.phase === 'SHERIFF_SIGNUP' ||
        state.phase === 'NIGHT_DEATH_SKILL' ||
        state.phase === 'LAST_WORDS' ||
        state.phase === 'SHERIFF_HANDOVER' ||
        state.phase === 'DAY_SPEECH')
    ) {
      session.lastDayBannerDay = state.day;
      const deathEvt = newEvents.find(
        (e) => e.type === 'death' || e.type === 'peaceful_night'
      );
      const subtitle =
        state.phase === 'SHERIFF_SIGNUP'
          ? '天亮了！進入首日警長競選報名階段'
          : deathEvt?.text ?? `第 ${state.day} 天白天開始`;
      emitBanner(
        state.phase === 'SHERIFF_SIGNUP' ? 'SHERIFF_SIGNUP' : 'DAY_ANNOUNCE',
        `天亮了 · 第 ${state.day} 天`,
        subtitle
      );
    }
  }

  private findSpecialEventBanner(
    newEvents: GameEvent[]
  ): { title: string; subtitle: string } | null {
    for (let i = newEvents.length - 1; i >= 0; i--) {
      const ev = newEvents[i];
      if (ev.type === 'skill') {
        if (ev.text.includes('白狼王') && ev.text.includes('自爆')) {
          return { title: '白狼王自爆', subtitle: ev.text };
        }
        if (ev.text.includes('騎士') && ev.text.includes('決鬥')) {
          return { title: '騎士決鬥', subtitle: ev.text };
        }
        if (ev.text.includes('獵人') && ev.text.includes('開槍')) {
          return { title: '獵人開槍', subtitle: ev.text };
        }
        if (ev.text.includes('黑狼王') && ev.text.includes('帶走')) {
          return { title: '黑狼王發動技能', subtitle: ev.text };
        }
      }
      if (ev.type === 'sheriff') {
        if (ev.text.includes('當選警長')) {
          return { title: '警長誕生', subtitle: ev.text };
        }
        if (ev.text.includes('警徽流失')) {
          return { title: '警徽流失', subtitle: ev.text };
        }
      }
    }
    return null;
  }

  private handleGameOver(session: LiveGameSession, state: GameState): void {
    this.clearPhaseTimers(session);
    for (const timer of session.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    session.disconnectTimers.clear();

    const updatedRoom = this.roomManager.setRoomStatus(session.roomCode, 'finished');
    if (updatedRoom) {
      this.emitRoomUpdate(session.roomCode, updatedRoom);
    }

    if (!session.savedToStore && state.gameOverSummary) {
      session.savedToStore = true;
      this.matchStore.saveMatch(state.gameOverSummary);
    }

    aiController.clearGame(state.gameId);
  }

  // ============================================================================
  // AI Decision Scheduling
  // ============================================================================

  private scheduleAIForCurrentState(
    session: LiveGameSession,
    onlySeat?: number
  ): void {
    if (session.disposed || this.isHostNarrationBlocking(session)) return;
    const state = session.engine.getState();
    const room = this.roomManager.getInternalRoom(session.roomCode);
    if (!room) return;

    if (isSpeechPhase(state.phase)) {
      const speakerSeat = session.engine.getSpeechTurnSeat();
      if (speakerSeat === null) return;
      if (onlySeat !== undefined && speakerSeat !== onlySeat) return;
      if (!this.isSeatAIControlled(session, speakerSeat)) return;
      if (
        session.activeSpeech &&
        session.activeSpeech.seat === speakerSeat &&
        session.activeSpeech.status !== 'thinking'
      ) {
        return;
      }

      this.scheduleOnce(session, state, speakerSeat, () => {
        const connectedHumans = this.getConnectedHumanPlayerIds(session);
        const fastWatch = this.isFastWatchActive(room, session, state);
        const thinkingMs = this.getAIThinkingDelayMs(room, session, state);

        if (connectedHumans.length > 0 && !fastWatch) {
          const speaker = state.players.find((p) => p.seat === speakerSeat);
          const profile = getAIVoiceProfile(speaker?.voiceId, speakerSeat);
          session.activeSpeech = {
            speechId: `thinking-${randomUUID()}`,
            seat: speakerSeat,
            playerName: speaker?.name ?? `${speakerSeat}號`,
            content: '',
            voiceId: profile.id,
            voiceLabel: profile.label,
            audioUrl: null,
            status: 'thinking',
            estimatedDurationMs: thinkingMs,
            startedAt: Date.now(),
          };
          this.broadcastProjectedStates(session);
        }

        this.scheduleAITimer(session, thinkingMs, async () => {
          await this.executeAISpeechTurn(session, state.phase, speakerSeat);
        });
      });
      return;
    }

    const pendingSeats = session.engine.getPendingSeats();
    const targetSeats = pendingSeats.filter((seat) => {
      if (onlySeat !== undefined && seat !== onlySeat) return false;
      return this.isSeatAIControlled(session, seat);
    });

    if (targetSeats.length === 0) return;

    targetSeats.forEach((seat, idx) => {
      this.scheduleOnce(session, state, seat, () => {
        const baseDelay = this.getAIDelayMs(room, session, state);
        const stagger = idx * (this.isFastWatchActive(room, session, state) ? 80 : 240);

        if (state.phase === 'NIGHT_WOLF') {
          this.scheduleAINightWolf(session, seat, baseDelay + stagger);
        } else {
          this.scheduleAITimer(session, baseDelay + stagger, () => {
            this.executeAIPendingAction(session, state.phase, seat);
          });
        }
      });
    });
  }

  private scheduleOnce(
    session: LiveGameSession,
    state: GameState,
    seat: number,
    fn: () => void
  ): void {
    const key = `${state.phase}:${state.day}:${state.currentSpeakerSeat ?? 'none'}:${seat}`;
    if (session.scheduledTurnKeys.has(key)) {
      return;
    }
    session.scheduledTurnKeys.add(key);
    fn();
  }

  private scheduleAINightWolf(
    session: LiveGameSession,
    seat: number,
    delayMs: number
  ): void {
    if (delayMs >= 700) {
      const chatDelay = Math.floor(delayMs * 0.55);
      this.scheduleAITimer(session, chatDelay, () => {
        if (session.disposed || !this.isSeatAIControlled(session, seat)) return;
        const current = session.engine.getState();
        if (current.phase !== 'NIGHT_WOLF') return;
        if (!session.engine.getPendingSeats().includes(seat)) return;

        const aiView = projectForAI(current, seat);
        const chat = aiController.chooseWolfChat(aiView);
        if (chat) {
          session.engine.submitWolfChat(seat, chat);
        }
      });
    }

    this.scheduleAITimer(session, delayMs, () => {
      this.executeAIPendingAction(session, 'NIGHT_WOLF', seat);
    });
  }

  private executeAIPendingAction(
    session: LiveGameSession,
    expectedPhase: GamePhase,
    seat: number
  ): void {
    if (session.disposed || !this.isSeatAIControlled(session, seat)) return;

    const current = session.engine.getState();
    if (current.phase !== expectedPhase) return;
    if (!session.engine.getPendingSeats().includes(seat)) return;

    const aiView = projectForAI(current, seat);

    if (expectedPhase === 'THIEF_SELECTION') {
      const chosenRole = aiController.chooseThiefRole(aiView);
      session.engine.submitThiefPick(seat, chosenRole);
      return;
    }

    if (
      expectedPhase === 'NIGHT_WOLF' ||
      expectedPhase === 'NIGHT_WOLF_BEAUTY' ||
      expectedPhase === 'NIGHT_SEER' ||
      expectedPhase === 'NIGHT_WITCH' ||
      expectedPhase === 'NIGHT_GUARD'
    ) {
      if (expectedPhase === 'NIGHT_WOLF' && current.wolfChat.every((m) => m.seat !== seat || m.day !== current.day)) {
        const chat = aiController.chooseWolfChat(aiView);
        if (chat) {
          session.engine.submitWolfChat(seat, chat);
        }
      }
      const action = aiController.chooseNightAction(aiView);
      session.engine.submitNightAction(seat, action);
      return;
    }

    if (expectedPhase === 'SHERIFF_SIGNUP') {
      const join = aiController.decideSheriffSignup(aiView);
      session.engine.submitSheriffSignup(seat, join);
      return;
    }

    if (isVotePhase(expectedPhase)) {
      const targetSeat = aiController.chooseVote(aiView);
      session.engine.submitVote(seat, targetSeat);
      return;
    }

    if (isDeathSkillPhase(expectedPhase) && current.pendingSkill?.seat === seat) {
      const skillType = current.pendingSkill.skillType;
      const targetSeat = aiController.chooseDeathSkill(aiView, skillType);
      session.engine.submitDeathSkill(seat, { skillType, targetSeat });
    }
  }

  private async executeAISpeechTurn(
    session: LiveGameSession,
    expectedPhase: GamePhase,
    speakerSeat: number
  ): Promise<void> {
    if (session.disposed || !this.isSeatAIControlled(session, speakerSeat)) return;

    const current = session.engine.getState();
    if (current.phase !== expectedPhase) return;
    if (session.engine.getSpeechTurnSeat() !== speakerSeat) return;

    const aiView = projectForAI(current, speakerSeat);

    if (
      expectedPhase === 'SHERIFF_SPEECH' ||
      expectedPhase === 'SHERIFF_PK_SPEECH' ||
      expectedPhase === 'DAY_SPEECH'
    ) {
      const specialSkill = aiController.decideSpecialDaySkill(aiView);
      if (specialSkill) {
        this.clearSpeechSyncState(session);
        if (specialSkill.type === 'white_wolf_destruct') {
          session.engine.submitWhiteWolfDestruct(speakerSeat, specialSkill.targetSeat);
          return;
        }
        if (specialSkill.type === 'knight_duel' && expectedPhase === 'DAY_SPEECH') {
          session.engine.submitKnightDuel(speakerSeat, specialSkill.targetSeat);
          return;
        }
      }
    }

    if (expectedPhase === 'SHERIFF_SPEECH' || expectedPhase === 'SHERIFF_PK_SPEECH') {
      if (aiController.decideSheriffWithdraw(aiView)) {
        this.clearSpeechSyncState(session);
        session.engine.submitSheriffWithdraw(speakerSeat);
        return;
      }
    }

    const generated = await aiController.generateSpeech(aiView);

    // Re-verify state after async speech generation (e.g. optional LLM call)
    if (session.disposed || !this.isSeatAIControlled(session, speakerSeat)) return;
    const latest = session.engine.getState();
    if (latest.phase !== expectedPhase) return;
    if (session.engine.getSpeechTurnSeat() !== speakerSeat) return;

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const fastWatch = room ? this.isFastWatchActive(room, session, latest) : false;

    if (connectedHumans.length === 0 || fastWatch) {
      this.clearSpeechSyncState(session);
      session.engine.submitSpeech(speakerSeat, generated.content, true, generated.claim);
      return;
    }

    const speakerPlayer = latest.players.find((p) => p.seat === speakerSeat);
    const profile = getAIVoiceProfile(speakerPlayer?.voiceId, speakerSeat);
    const speechId = `ai-speech-${randomUUID()}`;
    const ttsRes = await ttsService.synthesizeSpeech(speechId, generated.content, profile, {
      timeoutMs: 4200,
    });

    if (session.disposed || !this.isSeatAIControlled(session, speakerSeat)) return;
    const latestAfterTts = session.engine.getState();
    if (latestAfterTts.phase !== expectedPhase) return;
    if (session.engine.getSpeechTurnSeat() !== speakerSeat) return;

    const estimatedDurationMs = estimateSpeechDurationMs(generated.content, profile.browserRate);

    session.speechAckClients.clear();
    session.speechPaused = false;
    this.clearSingleTimer(session.speechPostTimer);
    session.speechPostTimer = null;

    session.activeSpeech = {
      speechId,
      seat: speakerSeat,
      playerName: speakerPlayer?.name ?? `${speakerSeat}號`,
      content: generated.content,
      voiceId: profile.id,
      voiceLabel: profile.label,
      audioUrl: ttsRes.audioUrl,
      status: 'speaking',
      estimatedDurationMs,
      startedAt: Date.now(),
    };

    const safetyTimeoutMs = Math.max(9000, estimatedDurationMs + 10_000);
    this.armSpeechSafetyTimer(session, speechId, safetyTimeoutMs);

    // Submit speech with endTurn=false so text appears immediately while waiting for voice completion
    session.engine.submitSpeech(speakerSeat, generated.content, false, generated.claim);
  }

  // ============================================================================
  // Helpers & Timers
  // ============================================================================

  private isSeatAIControlled(session: LiveGameSession, seatNumber: number): boolean {
    const player = session.engine.getState().players.find((p) => p.seat === seatNumber);
    if (!player) return false;
    if (player.isAI) return true;
    return !player.isConnected && session.takeoverSeats.has(seatNumber);
  }

  private isFastWatchActive(
    room: InternalRoom,
    session: LiveGameSession,
    state: GameState
  ): boolean {
    if (session.fastWatchPlayers.size === 0) return false;

    const anyAliveConnectedHuman = state.players.some(
      (p) => !p.isAI && p.isAlive && p.isConnected
    );
    if (anyAliveConnectedHuman) return false;

    return state.players.some(
      (p) => !p.isAI && !p.isAlive && session.fastWatchPlayers.has(p.id)
    );
  }

  private getAIDelayMs(
    room: InternalRoom,
    session: LiveGameSession,
    state: GameState
  ): number {
    if (this.isFastWatchActive(room, session, state)) {
      return randomInRange(250, 450);
    }
    switch (room.aiSpeed) {
      case 'fast':
        return randomInRange(450, 850);
      case 'slow':
        return randomInRange(2500, 4000);
      case 'normal':
      default:
        return randomInRange(1200, 2200);
    }
  }

  private getRoleAssignmentDelayMs(room: InternalRoom | null): number {
    if (!room) return 2800;
    switch (room.aiSpeed) {
      case 'fast':
        return 1200;
      case 'slow':
        return 4000;
      case 'normal':
      default:
        return room.isSoloAI ? 2500 : 3200;
    }
  }

  private scheduleAITimer(
    session: LiveGameSession,
    delayMs: number,
    callback: () => void | Promise<void>
  ): void {
    const timer = setTimeout(() => {
      session.aiTimers.delete(timer);
      if (session.disposed) return;
      Promise.resolve(callback()).catch((err) => {
        console.error('[GameSessionManager] AI timer error:', err);
      });
    }, delayMs);
    session.aiTimers.add(timer);
  }

  private getConnectedHumanPlayerIds(session: LiveGameSession): string[] {
    return this.roomManager
      .getRoomSockets(session.roomCode)
      .map((s) => s.playerId);
  }

  private getAIThinkingDelayMs(
    room: InternalRoom,
    session: LiveGameSession,
    state: GameState
  ): number {
    if (this.isFastWatchActive(room, session, state)) {
      return randomInRange(180, 320);
    }
    switch (room.aiSpeed) {
      case 'fast':
        return randomInRange(350, 620);
      case 'slow':
        return randomInRange(1400, 2200);
      case 'normal':
      default:
        return randomInRange(800, 1350);
    }
  }

  private getPostSpeechPauseMs(
    room: InternalRoom | null,
    session: LiveGameSession
  ): number {
    if (!room) return 500;
    if (this.isFastWatchActive(room, session, session.engine.getState())) {
      return 120;
    }
    switch (room.aiSpeed) {
      case 'fast':
        return 260;
      case 'slow':
        return 950;
      case 'normal':
      default:
        return 550;
    }
  }

  private armSpeechSafetyTimer(
    session: LiveGameSession,
    speechId: string,
    waitMs: number
  ): void {
    this.clearSingleTimer(session.speechSafetyTimer);
    session.speechRemainingSafetyMs = waitMs;
    session.speechSafetyStartedAt = Date.now();
    session.speechSafetyTimer = setTimeout(() => {
      session.speechSafetyTimer = null;
      this.finishActiveAISpeech(session, speechId);
    }, waitMs);
  }

  private finishActiveAISpeech(session: LiveGameSession, speechId: string): void {
    if (session.disposed || !session.activeSpeech) return;
    if (session.activeSpeech.speechId !== speechId) return;

    const targetSeat = session.activeSpeech.seat;
    this.clearSpeechSyncState(session);

    const state = session.engine.getState();
    if (!isSpeechPhase(state.phase)) return;
    if (session.engine.getSpeechTurnSeat() !== targetSeat) return;

    session.engine.endSpeech(targetSeat);
  }

  private clearSpeechSyncState(session: LiveGameSession): void {
    session.activeSpeech = null;
    session.speechAckClients.clear();
    session.speechPaused = false;
    session.speechRemainingSafetyMs = 0;
    this.clearSingleTimer(session.speechSafetyTimer);
    session.speechSafetyTimer = null;
    this.clearSingleTimer(session.speechPostTimer);
    session.speechPostTimer = null;
  }

  private clearPhaseTimers(session: LiveGameSession): void {
    this.clearSingleTimer(session.roleAssignmentTimer);
    session.roleAssignmentTimer = null;

    this.clearSpeechSyncState(session);

    for (const timer of session.aiTimers) {
      clearTimeout(timer);
    }
    session.aiTimers.clear();
  }

  private clearSingleTimer(timer: ReturnType<typeof setTimeout> | null): void {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }

  // ============================================================================
  // Host Narration Queue & Audio Sync
  // ============================================================================

  private getEngineActiveRoles(engine: GameEngine, state: GameState): RoleId[] {
    if (typeof engine.getActiveRoleIds === 'function') {
      return engine.getActiveRoleIds();
    }
    return Array.from(new Set(state.players.map((p) => p.role)));
  }

  private isHostNarrationBlocking(session: LiveGameSession): boolean {
    return (
      session.isPumpingNarration ||
      session.activeHostNarration !== null ||
      session.hostNarrationQueue.length > 0
    );
  }

  private enqueueHostNarrationCues(
    session: LiveGameSession,
    state: GameState,
    cues: HostNarrationCue[]
  ): void {
    if (cues.length === 0) return;

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const fastWatch = room ? this.isFastWatchActive(room, session, state) : false;

    if (connectedHumans.length === 0 || fastWatch) {
      if (state.phase === 'GAME_OVER') {
        session.hostNarrationQueue = [];
        this.clearHostNarrationSyncState(session);
      }
      for (const cue of cues) {
        session.hostNarrationHistory.push({ ...cue });
      }
      return;
    }

    if (state.phase === 'GAME_OVER') {
      // Flush any remaining unplayed pre-end cues and play only GAME_ENDED
      session.hostNarrationQueue = [];
      this.clearHostNarrationSyncState(session);
      const endCues = cues.filter((c) => c.eventType === 'GAME_ENDED');
      if (endCues.length > 0) {
        session.hostNarrationQueue.push(...endCues);
      }
    } else {
      session.hostNarrationQueue.push(...cues);
    }

    void this.pumpHostNarrationQueue(session);
  }

  private async pumpHostNarrationQueue(session: LiveGameSession): Promise<void> {
    if (
      session.disposed ||
      session.isPumpingNarration ||
      session.activeHostNarration !== null ||
      session.hostNarrationQueue.length === 0
    ) {
      return;
    }

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const state = session.engine.getState();
    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const fastWatch = room ? this.isFastWatchActive(room, session, state) : false;

    if (connectedHumans.length === 0 || fastWatch) {
      this.drainHostNarrationQueueToHistory(session);
      return;
    }

    session.isPumpingNarration = true;
    const gen = session.narrationGeneration;
    const nextCue = session.hostNarrationQueue.shift()!;
    const hostProfile = getHostVoiceProfile(room?.hostVoiceId);

    let audioUrl: string | null = null;
    try {
      const ttsRes = await ttsService.synthesizeHostNarration(
        nextCue.id,
        nextCue.text,
        hostProfile,
        { timeoutMs: 4200 }
      );
      audioUrl = ttsRes.audioUrl;
    } catch {
      audioUrl = null;
    }

    if (session.disposed || session.narrationGeneration !== gen) {
      return;
    }

    const latestRoom = this.roomManager.getInternalRoom(session.roomCode);
    const latestState = session.engine.getState();
    const latestHumans = this.getConnectedHumanPlayerIds(session);
    const latestFastWatch = latestRoom
      ? this.isFastWatchActive(latestRoom, session, latestState)
      : false;

    if (latestHumans.length === 0 || latestFastWatch) {
      session.isPumpingNarration = false;
      session.hostNarrationHistory.push({ ...nextCue, audioUrl });
      this.drainHostNarrationQueueToHistory(session);
      return;
    }

    const estimatedDurationMs = estimateSpeechDurationMs(
      nextCue.text,
      hostProfile.browserRate
    );
    const cueToPlay: HostNarrationCue = {
      ...nextCue,
      audioUrl,
      estimatedDurationMs,
    };

    session.narrationAckClients.clear();
    this.clearSingleTimer(session.narrationPostTimer);
    session.narrationPostTimer = null;
    session.activeHostNarration = cueToPlay;
    session.hostNarrationHistory.push({ ...cueToPlay });
    session.isPumpingNarration = false;

    this.armHostNarrationSafetyTimer(session, cueToPlay.id, estimatedDurationMs + 8000);
    this.broadcastProjectedStates(session);
  }

  private checkHostNarrationAckCompletion(
    session: LiveGameSession,
    narrationId: string
  ): void {
    if (session.disposed || !session.activeHostNarration) return;
    if (session.activeHostNarration.id !== narrationId) return;

    const connectedHumans = this.getConnectedHumanPlayerIds(session);
    const allAcked =
      connectedHumans.length === 0 ||
      connectedHumans.every((id) => session.narrationAckClients.has(id));

    if (!allAcked || session.narrationPostTimer) return;

    this.clearSingleTimer(session.narrationSafetyTimer);
    session.narrationSafetyTimer = null;

    const room = this.roomManager.getInternalRoom(session.roomCode);
    const postDelayMs = room?.aiSpeed === 'fast' ? 140 : room?.aiSpeed === 'slow' ? 350 : 220;

    session.narrationPostTimer = setTimeout(() => {
      session.narrationPostTimer = null;
      this.finishActiveHostNarration(session, narrationId);
    }, postDelayMs);
  }

  private finishActiveHostNarration(
    session: LiveGameSession,
    narrationId: string
  ): void {
    if (session.disposed || !session.activeHostNarration) return;
    if (session.activeHostNarration.id !== narrationId) return;

    session.activeHostNarration = null;
    session.narrationAckClients.clear();
    this.clearSingleTimer(session.narrationSafetyTimer);
    session.narrationSafetyTimer = null;
    this.clearSingleTimer(session.narrationPostTimer);
    session.narrationPostTimer = null;

    if (session.hostNarrationQueue.length > 0) {
      this.broadcastProjectedStates(session);
      void this.pumpHostNarrationQueue(session);
      return;
    }

    this.broadcastProjectedStates(session);
    this.resumePostHostNarrationWork(session);
  }

  private drainHostNarrationQueueToHistory(session: LiveGameSession): void {
    const active = session.activeHostNarration;
    this.clearHostNarrationSyncState(session);

    if (active && !session.hostNarrationHistory.some((c) => c.id === active.id)) {
      session.hostNarrationHistory.push({ ...active });
    }
    while (session.hostNarrationQueue.length > 0) {
      const queued = session.hostNarrationQueue.shift()!;
      session.hostNarrationHistory.push({ ...queued });
    }

    this.broadcastProjectedStates(session);
    this.resumePostHostNarrationWork(session);
  }

  private armHostNarrationSafetyTimer(
    session: LiveGameSession,
    narrationId: string,
    waitMs: number
  ): void {
    this.clearSingleTimer(session.narrationSafetyTimer);
    session.narrationSafetyTimer = setTimeout(() => {
      session.narrationSafetyTimer = null;
      this.finishActiveHostNarration(session, narrationId);
    }, waitMs);
  }

  private clearHostNarrationSyncState(session: LiveGameSession): void {
    session.narrationGeneration += 1;
    session.isPumpingNarration = false;
    session.activeHostNarration = null;
    session.narrationAckClients.clear();
    this.clearSingleTimer(session.narrationSafetyTimer);
    session.narrationSafetyTimer = null;
    this.clearSingleTimer(session.narrationPostTimer);
    session.narrationPostTimer = null;
  }
}
