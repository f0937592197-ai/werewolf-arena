import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type {
  AIVoiceId,
  ClientGameState,
  ClientRoomSession,
  ClientToServerEvents,
  HostVoiceId,
  ServerToClientEvents,
  SocketAck,
} from '../shared/types';
import {
  AI_VOICE_IDS,
  AI_VOICE_LIST,
  AI_VOICE_PROFILES,
  HOST_VOICE_LIST,
  HOST_VOICE_PROFILES,
  estimateSpeechDurationMs,
  getAIVoiceProfile,
  getHostVoiceProfile,
} from '../shared/voices';
import { createAppServer, type AppServerBundle } from '../server/index';
import { ttsService } from '../server/voice/TtsService';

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
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`waitFor timed out after ${timeoutMs}ms`);
}

describe('AI & Host Voice Profiles & TTS Service', () => {
  it('defines 10 distinct neutral AI voice profiles and 4 Host voice profiles', () => {
    const expectedIds: AIVoiceId[] = [
      'voice_1',
      'voice_2',
      'voice_3',
      'voice_4',
      'voice_5',
      'voice_6',
      'voice_7',
      'voice_8',
      'voice_9',
      'voice_10',
    ];
    expect(AI_VOICE_IDS).toEqual(expectedIds);
    expect(AI_VOICE_LIST).toHaveLength(10);

    const combos = new Set<string>();
    for (const id of expectedIds) {
      const p = AI_VOICE_PROFILES[id];
      expect(p).toBeDefined();
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.neuralVoice).toContain('Neural');
      expect(p.taiwanVoice).toContain('zh-TW-');
      expect(p.browserRate).toBeGreaterThanOrEqual(0.8);
      expect(p.browserRate).toBeLessThanOrEqual(1.25);
      expect(p.browserPitch).toBeGreaterThanOrEqual(0.75);
      expect(p.browserPitch).toBeLessThanOrEqual(1.3);
      combos.add(`${p.neuralVoice}|${p.neuralRate}|${p.neuralPitch}|${p.browserPitch}`);
    }
    expect(combos.size).toBe(10);

    const hostIds: HostVoiceId[] = [
      'host_classic_taiwan',
      'host_narrator_female',
      'host_narrator_male',
      'host_dramatic_male',
    ];
    expect(HOST_VOICE_LIST).toHaveLength(4);
    for (const hostId of hostIds) {
      const hp = getHostVoiceProfile(hostId);
      expect(hp.id).toBe(hostId);
      expect(hp.neuralVoice).toContain('Neural');
      expect(hp.taiwanVoice).toContain('zh-TW-');
      expect(HOST_VOICE_PROFILES[hostId]).toBeDefined();
    }
  });

  it('applies per-seat variation and estimates realistic speech durations', () => {
    const seat2 = getAIVoiceProfile('voice_1', 2);
    const seat5 = getAIVoiceProfile('voice_1', 5);
    expect(`${seat2.browserRate}|${seat2.browserPitch}`).not.toBe(
      `${seat5.browserRate}|${seat5.browserPitch}`
    );

    const shortMs = estimateSpeechDurationMs('我過麥。', 1);
    const longMs = estimateSpeechDurationMs(
      '第一點，昨天夜裡平安夜代表女巫可能開了解藥，或者是守衛精準守中了刀口。',
      1
    );
    expect(longMs).toBeGreaterThan(shortMs);
  });

  it('synthesizes AI speech & Host narration or gracefully falls back without throwing', async () => {
    const status = ttsService.getStatus();
    expect(status.aiVoices).toHaveLength(10);
    expect(status.hostVoices).toHaveLength(4);

    const result = await ttsService.synthesizeSpeech(
      'test-voice-sync-1',
      '大家好，我是一號玩家，這輪我先表水。',
      AI_VOICE_PROFILES.voice_1,
      { timeoutMs: 3000 }
    );
    expect(result.speechId).toBe('test-voice-sync-1');
    expect(['openai', 'edge-neural', 'macos-say', 'browser-fallback']).toContain(
      result.provider
    );
    if (result.audioUrl) {
      const cached = ttsService.getCachedAudio('test-voice-sync-1');
      expect(cached).not.toBeNull();
      expect(cached!.buffer.length).toBeGreaterThan(0);
    }

    const hostResult = await ttsService.synthesizeHostNarration(
      'test-host-sync-1',
      '天黑了，請所有玩家閉眼。狼人請睜眼。',
      HOST_VOICE_PROFILES.host_classic_taiwan,
      { timeoutMs: 3000 }
    );
    expect(hostResult.speechId).toBe('test-host-sync-1');
    expect(['openai', 'edge-neural', 'macos-say', 'browser-fallback']).toContain(
      hostResult.provider
    );
  }, 15000);
});

describe('AI Voice Speech-to-Turn Socket Synchronization', () => {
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

  it('holds the turn on the speaking AI until speechComplete / speechSkip is received', async () => {
    const client: ClientSock = ioClient(baseUrl, { transports: ['websocket'] });
    await new Promise<void>((resolve, reject) => {
      client.once('connect', () => resolve());
      client.once('connect_error', reject);
    });

    let latestState: ClientGameState | null = null;
    const ackedNarrations = new Set<string>();
    const getLatestState = (): ClientGameState | null => latestState;
    client.on('game:state', (st) => {
      latestState = st;
      // Acknowledge Host narration cues cleanly so the match advances to DAY_SPEECH promptly
      if (st.activeHostNarration && !ackedNarrations.has(st.activeHostNarration.id)) {
        ackedNarrations.add(st.activeHostNarration.id);
        client.emit('game:hostNarrationComplete', { narrationId: st.activeHostNarration.id });
      }
    });

    const session = await emitAck<ClientRoomSession>((ack) =>
      client.emit(
        'room:create',
        {
          playerName: '語音測試員',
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

    // Wait for engine to reach ROLE_ASSIGNMENT or NIGHT_WOLF
    await waitFor(() => latestState, (s) => s.phase !== 'WAITING');

    const engine = bundle.gameSessionManager.getEngine(session.room.roomCode)!;
    if (engine.getState().phase === 'ROLE_ASSIGNMENT') {
      engine.proceedFromRoleAssignment();
    }

    // Complete human Night 1 / Death Skill actions until DAY_SPEECH or LAST_WORDS is reached
    const phaseLoopStart = Date.now();
    while (Date.now() - phaseLoopStart < 12000) {
      const st = getLatestState();
      if (!st) {
        await new Promise((r) => setTimeout(r, 50));
        continue;
      }
      if (st.phase === 'DAY_SPEECH' || st.phase === 'LAST_WORDS') break;

      const myRole = st.privateInfo?.myRole;
      const mySeat = st.privateInfo?.mySeat ?? 1;
      const otherAlive = st.players.find((p) => p.isAlive && p.seat !== mySeat)?.seat ?? 2;

      if (st.phase === 'NIGHT_WOLF' && st.privateInfo?.myCamp === 'wolf' && !st.myNightActionSubmitted) {
        await emitAck((ack) =>
          client.emit('game:nightAction', { actionType: 'wolf_kill', targetSeat: otherAlive }, ack)
        );
      } else if (st.phase === 'NIGHT_SEER' && myRole === 'seer' && !st.myNightActionSubmitted) {
        await emitAck((ack) =>
          client.emit('game:nightAction', { actionType: 'seer_check', targetSeat: otherAlive }, ack)
        );
      } else if (st.phase === 'NIGHT_WITCH' && myRole === 'witch' && !st.myNightActionSubmitted) {
        await emitAck((ack) =>
          client.emit('game:nightAction', { actionType: 'witch_action', witchUseAntidote: false }, ack)
        );
      } else if (st.phase === 'NIGHT_GUARD' && myRole === 'guard' && !st.myNightActionSubmitted) {
        await emitAck((ack) =>
          client.emit('game:nightAction', { actionType: 'guard_protect', targetSeat: null }, ack)
        );
      } else if (st.phase === 'NIGHT_DEATH_SKILL' && st.privateInfo?.canUseSkill) {
        await emitAck((ack) =>
          client.emit(
            'game:deathSkill',
            { skillType: st.privateInfo!.canUseSkill!.skillType, targetSeat: null },
            ack
          )
        );
      } else {
        await new Promise((r) => setTimeout(r, 80));
      }
    }

    // Wait until an AI speaker begins actively speaking (or skip human speaker if first)
    let speakingState = await waitFor(
      () => latestState,
      (s) =>
        (s.phase === 'DAY_SPEECH' || s.phase === 'LAST_WORDS') &&
        s.currentSpeakerSeat !== null &&
        (s.currentSpeakerSeat === s.privateInfo?.mySeat ||
          s.activeSpeech?.status === 'speaking'),
      15000
    );

    if (speakingState.currentSpeakerSeat === speakingState.privateInfo?.mySeat) {
      await emitAck((ack) =>
        client.emit('game:speak', { content: '我先過麥聽大家發言。', endTurn: true }, ack)
      );
      speakingState = await waitFor(
        () => latestState,
        (s) =>
          (s.phase === 'DAY_SPEECH' || s.phase === 'LAST_WORDS') &&
          s.activeSpeech?.status === 'speaking',
        15000
      );
    }

    const firstSpeech = speakingState.activeSpeech!;
    expect(firstSpeech.status).toBe('speaking');
    expect(firstSpeech.voiceId).toMatch(/^voice_\d+$/);
    expect(firstSpeech.content.length).toBeGreaterThan(0);
    expect(speakingState.speeches.some((sp) => sp.content === firstSpeech.content)).toBe(true);
    const heldSpeakerSeat = firstSpeech.seat;
    expect(speakingState.currentSpeakerSeat).toBe(heldSpeakerSeat);

    // Ensure the turn does NOT advance before voice completion/skip
    await new Promise((r) => setTimeout(r, 450));
    expect(latestState!.currentSpeakerSeat).toBe(heldSpeakerSeat);
    expect(latestState!.activeSpeech?.speechId).toBe(firstSpeech.speechId);

    // Test Pause -> Resume synchronization
    client.emit('game:speechPause', { speechId: firstSpeech.speechId, paused: true });
    const pausedState = await waitFor(
      () => latestState,
      (s) => s.activeSpeech?.status === 'paused',
      5000
    );
    expect(pausedState.activeSpeech?.speechId).toBe(firstSpeech.speechId);

    client.emit('game:speechPause', { speechId: firstSpeech.speechId, paused: false });
    const resumedState = await waitFor(
      () => latestState,
      (s) => s.activeSpeech?.status === 'speaking',
      5000
    );
    expect(resumedState.activeSpeech?.speechId).toBe(firstSpeech.speechId);

    // Test Skip reliably advances to the next speaker or phase
    await emitAck((ack) =>
      client.emit('game:speechSkip', { speechId: firstSpeech.speechId }, ack)
    );

    const advancedState = await waitFor(
      () => latestState,
      (s) =>
        s.currentSpeakerSeat !== heldSpeakerSeat ||
        (s.phase !== 'DAY_SPEECH' && s.phase !== 'LAST_WORDS'),
      5000
    );
    expect(advancedState.activeSpeech?.speechId).not.toBe(firstSpeech.speechId);

    // Verify /api/tts/status & /api/tts/host-preview REST endpoints
    const ttsRes = await fetch(`${baseUrl}/api/tts/status`);
    expect(ttsRes.status).toBe(200);
    const ttsJson = (await ttsRes.json()) as { aiVoices: unknown[]; hostVoices: unknown[] };
    expect(ttsJson.aiVoices).toHaveLength(10);
    expect(ttsJson.hostVoices).toHaveLength(4);

    const hostPreviewRes = await fetch(`${baseUrl}/api/tts/host-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hostVoiceId: 'host_narrator_female' }),
    });
    expect(hostPreviewRes.status).toBe(200);
    const hostPreviewJson = (await hostPreviewRes.json()) as { speechId: string; provider: string };
    expect(hostPreviewJson.speechId).toBeTruthy();

    client.disconnect();
    bundle.gameSessionManager.cleanupSession(session.room.roomCode);
  }, 45000);
});
