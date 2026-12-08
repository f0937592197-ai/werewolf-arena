import React, { useEffect, useRef, useState } from 'react';
import type {
  AISpeed,
  BoardConfig,
  BoardId,
  ClientGameState,
  RoleId,
  RoomState,
  RuleModules,
} from '@shared/types';
import { getBoardConfig } from '@shared/boards';
import { socketClient, type ConnectionStatus } from '@/services/socketClient';
import { soundEngine } from '@/audio/soundEngine';
import { voicePlayer, type VoicePlaybackState } from '@/audio/voicePlayer';
import {
  loadVoiceSettings,
  saveVoiceSettings,
  type VoiceSettings,
} from '@/audio/voiceSettings';
import {
  loadHostSettings,
  saveHostSettings,
  type HostVoiceSettings,
} from '@/audio/hostSettings';
import {
  hostVoicePlayer,
  type HostPlaybackState,
} from '@/audio/hostVoiceQueue';
import { BackgroundScene } from '@/components/BackgroundScene';
import { Navbar } from '@/components/Navbar';
import { HomeLobby } from '@/components/HomeLobby';
import { BoardLobby } from '@/components/BoardLobby';
import { RoleCodex } from '@/components/RoleCodex';
import { MultiplayerLobby } from '@/components/MultiplayerLobby';
import { RoomWaiting } from '@/components/RoomWaiting';
import { GameArena } from '@/components/GameArena';
import { RoleRevealModal } from '@/components/RoleRevealModal';
import { PhaseOverlay, type PhaseBannerData } from '@/components/PhaseOverlay';
import { GameResultModal } from '@/components/GameResultModal';
import { MatchHistoryView } from '@/components/MatchHistoryView';
import { SettingsModal } from '@/components/SettingsModal';

type AppView =
  | 'home'
  | 'boardLobby'
  | 'codex'
  | 'multiplayerLobby'
  | 'roomWaiting'
  | 'arena'
  | 'history';

const PLAYER_NAME_KEY = 'werewolf_arena_player_name';
const AI_SPEED_KEY = 'werewolf_arena_ai_speed';

export function App() {
  const [view, setView] = useState<AppView>('home');
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(() =>
    socketClient.getStatus()
  );

  // Persistent User Preferences
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem(PLAYER_NAME_KEY) || '月夜旅人';
    } catch {
      return '月夜旅人';
    }
  });
  const [defaultAISpeed, setDefaultAISpeed] = useState<AISpeed>(() => {
    try {
      const saved = localStorage.getItem(AI_SPEED_KEY) as AISpeed | null;
      return saved === 'fast' || saved === 'normal' || saved === 'slow' ? saved : 'normal';
    } catch {
      return 'normal';
    }
  });
  const [isMuted, setIsMuted] = useState<boolean>(() => soundEngine.isMuted);
  const [volume, setVolume] = useState<number>(() => soundEngine.volume);
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>(() => loadVoiceSettings());
  const [voicePlayback, setVoicePlayback] = useState<VoicePlaybackState>(() =>
    voicePlayer.getState()
  );
  const [hostSettings, setHostSettings] = useState<HostVoiceSettings>(() => loadHostSettings());
  const [hostPlayback, setHostPlayback] = useState<HostPlaybackState>(() =>
    hostVoicePlayer.getState()
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Navigation context helpers
  const [boardLobbyInitialId, setBoardLobbyInitialId] = useState<BoardId>('yule_thief_sheriff');
  const [multiplayerPreset, setMultiplayerPreset] = useState<{
    boardId: BoardId;
    rules?: RuleModules;
  } | null>(null);
  const [codexHighlightRoles, setCodexHighlightRoles] = useState<RoleId[] | undefined>(undefined);

  // Active Room & Game State
  const [room, setRoom] = useState<RoomState | null>(null);
  const [myPlayerId, setMyPlayerId] = useState<string>('');
  const [mySeat, setMySeat] = useState<number>(1);
  const [gameState, setGameState] = useState<ClientGameState | null>(null);

  // Modals & Overlays
  const [roleModalOpen, setRoleModalOpen] = useState(false);
  const [phaseBanner, setPhaseBanner] = useState<PhaseBannerData | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const revealedGameIdRef = useRef<string | null>(null);
  const lastPhaseRef = useRef<string | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const voiceSettingsRef = useRef<VoiceSettings>(voiceSettings);
  voiceSettingsRef.current = voiceSettings;
  const hostSettingsRef = useRef<HostVoiceSettings>(hostSettings);
  hostSettingsRef.current = hostSettings;

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4200);
  };

  const handleChangeVoiceSettings = (next: VoiceSettings) => {
    setVoiceSettings(next);
    voiceSettingsRef.current = next;
    saveVoiceSettings(next);
    voicePlayer.updateLiveSettings(next);
  };

  const handleChangeHostSettings = (next: HostVoiceSettings) => {
    const prevEnabled = hostSettingsRef.current.enabled;
    const prevVoiceId = hostSettingsRef.current.hostVoiceId;
    setHostSettings(next);
    hostSettingsRef.current = next;
    saveHostSettings(next);
    hostVoicePlayer.updateLiveSettings(next);
    if (prevEnabled && !next.enabled) {
      const currentStatus = hostVoicePlayer.getState().status;
      if (
        currentStatus === 'playing' ||
        currentStatus === 'loading' ||
        currentStatus === 'waiting_manual' ||
        currentStatus === 'autoplay_blocked'
      ) {
        hostVoicePlayer.stop();
        const active = gameState?.activeHostNarration;
        if (active) {
          socketClient.emitHostNarrationComplete(active.id);
        }
      }
    }
    if (next.hostVoiceId !== prevVoiceId && room && (room.hostPlayerId === myPlayerId || !room.isPublic)) {
      socketClient.setHostVoice(next.hostVoiceId).catch(() => undefined);
    }
  };

  // Persist nickname & AI speed
  const handleChangePlayerName = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem(PLAYER_NAME_KEY, name);
    } catch {
      // ignore
    }
  };

  const handleChangeDefaultAISpeed = (spd: AISpeed) => {
    setDefaultAISpeed(spd);
    try {
      localStorage.setItem(AI_SPEED_KEY, spd);
    } catch {
      // ignore
    }
    if (room && (room.hostPlayerId === myPlayerId || !room.isPublic)) {
      socketClient.setLiveAISpeed(spd).catch(() => undefined);
    }
  };

  const handleToggleMute = () => {
    const next = soundEngine.toggleMute();
    setIsMuted(next);
    if (!next) {
      soundEngine.playClick();
    }
  };

  const handleChangeVolume = (val: number) => {
    soundEngine.setVolume(val);
    setVolume(val);
  };

  // Subscribe to VoicePlayer & HostVoicePlayer playback states
  useEffect(() => {
    const unsubVoice = voicePlayer.subscribe(setVoicePlayback);
    const unsubHost = hostVoicePlayer.subscribe(setHostPlayback);
    return () => {
      unsubVoice();
      unsubHost();
      voicePlayer.stop();
      hostVoicePlayer.stop();
    };
  }, []);

  // Synchronize active Host narration playback with server game state
  useEffect(() => {
    if (view !== 'arena' || !gameState || gameState.phase === 'GAME_OVER') {
      hostVoicePlayer.stop();
      return;
    }

    const activeCue = gameState.activeHostNarration;
    if (!activeCue) {
      return;
    }

    hostVoicePlayer.enqueueAndPlay(activeCue, hostSettingsRef.current, (completedId) => {
      socketClient.emitHostNarrationComplete(completedId);
    });
  }, [view, gameState?.phase, gameState?.activeHostNarration?.id]);

  // Synchronize active AI speech playback with server game state
  useEffect(() => {
    if (view !== 'arena' || !gameState || gameState.phase === 'GAME_OVER') {
      voicePlayer.stop();
      return;
    }

    const activeSpeech = gameState.activeSpeech;
    if (!activeSpeech || activeSpeech.status === 'thinking') {
      voicePlayer.stop();
      return;
    }

    if (activeSpeech.status === 'speaking') {
      if (voicePlayer.getState().speechId === activeSpeech.speechId && voicePlayer.getState().status === 'paused') {
        voicePlayer.resume();
      } else {
        voicePlayer.play(activeSpeech, voiceSettingsRef.current, (completedSpeechId) => {
          socketClient.emitSpeechComplete(completedSpeechId);
        });
      }
      return;
    }

    if (activeSpeech.status === 'paused') {
      if (voicePlayer.getState().status === 'playing') {
        voicePlayer.pause();
      }
    }
  }, [
    view,
    gameState?.phase,
    gameState?.activeSpeech?.speechId,
    gameState?.activeSpeech?.status,
  ]);

  // Socket Listeners & Auto-Reconnect
  useEffect(() => {
    const unsubStatus = socketClient.subscribeStatus(setConnectionStatus);
    const socket = socketClient.getSocket();

    const handleRoomUpdated = (nextRoom: RoomState) => {
      setRoom(nextRoom);
      if (nextRoom.status === 'waiting') {
        setGameState(null);
        setView('roomWaiting');
      }
    };

    const handleRoomDissolved = ({ reason }: { reason: string }) => {
      voicePlayer.stop();
      hostVoicePlayer.reset();
      socketClient.clearSession();
      setRoom(null);
      setGameState(null);
      setRoleModalOpen(false);
      setView('home');
      showToast(reason || '房間已解散');
    };

    const handleGameState = (nextState: ClientGameState) => {
      setGameState(nextState);
      setView('arena');

      // Audio cues on phase transitions
      if (lastPhaseRef.current !== nextState.phase) {
        lastPhaseRef.current = nextState.phase;
        if (nextState.phase === 'NIGHT_START') {
          soundEngine.playNightFall();
        } else if (nextState.phase === 'DAY_ANNOUNCE' || nextState.phase === 'SHERIFF_SIGNUP') {
          soundEngine.playDawn();
        } else if (nextState.phase === 'GAME_OVER' && nextState.winner) {
          const myCamp = nextState.privateInfo?.myCamp;
          if (!myCamp || myCamp === nextState.winner) {
            soundEngine.playVictory();
          } else {
            soundEngine.playDefeat();
          }
        }
      }

      // Open Role Reveal once per gameId or whenever Thief selection is waiting on me
      if (nextState.privateInfo) {
        if (
          nextState.phase === 'THIEF_SELECTION' &&
          nextState.privateInfo.thiefOptions &&
          nextState.privateInfo.thiefOptions.length === 2
        ) {
          setRoleModalOpen(true);
        } else if (
          revealedGameIdRef.current !== nextState.gameId &&
          nextState.phase !== 'THIEF_SELECTION'
        ) {
          revealedGameIdRef.current = nextState.gameId;
          setRoleModalOpen(true);
        }
      }
    };

    const handlePhaseBanner = (payload: Omit<PhaseBannerData, 'id'>) => {
      const id = `${Date.now()}-${Math.random()}`;
      setPhaseBanner({ ...payload, id });
      if (bannerTimerRef.current) {
        window.clearTimeout(bannerTimerRef.current);
      }
      bannerTimerRef.current = window.setTimeout(() => {
        setPhaseBanner(null);
      }, 1700);

      // Specific sound accents
      if (payload.title.includes('警長誕生') || payload.title.includes('警徽')) {
        soundEngine.playSheriffFanfare();
      } else if (payload.title.includes('獵人') || payload.title.includes('黑狼王') || payload.title.includes('決鬥')) {
        soundEngine.playGunshot();
      } else if (payload.title.includes('自爆')) {
        soundEngine.playWolfKill();
      }
    };

    const handleGameError = ({ message }: { message: string }) => {
      showToast(message);
    };

    socket.on('room:updated', handleRoomUpdated);
    socket.on('room:dissolved', handleRoomDissolved);
    socket.on('game:state', handleGameState);
    socket.on('game:phaseBanner', handlePhaseBanner);
    socket.on('game:error', handleGameError);

    // Try auto-reconnect if stored session exists
    const stored = socketClient.getSession();
    if (stored) {
      socketClient
        .reconnectRoom(stored)
        .then((res) => {
          setRoom(res.room);
          setMyPlayerId(res.myPlayerId);
          setMySeat(res.mySeat);
          if (res.gameState) {
            revealedGameIdRef.current = res.gameState.gameId;
            setGameState(res.gameState);
            setView('arena');
          } else {
            setView('roomWaiting');
          }
        })
        .catch(() => {
          socketClient.clearSession();
        });
    }

    return () => {
      unsubStatus();
      socket.off('room:updated', handleRoomUpdated);
      socket.off('room:dissolved', handleRoomDissolved);
      socket.off('game:state', handleGameState);
      socket.off('game:phaseBanner', handlePhaseBanner);
      socket.off('game:error', handleGameError);
    };
  }, []);

  // ---- Flow Actions ----

  const startSoloAIGame = async (
    boardId: BoardId,
    rules?: RuleModules,
    aiSpeed: AISpeed = defaultAISpeed
  ) => {
    try {
      const board = getBoardConfig(boardId);
      const session = await socketClient.createRoom({
        playerName: playerName.trim() || '月夜旅人',
        roomName: `${board.name} · 單人推演`,
        isPublic: false,
        boardId,
        rules: rules ?? board.defaultRules,
        aiFillEnabled: true,
        aiSpeed,
        isSoloAI: true,
      });
      setRoom(session.room);
      setMyPlayerId(session.myPlayerId);
      setMySeat(session.mySeat);
      revealedGameIdRef.current = null;
      hostVoicePlayer.reset();
      if (hostSettingsRef.current.hostVoiceId !== 'host_classic_taiwan') {
        await socketClient.setHostVoice(hostSettingsRef.current.hostVoiceId).catch(() => undefined);
      }
      await socketClient.startGame();
    } catch (err) {
      showToast(err instanceof Error ? err.message : '單人開局失敗');
    }
  };

  const handleCreateMultiplayerRoom = async (params: {
    roomName: string;
    isPublic: boolean;
    boardId: BoardId;
    rules?: Partial<RuleModules>;
    aiFillEnabled: boolean;
    aiSpeed: AISpeed;
  }) => {
    const session = await socketClient.createRoom({
      playerName: playerName.trim() || '月夜旅人',
      ...params,
      isSoloAI: false,
    });
    setRoom(session.room);
    setMyPlayerId(session.myPlayerId);
    setMySeat(session.mySeat);
    if (hostSettingsRef.current.hostVoiceId !== 'host_classic_taiwan') {
      socketClient.setHostVoice(hostSettingsRef.current.hostVoiceId).catch(() => undefined);
    }
    setView('roomWaiting');
  };

  const handleJoinRoom = async (roomCode: string) => {
    const session = await socketClient.joinRoom({
      roomCode,
      playerName: playerName.trim() || '月夜旅人',
    });
    setRoom(session.room);
    setMyPlayerId(session.myPlayerId);
    setMySeat(session.mySeat);
    setView('roomWaiting');
  };

  const handleLeaveOrDissolveToHome = async () => {
    voicePlayer.stop();
    hostVoicePlayer.reset();
    try {
      if (room) {
        if (room.hostPlayerId === myPlayerId && room.seats.filter((s) => s.playerId && !s.isAI).length <= 1) {
          await socketClient.dissolveRoom();
        } else {
          await socketClient.leaveRoom();
        }
      }
    } catch {
      socketClient.clearSession();
    } finally {
      setRoom(null);
      setGameState(null);
      setRoleModalOpen(false);
      revealedGameIdRef.current = null;
      setView('home');
    }
  };

  const isHost = room ? room.hostPlayerId === myPlayerId : false;
  const isSoloAI = room
    ? room.seats.filter((s) => s.playerId !== null && !s.isAI).length <= 1
    : false;
  const canSkipActiveSpeech =
    isSoloAI ||
    isHost ||
    (gameState?.players.filter((p) => !p.isAI && p.isConnected).length ?? 1) <= 1;

  const handleVoicePauseToggle = () => {
    const active = gameState?.activeSpeech;
    if (!active || active.status === 'thinking') return;
    const isCurrentlyPaused =
      active.status === 'paused' || voicePlayback.status === 'paused';
    if (isCurrentlyPaused) {
      voicePlayer.resume();
      socketClient.setSpeechPaused(active.speechId, false);
    } else {
      voicePlayer.pause();
      socketClient.setSpeechPaused(active.speechId, true);
    }
  };

  const handleVoiceSkip = () => {
    const active = gameState?.activeSpeech;
    if (!active || active.status === 'thinking') return;
    voicePlayer.skip((skippedId) => {
      socketClient.skipSpeech(skippedId).catch((err) => {
        showToast(err instanceof Error ? err.message : '跳過發言失敗');
      });
    });
  };

  const handleVoiceReplay = () => {
    const active = gameState?.activeSpeech;
    if (!active || active.status === 'thinking') return;
    voicePlayer.replay(active, voiceSettings, (completedId) => {
      socketClient.emitSpeechComplete(completedId);
    });
  };

  const handleVoiceUnlockOrPlay = () => {
    voicePlayer.unlockAndPlay();
  };

  const handleToggleVoiceEnabled = () => {
    const nextEnabled = !voiceSettings.enabled;
    handleChangeVoiceSettings({ ...voiceSettings, enabled: nextEnabled });
    if (!nextEnabled && voicePlayback.status === 'playing') {
      voicePlayer.stop();
      const active = gameState?.activeSpeech;
      if (active && active.status === 'speaking') {
        socketClient.emitSpeechComplete(active.speechId);
      }
    }
  };

  const handleHostReplayLast = () => {
    hostVoicePlayer.replayLast(hostSettingsRef.current);
  };

  const handleHostSkip = () => {
    const active = gameState?.activeHostNarration;
    hostVoicePlayer.skip((skippedId) => {
      const targetId = skippedId || active?.id;
      if (targetId) {
        socketClient.skipHostNarration(targetId).catch((err) => {
          showToast(err instanceof Error ? err.message : '跳過主持播報失敗');
        });
      }
    });
  };

  const handleHostUnlockOrPlay = () => {
    hostVoicePlayer.unlockAndPlay();
  };

  const handleToggleHostEnabled = () => {
    handleChangeHostSettings({ ...hostSettings, enabled: !hostSettings.enabled });
  };

  const handleToggleHostSubtitles = () => {
    handleChangeHostSettings({
      ...hostSettings,
      showSubtitles: !hostSettings.showSubtitles,
    });
  };

  return (
    <div className="min-h-screen flex flex-col text-slate-100 relative">
      <BackgroundScene phase={gameState?.phase} winner={gameState?.winner} />

      <Navbar
        connectionStatus={connectionStatus}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        onOpenSettings={() => setSettingsOpen(true)}
        onNavigateHome={handleLeaveOrDissolveToHome}
        onOpenCodex={() => {
          setCodexHighlightRoles(undefined);
          setView('codex');
        }}
        onOpenHistory={() => setView('history')}
        inActiveGame={view === 'arena' && gameState?.phase !== 'GAME_OVER'}
        currentView={view}
      />

      {/* Non-blocking Toast */}
      {toastMsg && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm px-4 py-3 rounded-2xl bg-rose-950/90 border border-rose-400/60 text-xs sm:text-sm text-rose-100 shadow-2xl">
          {toastMsg}
        </div>
      )}

      {/* Phase Event Banner */}
      <PhaseOverlay banner={phaseBanner} />

      {/* Main Content */}
      <main className="flex-1">
        {view === 'home' && (
          <HomeLobby
            playerName={playerName}
            onChangePlayerName={handleChangePlayerName}
            onStartSoloQuick={(boardId) => startSoloAIGame(boardId)}
            onGoMultiplayer={() => {
              setMultiplayerPreset(null);
              setView('multiplayerLobby');
            }}
            onGoBoardLobby={() => setView('boardLobby')}
            onGoCodex={() => {
              setCodexHighlightRoles(undefined);
              setView('codex');
            }}
            onGoHistory={() => setView('history')}
            onOpenSettings={() => setSettingsOpen(true)}
            onSelectBoardPreview={(board: BoardConfig) => {
              setBoardLobbyInitialId(board.id);
              setView('boardLobby');
            }}
          />
        )}

        {view === 'boardLobby' && (
          <BoardLobby
            initialBoardId={boardLobbyInitialId}
            defaultAISpeed={defaultAISpeed}
            onBack={() => setView('home')}
            onStartAIGame={(boardId, rules, spd) => startSoloAIGame(boardId, rules, spd)}
            onCreateMultiplayerWithBoard={(boardId, rules) => {
              setMultiplayerPreset({ boardId, rules });
              setView('multiplayerLobby');
            }}
            onOpenCodexForBoard={(roles) => {
              setCodexHighlightRoles(roles);
              setView('codex');
            }}
          />
        )}

        {view === 'codex' && (
          <RoleCodex
            highlightRoles={codexHighlightRoles}
            onBack={() => setView(codexHighlightRoles ? 'boardLobby' : 'home')}
          />
        )}

        {view === 'multiplayerLobby' && (
          <MultiplayerLobby
            playerName={playerName}
            initialBoardId={multiplayerPreset?.boardId}
            initialRules={multiplayerPreset?.rules}
            defaultAISpeed={defaultAISpeed}
            onBack={() => setView('home')}
            onCreateRoom={handleCreateMultiplayerRoom}
            onJoinRoom={handleJoinRoom}
          />
        )}

        {view === 'roomWaiting' && room && (
          <RoomWaiting
            room={room}
            myPlayerId={myPlayerId}
            mySeat={mySeat}
            onUpdateSettings={(payload) => socketClient.updateRoomSettings(payload)}
            onToggleAISeat={(seat, addAI) => socketClient.toggleAISeat(seat, addAI)}
            onToggleReady={(ready) => socketClient.setReady(ready)}
            onStartGame={async () => {
              revealedGameIdRef.current = null;
              hostVoicePlayer.reset();
              await socketClient.startGame();
            }}
            onLeaveRoom={handleLeaveOrDissolveToHome}
            onDissolveRoom={async () => {
              await socketClient.dissolveRoom();
              setRoom(null);
              setView('home');
            }}
          />
        )}

        {view === 'arena' && gameState && (
          <GameArena
            gameState={gameState}
            isHost={isHost}
            isSoloAI={isSoloAI}
            voiceSettings={voiceSettings}
            voicePlayback={voicePlayback}
            onVoicePauseToggle={handleVoicePauseToggle}
            onVoiceSkip={handleVoiceSkip}
            onVoiceReplay={handleVoiceReplay}
            onVoiceUnlockOrPlay={handleVoiceUnlockOrPlay}
            onToggleVoiceEnabled={handleToggleVoiceEnabled}
            onToggleShowSpeechText={() =>
              handleChangeVoiceSettings({
                ...voiceSettings,
                showSpeechText: !voiceSettings.showSpeechText,
              })
            }
            hostSettings={hostSettings}
            hostPlayback={hostPlayback}
            onHostReplayLast={handleHostReplayLast}
            onHostSkip={handleHostSkip}
            onHostUnlockOrPlay={handleHostUnlockOrPlay}
            onToggleHostEnabled={handleToggleHostEnabled}
            onToggleHostSubtitles={handleToggleHostSubtitles}
            onNightAction={(payload) => socketClient.nightAction(payload)}
            onSendWolfChat={(content) => socketClient.sendWolfChat(content)}
            onSheriffSignup={(join) => socketClient.sheriffSignup(join)}
            onSheriffWithdraw={() => socketClient.sheriffWithdraw()}
            onSpeak={(content, endTurn) => socketClient.speak(content, endTurn)}
            onEndSpeech={() => socketClient.endSpeech()}
            onVote={(targetSeat) => socketClient.vote(targetSeat)}
            onDeathSkill={(payload) => socketClient.deathSkill(payload)}
            onWhiteWolfDestruct={(targetSeat) => socketClient.whiteWolfDestruct(targetSeat)}
            onKnightDuel={(targetSeat) => socketClient.knightDuel(targetSeat)}
            onToggleFastWatch={(enabled) => socketClient.setFastWatch(enabled)}
            onOpenRoleModal={() => setRoleModalOpen(true)}
            onOpenThiefModal={() => setRoleModalOpen(true)}
          />
        )}

        {view === 'history' && <MatchHistoryView onBack={() => setView('home')} />}
      </main>

      {/* Role Reveal & Thief Selection Modal */}
      {gameState && (
        <RoleRevealModal
          isOpen={roleModalOpen}
          privateInfo={gameState.privateInfo}
          thiefMustPickWolf={gameState.rules.thiefMustPickWolf}
          isThiefPhase={gameState.phase === 'THIEF_SELECTION'}
          onThiefPick={(chosenRole) => socketClient.thiefPick(chosenRole)}
          onClose={() => setRoleModalOpen(false)}
        />
      )}

      {/* End of Game Modal */}
      {gameState?.phase === 'GAME_OVER' && gameState.gameOverSummary && (
        <GameResultModal
          summary={gameState.gameOverSummary}
          myCamp={gameState.privateInfo?.myCamp ?? null}
          isHost={isHost}
          onPlayAgain={async () => {
            revealedGameIdRef.current = null;
            hostVoicePlayer.reset();
            await socketClient.restartGame();
          }}
          onReturnLobby={handleLeaveOrDissolveToHome}
        />
      )}

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        isMuted={isMuted}
        volume={volume}
        onToggleMute={handleToggleMute}
        onChangeVolume={handleChangeVolume}
        playerName={playerName}
        onChangePlayerName={handleChangePlayerName}
        defaultAISpeed={defaultAISpeed}
        onChangeDefaultAISpeed={handleChangeDefaultAISpeed}
        voiceSettings={voiceSettings}
        onChangeVoiceSettings={handleChangeVoiceSettings}
        hostSettings={hostSettings}
        onChangeHostSettings={handleChangeHostSettings}
        hostPlayback={hostPlayback}
        activeHostNarration={gameState?.activeHostNarration}
        canSkipHostNarration={canSkipActiveSpeech}
        onHostReplayLast={handleHostReplayLast}
        onHostSkip={handleHostSkip}
        activeSpeech={gameState?.activeSpeech}
        voicePlayback={voicePlayback}
        canSkipActiveSpeech={canSkipActiveSpeech}
        onPauseToggleSpeech={handleVoicePauseToggle}
        onSkipActiveSpeech={handleVoiceSkip}
      />
    </div>
  );
}

export default App;
