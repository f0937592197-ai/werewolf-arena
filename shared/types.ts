// ============================================================================
// Werewolf Arena｜10人凹嗚狼人殺 - Shared Types & Socket Contracts
// Single Source of Truth across Frontend, Game Engine, AI Engine & Server
// ============================================================================

export type RoleId =
  | 'werewolf'
  | 'black_wolf_king'
  | 'white_wolf_king'
  | 'wolf_beauty'
  | 'seer'
  | 'witch'
  | 'hunter'
  | 'guard'
  | 'idiot'
  | 'knight'
  | 'villager'
  | 'thief';

export type Camp = 'wolf' | 'good';

export type RoleCategory = 'wolf' | 'god' | 'villager' | 'special';

export type BoardId =
  | 'classic_guard'
  | 'yule_thief_sheriff'
  | 'white_wolf_king'
  | 'advanced_knight_mix';

export type AISpeed = 'fast' | 'normal' | 'slow';

export type VoiceEngineMode = 'auto' | 'neural' | 'browser';

export type VoiceStyleMode = 'diverse' | 'taiwan_only' | 'custom_browser';

export type AIVoiceId =
  | 'voice_1'
  | 'voice_2'
  | 'voice_3'
  | 'voice_4'
  | 'voice_5'
  | 'voice_6'
  | 'voice_7'
  | 'voice_8'
  | 'voice_9'
  | 'voice_10';

export type HostVoiceId =
  | 'host_narrator_male'
  | 'host_narrator_female'
  | 'host_dramatic_male'
  | 'host_classic_taiwan';

export type HostNarrationEventType =
  | 'GAME_STARTED'
  | 'THIEF_STARTED'
  | 'THIEF_COMPLETED'
  | 'NIGHT_STARTED'
  | 'ROLE_ACTION_STARTED'
  | 'ROLE_ACTION_COMPLETED'
  | 'DAWN_STARTED'
  | 'DEATHS_REVEALED'
  | 'SHERIFF_ELECTION_STARTED'
  | 'SHERIFF_SPEECH_STARTED'
  | 'SHERIFF_VOTE_STARTED'
  | 'SHERIFF_RESULT'
  | 'DAY_SPEECH_STARTED'
  | 'PLAYER_SPEECH_STARTED'
  | 'SPECIAL_SKILL_TRIGGERED'
  | 'VOTING_STARTED'
  | 'VOTING_COMPLETED'
  | 'PLAYER_ELIMINATED'
  | 'GAME_ENDED';

export interface HostNarrationCue {
  id: string;
  seq: number;
  eventType: HostNarrationEventType;
  day: number;
  phase: GamePhase;
  roleId?: RoleId;
  text: string;
  audioUrl: string | null;
  estimatedDurationMs: number;
  blocking: boolean;
  createdAt: number;
}

export interface PrivateHostCue {
  id: string;
  text: string;
  phase: GamePhase;
  day: number;
}

export interface ActiveAISpeechInfo {
  speechId: string;
  seat: number;
  playerName: string;
  content: string;
  voiceId: AIVoiceId;
  voiceLabel: string;
  audioUrl: string | null;
  status: 'thinking' | 'speaking' | 'paused';
  estimatedDurationMs: number;
  startedAt: number;
}

export type GamePhase =
  | 'WAITING'
  | 'ROLE_ASSIGNMENT'
  | 'THIEF_SELECTION'
  | 'NIGHT_START'
  | 'NIGHT_WOLF'
  | 'NIGHT_WOLF_BEAUTY'
  | 'NIGHT_SEER'
  | 'NIGHT_WITCH'
  | 'NIGHT_GUARD'
  | 'NIGHT_RESOLVE'
  | 'SHERIFF_SIGNUP'
  | 'SHERIFF_SPEECH'
  | 'SHERIFF_VOTE'
  | 'SHERIFF_PK_SPEECH'
  | 'SHERIFF_PK_VOTE'
  | 'DAY_ANNOUNCE'
  | 'NIGHT_DEATH_SKILL'
  | 'LAST_WORDS'
  | 'SHERIFF_HANDOVER'
  | 'DAY_SPEECH'
  | 'DAY_VOTE'
  | 'DAY_PK_SPEECH'
  | 'DAY_PK_VOTE'
  | 'DAY_VOTE_RESULT'
  | 'DAY_DEATH_SKILL'
  | 'GAME_OVER';

export type DeathCause =
  | 'wolf_kill'
  | 'witch_poison'
  | 'same_guard_save'
  | 'exile'
  | 'hunter_shot'
  | 'black_wolf_drag'
  | 'white_wolf_destruct'
  | 'white_wolf_drag'
  | 'knight_duel_win'
  | 'knight_duel_fail'
  | 'wolf_beauty_link';

export type VoteDisclosureMode = 'live_public' | 'voters_only' | 'hidden_until_end';

export interface RuleModules {
  hasSheriff: boolean;
  sheriffVoteWeight: number; // default 1.5
  voteDisclosureMode: VoteDisclosureMode;
  hasThief: boolean;
  thiefMustPickWolf: boolean; // default true
  winCondition: 'side_kill' | 'full_clear'; // 屠邊 vs 屠城
  witchCanSelfSave: 'first_night_only' | 'always' | 'never';
  witchSameNightBothPotions: boolean; // default false
  sameGuardSameSaveDies: boolean; // 同守同救奶穿 default true
  guardConsecutiveSameTarget: boolean; // default false
  wolfCanEmptyKill: boolean; // default true
  blackWolfKingCanShootOnExile: boolean; // default true
  blackWolfKingCanShootOnNightDeath: boolean; // default true
  whiteWolfKingSelfDestruct: boolean; // default true
  whiteWolfBlocksHunter: boolean; // default true (被白狼王自爆帶走不能開槍/若白狼王自爆直接入夜)
  idiotRevealsOnExile: boolean; // default true
  knightCanDuel: boolean; // default true
  wolfBeautyCanCharm: boolean; // default true
}

export interface RoleDefinition {
  id: RoleId;
  name: string;
  englishName: string;
  camp: Camp;
  category: RoleCategory;
  shortDesc: string;
  abilityDesc: string;
  tips: string;
  color: string;
  badgeText: string;
  isUnique: boolean;
}

export interface BoardCompositionEntry {
  roleId: RoleId;
  count: number;
}

export interface BoardConfig {
  id: BoardId;
  name: string;
  subtitle: string;
  difficulty: '新手入門' | '經典進階' | '高階博弈' | '極限燒腦';
  difficultyStars: 1 | 2 | 3 | 4 | 5;
  tagline: string;
  description: string;
  features: string[];
  accentColor: string;
  totalPlayers: 10;
  // Standard 10-card roles (for non-thief boards)
  roles: BoardCompositionEntry[];
  // For Thief boards: 12-card pool where Thief chooses 1 of 2 leftover cards
  thiefPool?: {
    baseRoles: BoardCompositionEntry[]; // 11 cards (10 seats other than Thief + 1 extra) or 12 total including Thief
    description: string;
  };
  defaultRules: RuleModules;
}

export interface SpeechClaim {
  claimedRole?: RoleId;
  checkedSeat?: number;
  checkResult?: Camp;
  accusedSeats?: number[];
  defendedSeats?: number[];
  voteIntent?: number;
}

export interface SpeechMessage {
  id: string;
  day: number;
  phase: GamePhase;
  seat: number;
  playerName: string;
  content: string;
  timestamp: number;
  isWolfChat?: boolean;
  claim?: SpeechClaim;
}

export interface VoteRoundRecord {
  day: number;
  phase: 'SHERIFF_VOTE' | 'SHERIFF_PK_VOTE' | 'DAY_VOTE' | 'DAY_PK_VOTE';
  votes: Record<number, number | null>; // voterSeat -> targetSeat | null (abstain)
  tally: Record<number, number>; // targetSeat -> weighted vote total
  resultSeat: number | null;
  isTie: boolean;
  tiedSeats?: number[];
}

export interface GameEvent {
  id: string;
  day: number;
  phase: GamePhase;
  type:
    | 'phase'
    | 'death'
    | 'peaceful_night'
    | 'sheriff'
    | 'vote'
    | 'skill'
    | 'system';
  text: string;
  involvedSeats?: number[];
  timestamp: number;
  isPublic: boolean;
}

export interface ServerPlayer {
  id: string;
  seat: number; // 1..10
  name: string;
  avatarId: number; // 1..10
  isAI: boolean;
  voiceId?: AIVoiceId;
  isConnected: boolean;
  isReady: boolean;
  isHost: boolean;
  role: RoleId;
  camp: Camp;
  isAlive: boolean;
  deathCause?: DeathCause;
  deathDay?: number;
  isSheriff: boolean;
  canVote: boolean;
  revealedRole?: RoleId;
  hasUsedKnightDuel?: boolean;
  reconnectToken?: string;
}

export interface PublicPlayerView {
  id: string;
  seat: number;
  name: string;
  avatarId: number;
  isAI: boolean;
  voiceId?: AIVoiceId;
  isConnected: boolean;
  isReady: boolean;
  isHost: boolean;
  isAlive: boolean;
  deathCause?: DeathCause;
  deathDay?: number;
  isSheriff: boolean;
  canVote: boolean;
  // ONLY populated when publicly revealed (Idiot flip, Knight duel, WWK destruct, Hunter/BWK flip) or GAME_OVER
  revealedRole?: RoleId;
  revealedCamp?: Camp;
}

export interface PendingSkillInfo {
  skillType: 'hunter' | 'black_wolf_king' | 'sheriff_handover';
  seat: number;
  reason?: string;
}

export interface PrivatePlayerInfo {
  mySeat: number;
  myRole: RoleId;
  myCamp: Camp;
  wolfTeammates?: { seat: number; role: RoleId }[];
  seerChecks?: { day: number; targetSeat: number; camp: Camp }[];
  witchState?: {
    hasAntidote: boolean;
    hasPoison: boolean;
    tonightVictimSeat: number | null;
    canSaveTonightVictim: boolean;
  };
  guardState?: {
    lastGuardedSeat: number | null;
  };
  wolfBeautyState?: {
    lastCharmedSeat: number | null;
  };
  thiefOptions?: [RoleId, RoleId] | null;
  canUseSkill?: PendingSkillInfo | null;
  knightDuelAvailable?: boolean;
  whiteWolfDestructAvailable?: boolean;
}

export interface GameOverPlayerSummary {
  seat: number;
  name: string;
  avatarId: number;
  isAI: boolean;
  voiceId?: AIVoiceId;
  role: RoleId;
  camp: Camp;
  isAlive: boolean;
  deathCause?: DeathCause;
  deathDay?: number;
  wasSheriff: boolean;
  stats: {
    survivalDays: number;
    votesCast: number;
    correctVotesOnWolf: number;
    skillsUsed: number;
    speechesCount: number;
    mvpScore: number;
  };
}

export interface SheriffHistoryEntry {
  day: number;
  event: 'elected' | 'handover' | 'lost' | 'no_contest';
  fromSeat?: number | null;
  toSeat?: number | null;
  note: string;
}

export interface GameOverSummary {
  gameId: string;
  boardId: BoardId;
  boardName: string;
  winner: Camp;
  winReason: string;
  totalDays: number;
  startedAt: number;
  endedAt: number;
  players: GameOverPlayerSummary[];
  thiefReveal: {
    originalSeat: number;
    options: [RoleId, RoleId];
    chosenRole: RoleId;
    buriedRole: RoleId;
  } | null;
  voteHistory: VoteRoundRecord[];
  deathHistory: { day: number; seat: number; cause: DeathCause }[];
  sheriffHistory: SheriffHistoryEntry[];
  events: GameEvent[];
}

export interface VotingStateView {
  isVotingPhase: boolean;
  phase: 'SHERIFF_VOTE' | 'SHERIFF_PK_VOTE' | 'DAY_VOTE' | 'DAY_PK_VOTE' | null;
  day: number;
  disclosureMode: VoteDisclosureMode;
  eligibleVoters: number[];
  votedSeats: number[]; // empty during active hidden_until_end vote
  pendingSeats: number[]; // empty during active hidden_until_end vote
  totalEligible: number;
  votedCount: number;
  completed: boolean;
  sheriffSeat: number | null;
  sheriffVoteWeight: number;
  myVoteTarget?: number | null; // undefined if not yet voted, null if abstained, number if voted
  liveVotes?: Record<number, number | null>; // ONLY populated when disclosureMode === 'live_public'
  liveTally?: Record<number, number>; // ONLY populated when disclosureMode === 'live_public'
  lastResult: VoteRoundRecord | null;
}

export type StructuredHistoryEntryType =
  | 'speech'
  | 'vote_round'
  | 'sheriff_event'
  | 'night_result'
  | 'death'
  | 'skill'
  | 'board_event';

export interface StructuredHistoryEntry {
  seq: number;
  day: number;
  phase: GamePhase;
  type: StructuredHistoryEntryType;
  timestamp: number;
  actorSeat?: number;
  targetSeats?: number[];
  summary: string;
  speech?: {
    id: string;
    seat: number;
    playerName: string;
    orderIndex: number;
    content: string;
    claim?: SpeechClaim;
  };
  voteRound?: VoteRoundRecord;
  death?: { seat: number; cause: DeathCause };
}

export interface StructuredGameHistory {
  entries: StructuredHistoryEntry[];
  speechesBySeat: Record<number, SpeechMessage[]>;
  claimsBySeat: Record<number, { day: number; phase: GamePhase; claim: SpeechClaim }[]>;
  votesBySeat: Record<number, { day: number; phase: VoteRoundRecord['phase']; targetSeat: number | null }[]>;
  publicDeaths: { day: number; seat: number; cause: DeathCause }[];
}

export interface ClientGameState {
  gameId: string;
  roomCode: string;
  boardId: BoardId;
  rules: RuleModules;
  phase: GamePhase;
  phasePrompt: string;
  day: number;
  phaseDeadline: number | null;
  players: PublicPlayerView[];
  privateInfo: PrivatePlayerInfo | null;
  sheriffSeat: number | null;
  sheriffCandidates: number[];
  sheriffWithdrawn: number[];
  sheriffBadgeDestroyed: boolean;
  currentSpeakerSeat: number | null;
  speechOrder: number[];
  pkCandidates: number[];
  lastWordsQueue: number[];
  speeches: SpeechMessage[];
  wolfChat: SpeechMessage[];
  events: GameEvent[];
  voteHistory: VoteRoundRecord[];
  votingState: VotingStateView;
  deathHistory: { day: number; seat: number; cause: DeathCause }[];
  myVoteSubmitted: boolean;
  myNightActionSubmitted: boolean;
  activeSpeech?: ActiveAISpeechInfo | null;
  activeHostNarration?: HostNarrationCue | null;
  hostNarrationHistory?: HostNarrationCue[];
  privateHostCue?: PrivateHostCue | null;
  winner: Camp | null;
  gameOverSummary?: GameOverSummary;
}

// Strict 4-layer AI isolation boundaries (Public / Player Private / Team Private / AI Memory)
export interface PublicGameContext {
  gameId: string;
  boardId: BoardId;
  rules: RuleModules;
  phase: GamePhase;
  day: number;
  players: PublicPlayerView[];
  sheriffSeat: number | null;
  sheriffCandidates: number[];
  sheriffWithdrawn: number[];
  sheriffBadgeDestroyed: boolean;
  currentSpeakerSeat: number | null;
  pkCandidates: number[];
  speeches: SpeechMessage[];
  events: GameEvent[];
  voteHistory: VoteRoundRecord[];
  deathHistory: { day: number; seat: number; cause: DeathCause }[];
  history: StructuredGameHistory;
}

export interface PlayerPrivateContext {
  mySeat: number;
  myRole: RoleId;
  myCamp: Camp;
  seerChecks?: { day: number; targetSeat: number; camp: Camp }[];
  witchState?: {
    hasAntidote: boolean;
    hasPoison: boolean;
    tonightVictimSeat: number | null;
    canSaveTonightVictim: boolean;
  };
  guardState?: {
    lastGuardedSeat: number | null;
  };
  wolfBeautyState?: {
    lastCharmedSeat: number | null;
  };
  thiefOptions?: [RoleId, RoleId] | null;
  canUseSkill?: PendingSkillInfo | null;
  knightDuelAvailable?: boolean;
  whiteWolfDestructAvailable?: boolean;
}

export interface TeamPrivateContext {
  wolfTeammates: { seat: number; role: RoleId }[];
  wolfChat: SpeechMessage[];
}

// Strict isolated view for AIController — ZERO fixed personality & ZERO unauthorized secrets
export interface AIView {
  gameId: string;
  boardId: BoardId;
  rules: RuleModules;
  phase: GamePhase;
  day: number;
  mySeat: number;
  myRole: RoleId;
  myCamp: Camp;
  players: PublicPlayerView[];
  privateInfo: PrivatePlayerInfo;
  publicState: PublicGameContext;
  playerPrivate: PlayerPrivateContext;
  teamPrivate: TeamPrivateContext | null;
  sheriffSeat: number | null;
  sheriffCandidates: number[];
  sheriffWithdrawn: number[];
  sheriffBadgeDestroyed: boolean;
  currentSpeakerSeat: number | null;
  pkCandidates: number[];
  speeches: SpeechMessage[];
  wolfChat: SpeechMessage[];
  events: GameEvent[];
  voteHistory: VoteRoundRecord[];
  deathHistory: { day: number; seat: number; cause: DeathCause }[];
  history: StructuredGameHistory;
}

// ============================================================================
// Room & Lobby Types
// ============================================================================

export interface RoomSeat {
  seat: number; // 1..10
  playerId: string | null;
  name: string;
  avatarId: number;
  isAI: boolean;
  voiceId?: AIVoiceId;
  isConnected: boolean;
  isReady: boolean;
  isHost: boolean;
}

export interface RoomState {
  roomCode: string;
  name: string;
  isPublic: boolean;
  hostPlayerId: string;
  boardId: BoardId;
  rules: RuleModules;
  aiFillEnabled: boolean;
  aiSpeed: AISpeed;
  hostVoiceId?: HostVoiceId;
  status: 'waiting' | 'playing' | 'finished';
  seats: RoomSeat[];
  createdAt: number;
}

export interface RoomSummary {
  roomCode: string;
  name: string;
  boardId: BoardId;
  boardName: string;
  humanCount: number;
  aiCount: number;
  maxPlayers: 10;
  status: 'waiting' | 'playing' | 'finished';
  aiFillEnabled: boolean;
  hostName: string;
}

export interface ClientRoomSession {
  room: RoomState;
  myPlayerId: string;
  mySeat: number;
  reconnectToken: string;
}

// ============================================================================
// Socket.IO Typed Action Payloads & Events
// ============================================================================

export interface NightActionPayload {
  actionType: 'wolf_kill' | 'wolf_beauty_charm' | 'seer_check' | 'witch_action' | 'guard_protect';
  targetSeat?: number | null;
  witchUseAntidote?: boolean;
  witchPoisonTarget?: number | null;
}

export interface DeathSkillPayload {
  skillType: 'hunter' | 'black_wolf_king' | 'sheriff_handover';
  targetSeat: number | null; // null = skip / tear badge
}

export interface SocketAck<T = void> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface ClientToServerEvents {
  'room:create': (
    payload: {
      playerName: string;
      roomName?: string;
      isPublic: boolean;
      boardId: BoardId;
      rules?: Partial<RuleModules>;
      aiFillEnabled: boolean;
      aiSpeed?: AISpeed;
      isSoloAI?: boolean;
    },
    ack: (res: SocketAck<ClientRoomSession>) => void
  ) => void;

  'room:join': (
    payload: { roomCode: string; playerName: string },
    ack: (res: SocketAck<ClientRoomSession>) => void
  ) => void;

  'room:reconnect': (
    payload: { roomCode: string; playerId: string; reconnectToken: string },
    ack: (res: SocketAck<ClientRoomSession & { gameState?: ClientGameState }>) => void
  ) => void;

  'room:leave': (ack?: (res: SocketAck) => void) => void;
  'room:dissolve': (ack?: (res: SocketAck) => void) => void;
  'room:ready': (payload: { isReady: boolean }, ack?: (res: SocketAck) => void) => void;

  'room:updateSettings': (
    payload: {
      boardId?: BoardId;
      rules?: Partial<RuleModules>;
      aiFillEnabled?: boolean;
      aiSpeed?: AISpeed;
      isPublic?: boolean;
      roomName?: string;
    },
    ack?: (res: SocketAck) => void
  ) => void;

  'room:toggleAISeat': (
    payload: { seat: number; addAI: boolean },
    ack?: (res: SocketAck) => void
  ) => void;

  'room:startGame': (ack?: (res: SocketAck) => void) => void;
  'room:restartGame': (ack?: (res: SocketAck) => void) => void;
  'room:setFastWatch': (payload: { enabled: boolean }) => void;
  'room:setAISpeed': (
    payload: { aiSpeed: AISpeed },
    ack?: (res: SocketAck) => void
  ) => void;
  'room:setHostVoice': (
    payload: { hostVoiceId: HostVoiceId },
    ack?: (res: SocketAck) => void
  ) => void;

  // Host Narration Sync
  'game:hostNarrationComplete': (payload: { narrationId: string }) => void;
  'game:hostNarrationSkip': (
    payload: { narrationId: string },
    ack?: (res: SocketAck) => void
  ) => void;

  // Game actions
  'game:speechComplete': (payload: { speechId: string }) => void;
  'game:speechSkip': (
    payload: { speechId: string },
    ack?: (res: SocketAck) => void
  ) => void;
  'game:speechPause': (payload: { speechId: string; paused: boolean }) => void;
  'game:thiefPick': (
    payload: { chosenRole: RoleId },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:nightAction': (
    payload: NightActionPayload,
    ack?: (res: SocketAck) => void
  ) => void;

  'game:wolfChat': (
    payload: { content: string },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:sheriffSignup': (
    payload: { join: boolean },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:sheriffWithdraw': (ack?: (res: SocketAck) => void) => void;

  'game:speak': (
    payload: { content: string; endTurn?: boolean },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:endSpeech': (ack?: (res: SocketAck) => void) => void;

  'game:vote': (
    payload: { targetSeat: number | null },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:deathSkill': (
    payload: DeathSkillPayload,
    ack?: (res: SocketAck) => void
  ) => void;

  'game:whiteWolfDestruct': (
    payload: { targetSeat: number },
    ack?: (res: SocketAck) => void
  ) => void;

  'game:knightDuel': (
    payload: { targetSeat: number },
    ack?: (res: SocketAck) => void
  ) => void;
}

export interface ServerToClientEvents {
  'room:updated': (room: RoomState) => void;
  'room:dissolved': (payload: { reason: string }) => void;
  'game:state': (state: ClientGameState) => void;
  'game:phaseBanner': (payload: {
    phase: GamePhase;
    title: string;
    subtitle: string;
    day: number;
  }) => void;
  'game:error': (payload: { message: string }) => void;
}
