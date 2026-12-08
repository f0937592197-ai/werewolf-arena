import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import { BOARDS } from '../shared/boards';
import type {
  BoardId,
  ClientGameState,
  ClientRoomSession,
  ClientToServerEvents,
  HostNarrationCue,
  RoleId,
  ServerToClientEvents,
  SocketAck,
} from '../shared/types';
import { AI_VOICE_IDS } from '../shared/voices';
import { createAppServer, type AppServerBundle } from '../server/index';
import { GameEngine, type InitialPlayerInput } from '../server/engine/GameEngine';
import { projectForClient } from '../server/engine/StateProjector';
import {
  HostNarrationEngine,
  getNightNarrationSequence,
  type HostNarrationStateSnapshot,
} from '../server/host/HostNarrationEngine';

type ClientSock = Socket<ServerToClientEvents, ClientToServerEvents>;

function emitAck<T = void>(fn: (ack: (res: SocketAck<T>) => void) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    fn((res) => {
      if (res?.ok) {
        resolve(res.data as T);
      } else {
        reject(new Error(res?.error || 'Socket ack failed'));
      }
    });
  });
}

async function waitFor<T>(
  getter: () => T | null | undefined,
  predicate: (val: T) => boolean,
  timeoutMs = 15000
): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const val = getter();
    if (val !== null && val !== undefined && predicate(val)) {
      return val;
    }
    await new Promise((r) => setTimeout(r, 35));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

function makePlayers(count = 10): InitialPlayerInput[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: `host_test_${idx + 1}`,
    seat: idx + 1,
    name: `測試玩家${idx + 1}`,
    avatarId: (idx % 10) + 1,
    isAI: true,
    voiceId: AI_VOICE_IDS[idx % AI_VOICE_IDS.length],
    isConnected: true,
    isReady: true,
    isHost: idx === 0,
  }));
}

function makeSnapshot(
  boardId: BoardId,
  overrides: Partial<HostNarrationStateSnapshot> = {}
): HostNarrationStateSnapshot {
  return {
    boardId,
    rules: { ...BOARDS[boardId].defaultRules },
    phase: 'ROLE_ASSIGNMENT',
    day: 0,
    currentSpeakerSeat: null,
    sheriffSeat: null,
    events: [],
    voteHistory: [],
    winner: null,
    ...overrides,
  };
}

function assertStrictCueSequence(cues: HostNarrationCue[]): void {
  const ids = new Set<string>();
  for (let i = 0; i < cues.length; i++) {
    expect(cues[i].seq).toBe(i + 1);
    expect(ids.has(cues[i].id)).toBe(false);
    ids.add(cues[i].id);
    expect(cues[i].text.trim().length).toBeGreaterThan(0);
    expect(cues[i].estimatedDurationMs).toBeGreaterThan(0);
  }
}

describe('HostNarrationEngine across all 4 Boards & Extensible Role Registry', () => {
  it('classic_guard narrates Wolf -> Seer -> Witch -> Guard and NEVER calls Wolf Beauty or Thief', () => {
    const board = BOARDS.classic_guard;
    const hostEngine = new HostNarrationEngine({
      boardId: 'classic_guard',
      rules: board.defaultRules,
    });

    const nightSeq = hostEngine.getNightRoleSequence().map((r) => r.roleKey);
    expect(nightSeq).toEqual(['werewolf', 'seer', 'witch', 'guard']);
    expect(hostEngine.isRoleActiveInMatch('wolf_beauty')).toBe(false);
    expect(hostEngine.isRoleActiveInMatch('thief')).toBe(false);

    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'ROLE_ASSIGNMENT', day: 0 }));
    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'NIGHT_WOLF', day: 1 }));
    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'NIGHT_WOLF_BEAUTY', day: 1 }));
    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'NIGHT_SEER', day: 1 }));
    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'NIGHT_WITCH', day: 1 }));
    hostEngine.processStateTransition(makeSnapshot('classic_guard', { phase: 'NIGHT_GUARD', day: 1 }));
    hostEngine.processStateTransition(
      makeSnapshot('classic_guard', {
        phase: 'DAY_SPEECH',
        day: 1,
        currentSpeakerSeat: 1,
        events: [
          {
            id: 'ev-peace',
            day: 1,
            phase: 'DAY_ANNOUNCE',
            type: 'peaceful_night',
            text: '昨晚是個平安夜',
            timestamp: Date.now(),
            isPublic: true,
          },
        ],
      })
    );

    const cues = hostEngine.getEmittedCues();
    assertStrictCueSequence(cues);

    const startedNightRoles = cues
      .filter((c) => c.eventType === 'ROLE_ACTION_STARTED')
      .map((c) => c.roleId);
    expect(startedNightRoles).toEqual(['werewolf', 'seer', 'witch', 'guard']);

    const completedNightRoles = cues
      .filter((c) => c.eventType === 'ROLE_ACTION_COMPLETED')
      .map((c) => c.roleId);
    expect(completedNightRoles).toEqual(['werewolf', 'seer', 'witch', 'guard']);

    expect(cues.some((c) => c.roleId === 'wolf_beauty' || c.text.includes('狼美人'))).toBe(false);
    expect(cues.some((c) => c.roleId === 'thief' || c.text.includes('盜賊'))).toBe(false);
    expect(cues.some((c) => c.eventType === 'DAWN_STARTED')).toBe(true);
    expect(cues.some((c) => c.eventType === 'DEATHS_REVEALED')).toBe(true);
  });

  it('yule_thief_sheriff narrates Thief selection and NEVER calls a Thief-buried role (seer or idiot) in subsequent nights', () => {
    // 1. Simulate Thief burying Seer on snapshot + explicit activeRoles
    const hostEngine = new HostNarrationEngine({
      boardId: 'yule_thief_sheriff',
      rules: BOARDS.yule_thief_sheriff.defaultRules,
    });

    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', { phase: 'ROLE_ASSIGNMENT', day: 0 })
    );
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', { phase: 'THIEF_SELECTION', day: 0 })
    );

    // Thief chooses 'werewolf' and buries 'seer'
    const activeRolesAfterBurial: RoleId[] = [
      'werewolf',
      'black_wolf_king',
      'witch',
      'hunter',
      'idiot',
      'villager',
    ];
    const buriedSeerPlayers = [
      { seat: 1, role: 'werewolf' as RoleId, isAlive: true },
      { seat: 2, role: 'black_wolf_king' as RoleId, isAlive: true },
      { seat: 3, role: 'werewolf' as RoleId, isAlive: true },
      { seat: 4, role: 'witch' as RoleId, isAlive: true },
      { seat: 5, role: 'hunter' as RoleId, isAlive: true },
      { seat: 6, role: 'idiot' as RoleId, isAlive: true },
      { seat: 7, role: 'villager' as RoleId, isAlive: true },
      { seat: 8, role: 'villager' as RoleId, isAlive: true },
      { seat: 9, role: 'villager' as RoleId, isAlive: true },
      { seat: 10, role: 'villager' as RoleId, isAlive: true },
    ];

    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'NIGHT_WOLF',
        day: 1,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );
    // Even if a NIGHT_SEER snapshot were passed, buried Seer must NEVER be called
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'NIGHT_SEER',
        day: 1,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'NIGHT_WITCH',
        day: 1,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'DAY_SPEECH',
        day: 1,
        currentSpeakerSeat: 1,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );
    // Night 2 must also never call buried Seer
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'NIGHT_WOLF',
        day: 2,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );
    hostEngine.processStateTransition(
      makeSnapshot('yule_thief_sheriff', {
        phase: 'NIGHT_SEER',
        day: 2,
        players: buriedSeerPlayers,
        thiefBuriedRole: 'seer',
      }),
      activeRolesAfterBurial
    );

    expect(hostEngine.isRoleActiveInMatch('seer')).toBe(false);
    expect(hostEngine.getNightRoleSequence().map((r) => r.roleKey)).toEqual(['werewolf', 'witch']);

    const cues = hostEngine.getEmittedCues();
    assertStrictCueSequence(cues);
    expect(cues.some((c) => c.eventType === 'THIEF_STARTED')).toBe(true);
    expect(cues.some((c) => c.eventType === 'THIEF_COMPLETED')).toBe(true);
    expect(cues.some((c) => c.roleId === 'seer' || c.text.includes('預言家'))).toBe(false);

    // 2. Real GameEngine verification: run until Thief buries 'idiot' (or 'seer') and check getActiveRoleIds()
    let verifiedEngineBurial = false;
    for (let attempt = 0; attempt < 80; attempt++) {
      const ge = new GameEngine({
        gameId: `thief-burial-${attempt}`,
        roomCode: 'THB001',
        boardId: 'yule_thief_sheriff',
        rules: { thiefMustPickWolf: true },
        players: makePlayers(),
      });
      ge.startGame();
      ge.proceedFromRoleAssignment();
      const st = ge.getState();
      const thiefSeat = st.thiefInfo!.thiefSeat;
      const [opt0, opt1] = st.thiefInfo!.options;
      if (opt0 === 'idiot' || opt1 === 'idiot' || opt0 === 'seer' || opt1 === 'seer') {
        const chosen =
          opt0 === 'idiot' || opt0 === 'seer'
            ? opt1
            : opt0;
        const pickRes = ge.submitThiefPick(thiefSeat, chosen);
        if (pickRes.ok) {
          const buried = ge.getBuriedThiefRole()!;
          const active = ge.getActiveRoleIds();
          expect(active).not.toContain(buried);
          expect(active).not.toContain('thief');

          const engHost = new HostNarrationEngine({
            boardId: 'yule_thief_sheriff',
            rules: ge.getState().rules,
            activeRoles: active,
          });
          expect(engHost.isRoleActiveInMatch(buried)).toBe(false);
          verifiedEngineBurial = true;
          break;
        }
      }
    }
    expect(verifiedEngineBurial).toBe(true);
  });

  it('supports white_wolf_king and advanced_knight_mix boards including special skill cues', () => {
    const wwkHost = new HostNarrationEngine({
      boardId: 'white_wolf_king',
      rules: BOARDS.white_wolf_king.defaultRules,
    });
    expect(wwkHost.getNightRoleSequence().map((r) => r.roleKey)).toEqual([
      'werewolf',
      'seer',
      'witch',
      'guard',
    ]);
    const wwkCues = wwkHost.processStateTransition(
      makeSnapshot('white_wolf_king', {
        phase: 'NIGHT_START',
        day: 2,
        events: [
          {
            id: 'ev-wwk',
            day: 1,
            phase: 'DAY_SPEECH',
            type: 'skill',
            text: '白狼王 2號翻牌自爆，帶走 4號！',
            involvedSeats: [2, 4],
            timestamp: Date.now(),
            isPublic: true,
          },
        ],
      })
    );
    expect(wwkCues.some((c) => c.eventType === 'SPECIAL_SKILL_TRIGGERED' && c.roleId === 'white_wolf_king')).toBe(
      true
    );

    const knightHost = new HostNarrationEngine({
      boardId: 'advanced_knight_mix',
      rules: BOARDS.advanced_knight_mix.defaultRules,
    });
    expect(knightHost.getNightRoleSequence().map((r) => r.roleKey)).toEqual([
      'werewolf',
      'wolf_beauty',
      'seer',
      'witch',
      'guard',
    ]);
    const knightCues = knightHost.processStateTransition(
      makeSnapshot('advanced_knight_mix', {
        phase: 'NIGHT_START',
        day: 2,
        events: [
          {
            id: 'ev-knight',
            day: 1,
            phase: 'DAY_SPEECH',
            type: 'skill',
            text: '騎士 7號翻牌決鬥 1號，狼人中劍出局！',
            involvedSeats: [7, 1],
            timestamp: Date.now(),
            isPublic: true,
          },
        ],
      })
    );
    expect(
      knightCues.some((c) => c.eventType === 'SPECIAL_SKILL_TRIGGERED' && c.roleId === 'knight')
    ).toBe(true);
  });

  it('supports extensible custom role registry (mechanical_wolf, psychic, and dynamic roles) and never leaks Witch victim publicly', () => {
    const seq = getNightNarrationSequence(
      ['werewolf', 'mechanical_wolf', 'seer', 'psychic', 'witch', 'guard'],
      BOARDS.classic_guard.defaultRules
    );
    expect(seq.map((d) => d.roleKey)).toEqual([
      'werewolf',
      'mechanical_wolf',
      'seer',
      'psychic',
      'witch',
      'guard',
    ]);

    const hostEngine = new HostNarrationEngine({
      boardId: 'classic_guard',
      rules: BOARDS.classic_guard.defaultRules,
      activeRoles: ['werewolf', 'mechanical_wolf', 'seer', 'psychic', 'witch', 'guard', 'dream_catcher'],
    });
    hostEngine.registerRoleNarration({
      roleKey: 'dream_catcher',
      displayName: '攝夢人',
      nightOrder: 45,
      openText: '攝夢人請睜眼，請選擇今晚要攝夢的玩家。',
      closeText: '攝夢人請閉眼。',
    });

    const updatedSeq = hostEngine.getNightRoleSequence().map((d) => d.roleKey);
    expect(updatedSeq).toEqual([
      'werewolf',
      'mechanical_wolf',
      'seer',
      'psychic',
      'witch',
      'dream_catcher',
      'guard',
    ]);

    const mechStart = hostEngine.emitCustomNightRoleCue('start', 'mechanical_wolf', 1);
    const mechDone = hostEngine.emitCustomNightRoleCue('complete', 'mechanical_wolf', 1);
    const psychicStart = hostEngine.emitCustomNightRoleCue('start', 'psychic', 1);
    const dreamStart = hostEngine.emitCustomNightRoleCue('start', 'dream_catcher', 1);
    expect(mechStart?.text).toContain('機械狼');
    expect(mechDone?.eventType).toBe('ROLE_ACTION_COMPLETED');
    expect(psychicStart?.text).toContain('通靈師');
    expect(dreamStart?.text).toContain('攝夢人');

    // Verify Witch public narration NEVER reveals tonight's wolf target seat, while privateHostCue does only for Witch
    const engine = new GameEngine({
      gameId: 'witch-secret-test',
      roomCode: 'WSEC01',
      boardId: 'classic_guard',
      players: makePlayers(),
    });
    engine.startGame();
    engine.proceedFromRoleAssignment();
    for (const wolfSeat of engine.getPendingSeats()) {
      const nonWolf = engine.getState().players.find((p) => p.camp === 'good')!.seat;
      engine.submitNightAction(wolfSeat, { actionType: 'wolf_kill', targetSeat: nonWolf });
    }
    const seerSeat = engine.getPendingSeats()[0];
    const targetForSeer = engine.getState().players.find((p) => p.seat !== seerSeat)!.seat;
    engine.submitNightAction(seerSeat, { actionType: 'seer_check', targetSeat: targetForSeer });

    const witchState = engine.getState();
    expect(witchState.phase).toBe('NIGHT_WITCH');
    const victimSeat = witchState.currentNightWolfTarget!;
    expect(victimSeat).toBeGreaterThanOrEqual(1);

    const witchCue = hostEngine.processStateTransition({
      boardId: witchState.boardId,
      rules: witchState.rules,
      phase: witchState.phase,
      day: witchState.day,
      players: witchState.players,
      currentSpeakerSeat: witchState.currentSpeakerSeat,
      sheriffSeat: witchState.sheriffSeat,
      events: witchState.events,
      voteHistory: witchState.voteHistory,
      winner: witchState.winner,
    });
    for (const cue of witchCue) {
      expect(cue.text).not.toMatch(new RegExp(`\\b${victimSeat}\\s*號`));
      expect(cue.text).not.toContain(`被狼人襲擊的是`);
    }

    const witchPlayer = witchState.players.find((p) => p.role === 'witch')!;
    const witchClient = projectForClient(witchState, witchPlayer.id);
    expect(witchClient.privateHostCue?.text).toContain(`${victimSeat} 號`);
    for (const p of witchState.players) {
      if (p.id !== witchPlayer.id) {
        expect(projectForClient(witchState, p.id).privateHostCue).toBeNull();
      }
    }
  });
});

describe('GameSessionManager Host Narration Queue over Real Socket.IO', () => {
  let bundle: AppServerBundle;
  let baseUrl = '';

  beforeAll(async () => {
    bundle = createAppServer();
    await new Promise<void>((resolve) => {
      bundle.httpServer.listen(0, '127.0.0.1', () => {
        const addr = bundle.httpServer.address();
        const port = typeof addr === 'object' && addr ? addr.port : 0;
        baseUrl = `http://127.0.0.1:${port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => {
      bundle.io.close(() => {
        bundle.httpServer.close(() => resolve());
      });
    });
  });

  it('streams ordered seq cues with zero duplicate ids, advances via game:hostNarrationSkip, and clears pending queue on GAME_OVER', async () => {
    const client: ClientSock = ioClient(baseUrl, { transports: ['websocket'] });
    await new Promise<void>((resolve, reject) => {
      client.once('connect', () => resolve());
      client.once('connect_error', reject);
    });

    let latestState: ClientGameState | null = null;
    const getLatestState = (): ClientGameState | null => latestState;
    const observedCues: HostNarrationCue[] = [];
    const seenIds = new Set<string>();

    client.on('game:state', (st) => {
      latestState = st;
      if (st.activeHostNarration && !seenIds.has(st.activeHostNarration.id)) {
        seenIds.add(st.activeHostNarration.id);
        observedCues.push(st.activeHostNarration);
      }
    });

    const session = await emitAck<ClientRoomSession>((ack) =>
      client.emit(
        'room:create',
        {
          playerName: '主持隊列測試員',
          isPublic: false,
          boardId: 'classic_guard',
          rules: { hasSheriff: false },
          aiFillEnabled: true,
          aiSpeed: 'fast',
          isSoloAI: true,
        },
        ack
      )
    );

    await emitAck((ack) => client.emit('room:startGame', ack));

    // 1. Wait for GAME_STARTED activeHostNarration cue
    const startedState = await waitFor(
      () => latestState,
      (s) => s.activeHostNarration?.eventType === 'GAME_STARTED',
      10000
    );
    const gameStartedCue = startedState.activeHostNarration!;
    expect(gameStartedCue.seq).toBe(1);

    // 2. Skip GAME_STARTED cue via game:hostNarrationSkip and advance engine into Night 1
    await emitAck((ack) =>
      client.emit('game:hostNarrationSkip', { narrationId: gameStartedCue.id }, ack)
    );

    const engine = bundle.gameSessionManager.getEngine(session.room.roomCode)!;
    if (engine.getState().phase === 'ROLE_ASSIGNMENT') {
      engine.proceedFromRoleAssignment();
    }

    // Wait for NIGHT_STARTED cue
    const nightStartedState = await waitFor(
      () => latestState,
      (s) => s.activeHostNarration?.eventType === 'NIGHT_STARTED',
      10000
    );
    const nightCue = nightStartedState.activeHostNarration!;
    expect(nightCue.seq).toBeGreaterThan(gameStartedCue.seq);

    // Skip NIGHT_STARTED -> advances cleanly to ROLE_ACTION_STARTED (werewolf)
    await emitAck((ack) =>
      client.emit('game:hostNarrationSkip', { narrationId: nightCue.id }, ack)
    );

    const roleStartedState = await waitFor(
      () => latestState,
      (s) => s.activeHostNarration?.eventType === 'ROLE_ACTION_STARTED',
      10000
    );
    const roleCue = roleStartedState.activeHostNarration!;
    expect(roleCue.roleId).toBe('werewolf');
    expect(roleCue.seq).toBeGreaterThan(nightCue.seq);

    // Verify strict seq ordering and zero duplicate ids across all observed cues so far
    for (let i = 1; i < observedCues.length; i++) {
      expect(observedCues[i].seq).toBeGreaterThan(observedCues[i - 1].seq);
    }
    expect(seenIds.size).toBe(observedCues.length);

    // 3. Complete Night 1 so the last alive wolf is poisoned -> transitions cleanly to GAME_OVER,
    // flushing any unplayed pre-end cues and playing only GAME_ENDED (then clearing queue on skip)
    const authState = engine.getState();
    const wolves = authState.players.filter((p) => p.camp === 'wolf');
    for (let i = 1; i < wolves.length; i++) {
      wolves[i].isAlive = false;
    }
    const lastAliveWolf = wolves[0];

    const endLoopStart = Date.now();
    while (Date.now() - endLoopStart < 15000) {
      const st = getLatestState();
      if (st?.phase === 'GAME_OVER') break;
      if (st?.activeHostNarration) {
        client.emit('game:hostNarrationSkip', { narrationId: st.activeHostNarration.id });
      }
      const curState = engine.getState();
      const curPhase = curState.phase;
      if (curPhase === 'NIGHT_WOLF') {
        for (const s of engine.getPendingSeats()) {
          engine.submitNightAction(s, { actionType: 'wolf_kill', targetSeat: null });
        }
      } else if (curPhase === 'NIGHT_SEER') {
        for (const s of engine.getPendingSeats()) {
          engine.submitNightAction(s, { actionType: 'seer_check', targetSeat: lastAliveWolf.seat });
        }
      } else if (curPhase === 'NIGHT_WITCH') {
        for (const s of engine.getPendingSeats()) {
          engine.submitNightAction(s, {
            actionType: 'witch_action',
            witchUseAntidote: false,
            witchPoisonTarget: lastAliveWolf.seat,
          });
        }
      } else if (curPhase === 'NIGHT_GUARD') {
        for (const s of engine.getPendingSeats()) {
          engine.submitNightAction(s, { actionType: 'guard_protect', targetSeat: null });
        }
      }
      await new Promise((r) => setTimeout(r, 40));
    }

    const gameOverState = await waitFor(
      () => latestState,
      (s) => s.phase === 'GAME_OVER',
      10000
    );
    expect(gameOverState.winner).toBe('good');

    const endNarrationState = await waitFor(
      () => latestState,
      (s) => s.activeHostNarration?.eventType === 'GAME_ENDED' || s.activeHostNarration === null,
      8000
    );
    if (endNarrationState.activeHostNarration) {
      expect(endNarrationState.activeHostNarration.eventType).toBe('GAME_ENDED');
      await emitAck((ack) =>
        client.emit(
          'game:hostNarrationSkip',
          { narrationId: endNarrationState.activeHostNarration!.id },
          ack
        )
      );
      const clearedState = await waitFor(
        () => latestState,
        (s) => s.activeHostNarration === null,
        5000
      );
      expect(clearedState.activeHostNarration).toBeNull();
    }

    client.disconnect();
    bundle.gameSessionManager.cleanupSession(session.room.roomCode);
  }, 30000);
});
