import { BOARDS } from '../../shared/boards';
import { ROLES_MAP } from '../../shared/roles';
import type {
  BoardId,
  Camp,
  DeathCause,
  DeathSkillPayload,
  GameEvent,
  GameOverPlayerSummary,
  GameOverSummary,
  GamePhase,
  NightActionPayload,
  PendingSkillInfo,
  RoleId,
  RuleModules,
  ServerPlayer,
  SheriffHistoryEntry,
  SpeechClaim,
  SpeechMessage,
  VoteRoundRecord,
} from '../../shared/types';
import { dealRolesForBoard, validateBoard } from './BoardValidator';
import { resolveNight, resolveWolfVotes, type NightResolutionResult } from './NightResolver';
import {
  canBlackWolfShoot,
  canGuardTarget,
  canHunterShoot,
  canWitchSelfSave,
  canWolfBeautyCharm,
  getCamp,
  isWolfRole,
} from './RoleEngine';
import { resolveSheriffSignupResult, tallySheriffVotes } from './SheriffEngine';
import { checkVictory } from './VictoryEngine';
import { resolveDayVotes } from './VotingResolver';

export type InitialPlayerInput = Omit<
  ServerPlayer,
  'role' | 'camp' | 'isAlive' | 'isSheriff' | 'canVote'
>;

export interface GameEngineConfig {
  gameId: string;
  roomCode: string;
  boardId: BoardId;
  rules?: Partial<RuleModules>;
  players: InitialPlayerInput[];
  onStateChange?: (engine: GameEngine) => void;
}

export interface PlayerRuntimeStats {
  wasSheriff: boolean;
  votesCast: number;
  correctVotesOnWolf: number;
  skillsUsed: number;
  speechesCount: number;
}

export interface GameState {
  gameId: string;
  roomCode: string;
  boardId: BoardId;
  rules: RuleModules;
  phase: GamePhase;
  day: number;
  phaseDeadline: number | null;
  startedAt: number;
  endedAt: number | null;
  players: ServerPlayer[];
  sheriffSeat: number | null;
  sheriffCandidates: number[];
  sheriffWithdrawn: number[];
  sheriffBadgeDestroyed: boolean;
  sheriffDone: boolean;
  sheriffSignupResponses: Record<number, boolean>;
  sheriffHistory: SheriffHistoryEntry[];
  currentSpeakerSeat: number | null;
  speechOrder: number[];
  pkCandidates: number[];
  lastWordsQueue: number[];
  speeches: SpeechMessage[];
  wolfChat: SpeechMessage[];
  events: GameEvent[];
  voteHistory: VoteRoundRecord[];
  deathHistory: { day: number; seat: number; cause: DeathCause }[];
  currentVotes: Record<number, number | null>;
  thiefInfo: { thiefSeat: number; options: [RoleId, RoleId] } | null;
  thiefChosenRole: RoleId | null;
  thiefBuriedRole: RoleId | null;
  buriedThiefRole: RoleId | null;
  nightWolfVotes: Record<number, number | null>;
  currentNightWolfTarget: number | null;
  nightWolfBeautyActed: boolean;
  nightWolfBeautyTarget: number | null;
  wolfBeautyLastCharmedSeat: number | null;
  nightSeerTarget: number | null;
  seerChecks: { day: number; targetSeat: number; camp: Camp }[];
  witchHasAntidote: boolean;
  witchHasPoison: boolean;
  nightWitchActed: boolean;
  nightWitchSave: boolean;
  nightWitchPoisonTarget: number | null;
  nightGuardActed: boolean;
  nightGuardTarget: number | null;
  guardLastGuardedSeat: number | null;
  pendingNightResolution: NightResolutionResult | null;
  pendingDeathSkillQueue: PendingSkillInfo[];
  pendingSkill: PendingSkillInfo | null;
  pendingSheriffHandover: boolean;
  deathContext: 'night' | 'day' | null;
  resumePhaseAfterHandover: GamePhase | null;
  playerStats: Record<number, PlayerRuntimeStats>;
  winner: Camp | null;
  winReason: string;
  gameOverSummary?: GameOverSummary;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
}

const PHASE_DURATIONS_MS: Record<GamePhase, number> = {
  WAITING: 0,
  ROLE_ASSIGNMENT: 0,
  THIEF_SELECTION: 0,
  NIGHT_START: 0,
  NIGHT_WOLF: 0,
  NIGHT_WOLF_BEAUTY: 0,
  NIGHT_SEER: 0,
  NIGHT_WITCH: 0,
  NIGHT_GUARD: 0,
  NIGHT_RESOLVE: 0,
  SHERIFF_SIGNUP: 0,
  SHERIFF_SPEECH: 0,
  SHERIFF_VOTE: 0,
  SHERIFF_PK_SPEECH: 0,
  SHERIFF_PK_VOTE: 0,
  DAY_ANNOUNCE: 0,
  NIGHT_DEATH_SKILL: 0,
  LAST_WORDS: 0,
  SHERIFF_HANDOVER: 0,
  DAY_SPEECH: 0,
  DAY_VOTE: 0,
  DAY_PK_SPEECH: 0,
  DAY_PK_VOTE: 0,
  DAY_VOTE_RESULT: 0,
  DAY_DEATH_SKILL: 0,
  GAME_OVER: 0,
};

/**
 * Deterministic server-side state machine for 10-player Werewolf Arena.
 */
export class GameEngine {
  private state: GameState;
  private onStateChange?: (engine: GameEngine) => void;
  private idCounter = 0;

  constructor(config: GameEngineConfig) {
    const boardCheck = validateBoard(config.boardId);
    if (!boardCheck.valid) {
      throw new Error(boardCheck.error ?? `無效的板子：${config.boardId}`);
    }
    if (config.players.length !== 10) {
      throw new Error(`遊戲人數必須為 10 人（目前為 ${config.players.length} 人）`);
    }

    const board = BOARDS[config.boardId];
    const rules: RuleModules = {
      ...board.defaultRules,
      ...(config.rules ?? {}),
      voteDisclosureMode:
        config.rules?.voteDisclosureMode ??
        board.defaultRules.voteDisclosureMode ??
        'live_public',
    };

    const sortedPlayers = [...config.players]
      .sort((a, b) => a.seat - b.seat)
      .map<ServerPlayer>((p) => ({
        ...p,
        role: 'villager',
        camp: 'good',
        isAlive: true,
        isSheriff: false,
        canVote: true,
        revealedRole: undefined,
        deathCause: undefined,
        deathDay: undefined,
        hasUsedKnightDuel: false,
      }));

    const playerStats: Record<number, PlayerRuntimeStats> = {};
    for (const p of sortedPlayers) {
      playerStats[p.seat] = {
        wasSheriff: false,
        votesCast: 0,
        correctVotesOnWolf: 0,
        skillsUsed: 0,
        speechesCount: 0,
      };
    }

    this.onStateChange = config.onStateChange;
    this.state = {
      gameId: config.gameId,
      roomCode: config.roomCode,
      boardId: config.boardId,
      rules,
      phase: 'WAITING',
      day: 0,
      phaseDeadline: null,
      startedAt: Date.now(),
      endedAt: null,
      players: sortedPlayers,
      sheriffSeat: null,
      sheriffCandidates: [],
      sheriffWithdrawn: [],
      sheriffBadgeDestroyed: false,
      sheriffDone: false,
      sheriffSignupResponses: {},
      sheriffHistory: [],
      currentSpeakerSeat: null,
      speechOrder: [],
      pkCandidates: [],
      lastWordsQueue: [],
      speeches: [],
      wolfChat: [],
      events: [],
      voteHistory: [],
      deathHistory: [],
      currentVotes: {},
      thiefInfo: null,
      thiefChosenRole: null,
      thiefBuriedRole: null,
      buriedThiefRole: null,
      nightWolfVotes: {},
      currentNightWolfTarget: null,
      nightWolfBeautyActed: false,
      nightWolfBeautyTarget: null,
      wolfBeautyLastCharmedSeat: null,
      nightSeerTarget: null,
      seerChecks: [],
      witchHasAntidote: true,
      witchHasPoison: true,
      nightWitchActed: false,
      nightWitchSave: false,
      nightWitchPoisonTarget: null,
      nightGuardActed: false,
      nightGuardTarget: null,
      guardLastGuardedSeat: null,
      pendingNightResolution: null,
      pendingDeathSkillQueue: [],
      pendingSkill: null,
      pendingSheriffHandover: false,
      deathContext: null,
      resumePhaseAfterHandover: null,
      playerStats,
      winner: null,
      winReason: '',
    };
  }

  public getState(): GameState {
    return this.state;
  }

  public getPhaseDurationMs(): number {
    return 0;
  }

  public getSpeechTurnSeat(): number | null {
    return this.state.currentSpeakerSeat;
  }

  public getBuriedThiefRole(): RoleId | null {
    return this.state.buriedThiefRole;
  }

  /**
   * Returns deduplicated RoleIds actually present in this match (excluding any role buried by Thief).
   */
  public getActiveRoleIds(options?: { aliveOnly?: boolean }): RoleId[] {
    if (this.state.phase === 'WAITING') {
      const board = BOARDS[this.state.boardId];
      const roles = new Set<RoleId>(board.roles.map((entry) => entry.roleId));
      if (this.state.rules.hasThief) {
        roles.add('thief');
      }
      return Array.from(roles);
    }

    const active = new Set<RoleId>();
    for (const player of this.state.players) {
      if (options?.aliveOnly && !player.isAlive) continue;
      active.add(player.role);
    }
    return Array.from(active);
  }

  public getPendingSeats(): number[] {
    const s = this.state;
    switch (s.phase) {
      case 'THIEF_SELECTION':
        return s.thiefInfo ? [s.thiefInfo.thiefSeat] : [];

      case 'NIGHT_WOLF':
        return s.players
          .filter((p) => p.isAlive && isWolfRole(p.role) && !(p.seat in s.nightWolfVotes))
          .map((p) => p.seat);

      case 'NIGHT_WOLF_BEAUTY':
        if (s.nightWolfBeautyActed) return [];
        return s.players
          .filter((p) => p.isAlive && p.role === 'wolf_beauty')
          .map((p) => p.seat);

      case 'NIGHT_SEER':
        if (s.nightSeerTarget !== null) return [];
        return s.players.filter((p) => p.isAlive && p.role === 'seer').map((p) => p.seat);

      case 'NIGHT_WITCH':
        if (s.nightWitchActed) return [];
        return s.players.filter((p) => p.isAlive && p.role === 'witch').map((p) => p.seat);

      case 'NIGHT_GUARD':
        if (s.nightGuardActed) return [];
        return s.players.filter((p) => p.isAlive && p.role === 'guard').map((p) => p.seat);

      case 'SHERIFF_SIGNUP':
        return s.players
          .filter((p) => p.isAlive && !(p.seat in s.sheriffSignupResponses))
          .map((p) => p.seat);

      case 'SHERIFF_SPEECH':
      case 'SHERIFF_PK_SPEECH':
      case 'LAST_WORDS':
      case 'DAY_SPEECH':
      case 'DAY_PK_SPEECH':
        return s.currentSpeakerSeat !== null ? [s.currentSpeakerSeat] : [];

      case 'SHERIFF_VOTE': {
        const candidateSet = new Set(s.sheriffCandidates);
        return s.players
          .filter((p) => p.isAlive && !candidateSet.has(p.seat) && !(p.seat in s.currentVotes))
          .map((p) => p.seat);
      }

      case 'SHERIFF_PK_VOTE': {
        const pkSet = new Set(s.pkCandidates);
        const nonPk = s.players.filter((p) => p.isAlive && !pkSet.has(p.seat));
        const voters = nonPk.length > 0 ? nonPk : s.players.filter((p) => p.isAlive);
        return voters.filter((p) => !(p.seat in s.currentVotes)).map((p) => p.seat);
      }

      case 'DAY_VOTE':
        return s.players
          .filter((p) => p.isAlive && p.canVote && !(p.seat in s.currentVotes))
          .map((p) => p.seat);

      case 'DAY_PK_VOTE': {
        const pkSet = new Set(s.pkCandidates);
        const nonPk = s.players.filter((p) => p.isAlive && p.canVote && !pkSet.has(p.seat));
        const voters = nonPk.length > 0 ? nonPk : s.players.filter((p) => p.isAlive && p.canVote);
        return voters.filter((p) => !(p.seat in s.currentVotes)).map((p) => p.seat);
      }

      case 'NIGHT_DEATH_SKILL':
      case 'DAY_DEATH_SKILL':
      case 'SHERIFF_HANDOVER':
        return s.pendingSkill ? [s.pendingSkill.seat] : [];

      default:
        return [];
    }
  }

  /**
   * Deals roles and initiates the game in ROLE_ASSIGNMENT.
   */
  public startGame(): void {
    const deal = dealRolesForBoard(this.state.boardId, this.state.rules);
    for (let i = 0; i < 10; i++) {
      const role = deal.seatRoles[i];
      const player = this.state.players[i];
      player.role = role;
      player.camp = getCamp(role);
      player.isAlive = true;
      player.isSheriff = false;
      player.canVote = true;
      player.revealedRole = undefined;
      player.deathCause = undefined;
      player.deathDay = undefined;
      player.hasUsedKnightDuel = false;
    }

    this.state.thiefInfo = deal.thiefInfo;
    this.state.thiefChosenRole = null;
    this.state.thiefBuriedRole = null;
    this.state.buriedThiefRole = null;
    this.state.startedAt = Date.now();
    this.state.day = this.state.thiefInfo ? 0 : 1;

    const hasWitch = this.state.players.some((p) => p.role === 'witch') ||
      (this.state.thiefInfo?.options.includes('witch') ?? false);
    this.state.witchHasAntidote = hasWitch;
    this.state.witchHasPoison = hasWitch;

    this.addEvent('system', '遊戲開始，身分已分配！請所有玩家確認自己的底牌。', [], true);
    this.setPhase('ROLE_ASSIGNMENT');
    this.emitChange();
  }

  /**
   * Advances out of transient/introductory phases (such as ROLE_ASSIGNMENT).
   */
  public advancePhase(): ActionResult {
    if (this.state.phase === 'ROLE_ASSIGNMENT') {
      return this.proceedFromRoleAssignment();
    }
    if (this.state.phase === 'NIGHT_START') {
      this.enterNight(Math.max(1, this.state.day));
      return { ok: true };
    }
    return { ok: false, error: `目前階段 ${this.state.phase} 無法手動直接推進` };
  }

  public proceedFromRoleAssignment(): ActionResult {
    if (this.state.phase !== 'ROLE_ASSIGNMENT') {
      return { ok: false, error: '目前不在身分分配確認階段' };
    }
    if (this.state.thiefInfo) {
      this.addEvent('phase', '盜賊請睜眼，請從兩張底牌中選擇一張作為本局身分。', [], true);
      this.setPhase('THIEF_SELECTION');
      this.emitChange();
      return { ok: true };
    }
    this.enterNight(1);
    return { ok: true };
  }

  public submitThiefPick(seat: number, chosenRole: RoleId): ActionResult {
    if (this.state.phase !== 'THIEF_SELECTION' || !this.state.thiefInfo) {
      return { ok: false, error: '目前不是盜賊選牌階段' };
    }
    if (seat !== this.state.thiefInfo.thiefSeat) {
      return { ok: false, error: '只有盜賊玩家才能選擇底牌' };
    }

    const [opt0, opt1] = this.state.thiefInfo.options;
    if (chosenRole !== opt0 && chosenRole !== opt1) {
      return { ok: false, error: '選擇的身分不在兩張底牌之中' };
    }

    if (this.state.rules.thiefMustPickWolf) {
      const hasWolfOption = isWolfRole(opt0) || isWolfRole(opt1);
      if (hasWolfOption && !isWolfRole(chosenRole)) {
        return { ok: false, error: '依規則「見狼必選狼」，底牌有狼人時必須選擇狼人陣營角色！' };
      }
    }

    const player = this.getPlayer(seat);
    if (!player) {
      return { ok: false, error: '找不到盜賊玩家' };
    }

    const buriedRole = chosenRole === opt0 ? opt1 : opt0;
    player.role = chosenRole;
    player.camp = getCamp(chosenRole);
    this.state.thiefChosenRole = chosenRole;
    this.state.thiefBuriedRole = buriedRole;
    this.state.buriedThiefRole = buriedRole;
    this.state.playerStats[seat].skillsUsed++;

    this.addEvent('skill', '盜賊已完成底牌選擇並埋下另一張底牌，即將進入第一夜。', [], true);
    this.enterNight(1);
    return { ok: true };
  }

  public submitWolfChat(seat: number, content: string): ActionResult {
    if (this.state.phase !== 'NIGHT_WOLF') {
      return { ok: false, error: '僅限夜晚狼人睜眼期間使用狼隊密語' };
    }
    const player = this.getPlayer(seat);
    if (!player || !player.isAlive || !isWolfRole(player.role)) {
      return { ok: false, error: '只有存活的狼人陣營玩家可以使用狼隊密語' };
    }
    const trimmed = content.trim();
    if (!trimmed) {
      return { ok: false, error: '密語內容不可為空' };
    }

    this.state.wolfChat.push({
      id: this.nextId('wchat'),
      day: this.state.day,
      phase: this.state.phase,
      seat,
      playerName: player.name,
      content: trimmed,
      timestamp: Date.now(),
      isWolfChat: true,
    });
    this.emitChange();
    return { ok: true };
  }

  public submitNightAction(seat: number, payload: NightActionPayload): ActionResult {
    const player = this.getPlayer(seat);
    if (!player || !player.isAlive) {
      return { ok: false, error: '只有存活玩家可以執行夜間行動' };
    }

    switch (payload.actionType) {
      case 'wolf_kill': {
        if (this.state.phase !== 'NIGHT_WOLF') {
          return { ok: false, error: '目前不是狼人襲擊階段' };
        }
        if (!isWolfRole(player.role)) {
          return { ok: false, error: '只有狼人可以選擇襲擊目標' };
        }
        const targetSeat = payload.targetSeat ?? null;
        if (targetSeat === null) {
          if (!this.state.rules.wolfCanEmptyKill) {
            return { ok: false, error: '目前規則不允許狼人空刀' };
          }
        } else {
          const target = this.getPlayer(targetSeat);
          if (!target || !target.isAlive) {
            return { ok: false, error: '襲擊目標必須為存活玩家' };
          }
        }

        this.state.nightWolfVotes[seat] = targetSeat;
        if (this.getPendingSeats().length === 0) {
          this.finalizeNightWolfStep();
        } else {
          this.emitChange();
        }
        return { ok: true };
      }

      case 'wolf_beauty_charm': {
        if (this.state.phase !== 'NIGHT_WOLF_BEAUTY') {
          return { ok: false, error: '目前不是狼美人魅惑階段' };
        }
        if (player.role !== 'wolf_beauty') {
          return { ok: false, error: '只有狼美人可以發動魅惑' };
        }
        const targetSeat = payload.targetSeat ?? null;
        const validTargets = this.getValidWolfBeautyTargets(seat);
        if (targetSeat === null) {
          if (validTargets.length > 0) {
            return { ok: false, error: '狼美人每晚必須選擇一名有效的魅惑目標' };
          }
        } else {
          const target = this.getPlayer(targetSeat);
          if (!target || !target.isAlive) {
            return { ok: false, error: '魅惑目標必須為存活玩家' };
          }
          if (!canWolfBeautyCharm(targetSeat, this.state.wolfBeautyLastCharmedSeat, seat)) {
            return { ok: false, error: '不可魅惑自己，且不可連續兩晚魅惑同一名玩家' };
          }
        }

        this.state.nightWolfBeautyTarget = targetSeat;
        this.state.nightWolfBeautyActed = true;
        if (targetSeat !== null) {
          this.state.playerStats[seat].skillsUsed++;
        }
        this.advanceAfterWolfBeauty();
        return { ok: true };
      }

      case 'seer_check': {
        if (this.state.phase !== 'NIGHT_SEER') {
          return { ok: false, error: '目前不是預言家查驗階段' };
        }
        if (player.role !== 'seer') {
          return { ok: false, error: '只有預言家可以進行查驗' };
        }
        const targetSeat = payload.targetSeat ?? null;
        if (targetSeat === null || targetSeat === seat) {
          return { ok: false, error: '預言家必須選擇另一名存活玩家進行查驗' };
        }
        const target = this.getPlayer(targetSeat);
        if (!target || !target.isAlive) {
          return { ok: false, error: '查驗目標必須為存活玩家' };
        }

        this.state.nightSeerTarget = targetSeat;
        this.state.seerChecks.push({
          day: this.state.day,
          targetSeat,
          camp: getCamp(target.role),
        });
        this.state.playerStats[seat].skillsUsed++;
        this.advanceAfterSeer();
        return { ok: true };
      }

      case 'witch_action': {
        if (this.state.phase !== 'NIGHT_WITCH') {
          return { ok: false, error: '目前不是女巫行動階段' };
        }
        if (player.role !== 'witch') {
          return { ok: false, error: '只有女巫可以使用藥水' };
        }

        const useAntidote = Boolean(payload.witchUseAntidote);
        const poisonTarget = payload.witchPoisonTarget ?? null;

        if (useAntidote && poisonTarget !== null && !this.state.rules.witchSameNightBothPotions) {
          return { ok: false, error: '依規則同一晚不可同時使用解藥與毒藥！' };
        }
        if (useAntidote) {
          if (!this.state.witchHasAntidote) {
            return { ok: false, error: '解藥已使用完畢' };
          }
          if (this.state.currentNightWolfTarget === null) {
            return { ok: false, error: '今晚無人遭狼人襲擊，無法使用解藥' };
          }
          if (
            this.state.currentNightWolfTarget === seat &&
            !canWitchSelfSave(this.state.day, this.state.rules)
          ) {
            return { ok: false, error: '依規則女巫本夜不可使用解藥自救！' };
          }
        }

        if (poisonTarget !== null) {
          if (!this.state.witchHasPoison) {
            return { ok: false, error: '毒藥已使用完畢' };
          }
          if (poisonTarget === seat) {
            return { ok: false, error: '女巫不可對自己使用毒藥' };
          }
          const target = this.getPlayer(poisonTarget);
          if (!target || !target.isAlive) {
            return { ok: false, error: '毒藥目標必須為存活玩家' };
          }
        }

        if (useAntidote) {
          this.state.witchHasAntidote = false;
          this.state.nightWitchSave = true;
          this.state.playerStats[seat].skillsUsed++;
        }
        if (poisonTarget !== null) {
          this.state.witchHasPoison = false;
          this.state.nightWitchPoisonTarget = poisonTarget;
          this.state.playerStats[seat].skillsUsed++;
        }
        this.state.nightWitchActed = true;
        this.advanceAfterWitch();
        return { ok: true };
      }

      case 'guard_protect': {
        if (this.state.phase !== 'NIGHT_GUARD') {
          return { ok: false, error: '目前不是守衛守護階段' };
        }
        if (player.role !== 'guard') {
          return { ok: false, error: '只有守衛可以執行守護' };
        }
        const targetSeat = payload.targetSeat ?? null;
        if (targetSeat !== null) {
          const target = this.getPlayer(targetSeat);
          if (!target || !target.isAlive) {
            return { ok: false, error: '守護目標必須為存活玩家' };
          }
        }
        if (!canGuardTarget(targetSeat, this.state.guardLastGuardedSeat, this.state.rules)) {
          return { ok: false, error: '依規則守衛不可連續兩晚守護同一名玩家！' };
        }

        this.state.nightGuardTarget = targetSeat;
        this.state.nightGuardActed = true;
        if (targetSeat !== null) {
          this.state.playerStats[seat].skillsUsed++;
        }
        this.resolveNightAndProceed();
        return { ok: true };
      }
    }
  }

  public submitSheriffSignup(seat: number, join: boolean): ActionResult {
    if (this.state.phase !== 'SHERIFF_SIGNUP') {
      return { ok: false, error: '目前不是警長競選報名階段' };
    }
    const player = this.getPlayer(seat);
    if (!player || !player.isAlive) {
      return { ok: false, error: '只有存活玩家可以報名警長競選' };
    }
    if (seat in this.state.sheriffSignupResponses) {
      return { ok: false, error: '已完成警長報名表態' };
    }

    this.state.sheriffSignupResponses[seat] = join;
    if (join && !this.state.sheriffCandidates.includes(seat)) {
      this.state.sheriffCandidates.push(seat);
      this.state.sheriffCandidates.sort((a, b) => a - b);
    }

    if (this.getPendingSeats().length === 0) {
      this.finalizeSheriffSignup();
    } else {
      this.emitChange();
    }
    return { ok: true };
  }

  public submitSheriffWithdraw(seat: number): ActionResult {
    if (this.state.phase !== 'SHERIFF_SPEECH' && this.state.phase !== 'SHERIFF_PK_SPEECH') {
      return { ok: false, error: '僅可在警上發言或警上 PK 發言期間退水' };
    }
    if (!this.state.sheriffCandidates.includes(seat)) {
      return { ok: false, error: '你不在警長候選名單中' };
    }

    this.state.sheriffCandidates = this.state.sheriffCandidates.filter((s) => s !== seat);
    if (!this.state.sheriffWithdrawn.includes(seat)) {
      this.state.sheriffWithdrawn.push(seat);
    }
    if (this.state.phase === 'SHERIFF_PK_SPEECH') {
      this.state.pkCandidates = this.state.pkCandidates.filter((s) => s !== seat);
    }

    this.addEvent('sheriff', `${seat} 號玩家選擇退水，退出警長競選。`, [seat], true);

    const activePool =
      this.state.phase === 'SHERIFF_PK_SPEECH'
        ? this.state.pkCandidates
        : this.state.sheriffCandidates;

    if (activePool.length === 1) {
      const winner = activePool[0];
      this.electSheriff(winner, `${winner} 號成為唯一警上候選人，直接當選警長！`);
      this.enterDayAnnounce();
      return { ok: true };
    }

    if (activePool.length === 0) {
      this.destroySheriffBadge('所有警上候選人皆已退水，本局警徽流失！', 'no_contest');
      this.enterDayAnnounce();
      return { ok: true };
    }

    const oldIdx = this.state.speechOrder.indexOf(seat);
    this.state.speechOrder = this.state.speechOrder.filter((s) => s !== seat);

    if (this.state.currentSpeakerSeat === seat) {
      if (oldIdx >= 0 && oldIdx < this.state.speechOrder.length) {
        this.state.currentSpeakerSeat = this.state.speechOrder[oldIdx];
        this.resetDeadline();
        this.emitChange();
      } else {
        this.advanceAfterSpeechSequence();
      }
    } else {
      this.emitChange();
    }

    return { ok: true };
  }

  public submitSpeech(
    seat: number,
    content: string,
    endTurn = true,
    claim?: SpeechClaim
  ): ActionResult {
    const speechPhases: GamePhase[] = [
      'SHERIFF_SPEECH',
      'SHERIFF_PK_SPEECH',
      'LAST_WORDS',
      'DAY_SPEECH',
      'DAY_PK_SPEECH',
    ];
    if (!speechPhases.includes(this.state.phase)) {
      return { ok: false, error: '目前不是發言階段' };
    }
    if (this.state.currentSpeakerSeat !== seat) {
      return { ok: false, error: '目前尚未輪到你的發言順序' };
    }

    const player = this.getPlayer(seat);
    if (!player) {
      return { ok: false, error: '找不到發言玩家' };
    }

    const trimmed = content.trim();
    if (trimmed.length > 0) {
      this.state.speeches.push({
        id: this.nextId('speech'),
        day: this.state.day,
        phase: this.state.phase,
        seat,
        playerName: player.name,
        content: trimmed,
        timestamp: Date.now(),
        ...(claim ? { claim } : {}),
      });
      this.state.playerStats[seat].speechesCount++;
    }

    if (endTurn) {
      return this.endSpeech(seat);
    }

    this.emitChange();
    return { ok: true };
  }

  public endSpeech(seat: number): ActionResult {
    const speechPhases: GamePhase[] = [
      'SHERIFF_SPEECH',
      'SHERIFF_PK_SPEECH',
      'LAST_WORDS',
      'DAY_SPEECH',
      'DAY_PK_SPEECH',
    ];
    if (!speechPhases.includes(this.state.phase)) {
      return { ok: false, error: '目前不是發言階段' };
    }
    if (this.state.currentSpeakerSeat !== seat) {
      return { ok: false, error: '目前不是你的發言回合' };
    }

    if (this.state.phase === 'LAST_WORDS') {
      this.state.lastWordsQueue.shift();
      if (this.state.lastWordsQueue.length > 0) {
        this.state.currentSpeakerSeat = this.state.lastWordsQueue[0];
        this.resetDeadline();
        this.emitChange();
      } else {
        this.state.currentSpeakerSeat = null;
        this.advanceDeathPipeline();
      }
      return { ok: true };
    }

    const idx = this.state.speechOrder.indexOf(seat);
    if (idx !== -1 && idx + 1 < this.state.speechOrder.length) {
      this.state.currentSpeakerSeat = this.state.speechOrder[idx + 1];
      this.resetDeadline();
      this.emitChange();
    } else {
      this.advanceAfterSpeechSequence();
    }
    return { ok: true };
  }

  public submitVote(seat: number, targetSeat: number | null): ActionResult {
    const s = this.state;
    const player = this.getPlayer(seat);
    if (!player || !player.isAlive) {
      return { ok: false, error: '只有存活玩家可以投票' };
    }
    if (seat in s.currentVotes) {
      return { ok: false, error: '你已經完成本輪投票，無法重複投票' };
    }

    if (s.phase === 'SHERIFF_VOTE' || s.phase === 'SHERIFF_PK_VOTE') {
      const isPk = s.phase === 'SHERIFF_PK_VOTE';
      const validPool = isPk ? s.pkCandidates : s.sheriffCandidates;

      if (!isPk) {
        if (s.sheriffCandidates.includes(seat) && s.sheriffCandidates.length < s.players.filter((p) => p.isAlive).length) {
          return { ok: false, error: '警上候選人不可參與警長投票' };
        }
      } else {
        const pkSet = new Set(s.pkCandidates);
        const nonPkCount = s.players.filter((p) => p.isAlive && !pkSet.has(p.seat)).length;
        if (nonPkCount > 0 && pkSet.has(seat)) {
          return { ok: false, error: '警上 PK 候選人不可參與本輪 PK 投票' };
        }
      }

      if (targetSeat !== null) {
        if (!validPool.includes(targetSeat)) {
          return { ok: false, error: '投票目標必須為警上候選人或棄票' };
        }
        const target = this.getPlayer(targetSeat);
        if (!target || !target.isAlive) {
          return { ok: false, error: '投票目標必須為存活玩家' };
        }
      }

      s.currentVotes[seat] = targetSeat;
      if (this.getPendingSeats().length === 0) {
        this.finalizeSheriffVote();
      } else {
        this.emitChange();
      }
      return { ok: true };
    }

    if (s.phase === 'DAY_VOTE' || s.phase === 'DAY_PK_VOTE') {
      if (!player.canVote) {
        return { ok: false, error: '你已失去投票權（傻瓜翻牌）' };
      }
      if (s.phase === 'DAY_PK_VOTE') {
        const nonPkCount = s.players.filter(
          (p) => p.isAlive && p.canVote && !s.pkCandidates.includes(p.seat)
        ).length;
        if (nonPkCount > 0 && s.pkCandidates.includes(seat)) {
          return { ok: false, error: '平票 PK 候選人不可參與本輪 PK 投票' };
        }
        if (targetSeat !== null) {
          if (!s.pkCandidates.includes(targetSeat)) {
            return { ok: false, error: 'PK 投票只能投給平票候選人或棄票' };
          }
          const target = this.getPlayer(targetSeat);
          if (!target || !target.isAlive) {
            return { ok: false, error: '投票目標必須為存活玩家' };
          }
        }
      } else if (targetSeat !== null) {
        const target = this.getPlayer(targetSeat);
        if (!target || !target.isAlive) {
          return { ok: false, error: '放逐目標必須為存活玩家' };
        }
      }

      s.currentVotes[seat] = targetSeat;
      if (targetSeat !== null) {
        s.playerStats[seat].votesCast++;
        const target = this.getPlayer(targetSeat);
        if (target && isWolfRole(target.role) && !isWolfRole(player.role)) {
          s.playerStats[seat].correctVotesOnWolf++;
        }
      }

      if (this.getPendingSeats().length === 0) {
        this.finalizeDayVote();
      } else {
        this.emitChange();
      }
      return { ok: true };
    }

    return { ok: false, error: '目前不是投票階段' };
  }

  public submitDeathSkill(seat: number, payload: DeathSkillPayload): ActionResult {
    const skill = this.state.pendingSkill;
    if (!skill || skill.seat !== seat) {
      return { ok: false, error: '目前沒有屬於你的待發動技能' };
    }
    if (payload.skillType !== skill.skillType) {
      return { ok: false, error: '技能類型不符' };
    }

    const actor = this.getPlayer(seat);
    if (!actor) {
      return { ok: false, error: '找不到發動技能的玩家' };
    }

    const targetSeat = payload.targetSeat;

    if (skill.skillType === 'sheriff_handover') {
      if (this.state.phase !== 'SHERIFF_HANDOVER') {
        return { ok: false, error: '目前不在警徽移交階段' };
      }
      actor.isSheriff = false;
      if (targetSeat !== null) {
        const target = this.getPlayer(targetSeat);
        if (!target || !target.isAlive || targetSeat === seat) {
          return { ok: false, error: '警徽只能移交給存活的其他玩家' };
        }
        target.isSheriff = true;
        this.state.sheriffSeat = targetSeat;
        this.state.playerStats[targetSeat].wasSheriff = true;
        this.state.sheriffHistory.push({
          day: this.state.day,
          event: 'handover',
          fromSeat: seat,
          toSeat: targetSeat,
          note: `${seat} 號將警徽移交給 ${targetSeat} 號`,
        });
        this.addEvent(
          'sheriff',
          `原警長 ${seat} 號將警徽移交給 ${targetSeat} 號玩家！`,
          [seat, targetSeat],
          true
        );
      } else {
        this.destroySheriffBadge(`原警長 ${seat} 號選擇撕毀警徽，本局警徽流失！`, 'lost', seat);
      }
      this.state.pendingSheriffHandover = false;
      this.state.pendingSkill = null;
      this.advanceDeathPipeline();
      return { ok: true };
    }

    // Hunter or Black Wolf King
    if (this.state.phase !== 'NIGHT_DEATH_SKILL' && this.state.phase !== 'DAY_DEATH_SKILL') {
      return { ok: false, error: '目前不在出局技能發動階段' };
    }

    if (targetSeat !== null) {
      const target = this.getPlayer(targetSeat);
      if (!target || !target.isAlive || targetSeat === seat) {
        return { ok: false, error: '開槍目標必須為其他存活玩家' };
      }

      actor.revealedRole = actor.role;
      this.state.playerStats[seat].skillsUsed++;

      const cause: DeathCause =
        skill.skillType === 'hunter' ? 'hunter_shot' : 'black_wolf_drag';
      const roleLabel = skill.skillType === 'hunter' ? '獵人' : '黑狼王';
      this.addEvent(
        'skill',
        `${roleLabel}（${seat}號）翻牌開槍帶走了 ${targetSeat} 號玩家！`,
        [seat, targetSeat],
        true
      );

      const addLastWords = this.state.deathContext === 'night' && this.state.day === 1;
      this.killPlayer(targetSeat, cause, {
        allowDeathSkill: true,
        addLastWords,
      });
    } else {
      const roleLabel = skill.skillType === 'hunter' ? '獵人' : '黑狼王';
      this.addEvent('skill', `${roleLabel}（${seat}號）選擇壓槍不帶人。`, [seat], true);
    }

    this.state.pendingSkill = null;
    this.advanceDeathPipeline();
    return { ok: true };
  }

  public submitWhiteWolfDestruct(wolfSeat: number, targetSeat: number): ActionResult {
    const allowedPhases: GamePhase[] = ['SHERIFF_SPEECH', 'SHERIFF_PK_SPEECH', 'DAY_SPEECH'];
    if (!allowedPhases.includes(this.state.phase)) {
      return { ok: false, error: '白狼王僅能在警上或白天發言階段自爆' };
    }
    if (!this.state.rules.whiteWolfKingSelfDestruct) {
      return { ok: false, error: '本局規則未啟用白狼王自爆技能' };
    }

    const wolf = this.getPlayer(wolfSeat);
    if (!wolf || !wolf.isAlive || wolf.role !== 'white_wolf_king') {
      return { ok: false, error: '只有存活的白狼王才能發動自爆' };
    }
    const target = this.getPlayer(targetSeat);
    if (!target || !target.isAlive || targetSeat === wolfSeat) {
      return { ok: false, error: '自爆帶人目標必須為其他存活玩家' };
    }

    wolf.revealedRole = 'white_wolf_king';
    this.state.playerStats[wolfSeat].skillsUsed++;

    this.addEvent(
      'skill',
      `白狼王（${wolfSeat}號）主動翻牌自爆，強行帶走 ${targetSeat} 號玩家並立即進入黑夜！`,
      [wolfSeat, targetSeat],
      true
    );

    // If Night 1 hadn't been announced yet (destruct during Sheriff speech), resolve Night 1 first
    if (this.state.pendingNightResolution) {
      const nightRes = this.state.pendingNightResolution;
      this.state.pendingNightResolution = null;
      if (nightRes.deaths.length > 0) {
        this.addEvent(
          'death',
          `昨晚出局玩家為：${nightRes.deaths.map((d) => `${d.seat}號`).join('、')}。`,
          nightRes.deaths.map((d) => d.seat),
          true
        );
        for (const d of nightRes.deaths) {
          this.killPlayer(d.seat, d.cause, { allowDeathSkill: false, addLastWords: false });
        }
      }
      if (!this.state.sheriffDone) {
        this.destroySheriffBadge('警長競選因白狼王自爆中斷，本局警徽流失！', 'lost');
      }
    }

    this.state.deathContext = 'day';
    this.state.lastWordsQueue = [];
    this.state.pendingDeathSkillQueue = [];
    this.state.currentSpeakerSeat = null;
    this.state.speechOrder = [];

    if (wolf.isAlive) {
      this.killPlayer(wolfSeat, 'white_wolf_destruct', {
        allowDeathSkill: false,
        addLastWords: false,
      });
    }
    if (target.isAlive) {
      this.killPlayer(targetSeat, 'white_wolf_drag', {
        allowDeathSkill: !this.state.rules.whiteWolfBlocksHunter,
        addLastWords: false,
      });
    }

    this.advanceDeathPipeline();
    return { ok: true };
  }

  public submitKnightDuel(knightSeat: number, targetSeat: number): ActionResult {
    if (this.state.phase !== 'DAY_SPEECH') {
      return { ok: false, error: '騎士僅能在白天發言階段發動決鬥' };
    }
    if (!this.state.rules.knightCanDuel) {
      return { ok: false, error: '本局規則未啟用騎士決鬥技能' };
    }

    const knight = this.getPlayer(knightSeat);
    if (!knight || !knight.isAlive || knight.role !== 'knight') {
      return { ok: false, error: '只有存活的騎士才能發動決鬥' };
    }
    if (knight.hasUsedKnightDuel) {
      return { ok: false, error: '騎士決鬥整局僅限使用一次' };
    }

    const target = this.getPlayer(targetSeat);
    if (!target || !target.isAlive || targetSeat === knightSeat) {
      return { ok: false, error: '決鬥目標必須為其他存活玩家' };
    }

    knight.hasUsedKnightDuel = true;
    knight.revealedRole = 'knight';
    this.state.playerStats[knightSeat].skillsUsed++;

    if (isWolfRole(target.role)) {
      this.addEvent(
        'skill',
        `騎士（${knightSeat}號）亮牌與 ${targetSeat} 號決鬥！${targetSeat} 號為狼人陣營，中劍出局並直接進入黑夜！`,
        [knightSeat, targetSeat],
        true
      );
      this.state.deathContext = 'day';
      this.state.lastWordsQueue = [];
      this.state.pendingDeathSkillQueue = [];
      this.state.currentSpeakerSeat = null;
      this.state.speechOrder = [];

      this.killPlayer(targetSeat, 'knight_duel_win', {
        allowDeathSkill: true,
        addLastWords: false,
      });
      this.advanceDeathPipeline();
      return { ok: true };
    }

    // Duel failed -> Knight dies, speech continues
    this.addEvent(
      'skill',
      `騎士（${knightSeat}號）亮牌與 ${targetSeat} 號決鬥失敗！騎士以死謝罪出局，白天發言繼續。`,
      [knightSeat, targetSeat],
      true
    );

    const wasCurrentSpeaker = this.state.currentSpeakerSeat === knightSeat;
    const oldIdx = this.state.speechOrder.indexOf(knightSeat);
    this.state.speechOrder = this.state.speechOrder.filter((s) => s !== knightSeat);
    if (wasCurrentSpeaker) {
      this.state.currentSpeakerSeat =
        oldIdx >= 0 && oldIdx < this.state.speechOrder.length
          ? this.state.speechOrder[oldIdx]
          : null;
    }

    this.killPlayer(knightSeat, 'knight_duel_fail', {
      allowDeathSkill: false,
      addLastWords: false,
    });

    const victory = checkVictory(this.state.players, this.state.rules);
    if (victory.winner) {
      this.finishGame(victory.winner, victory.reason);
      return { ok: true };
    }

    if (this.state.pendingSheriffHandover && this.state.sheriffSeat === knightSeat) {
      this.state.resumePhaseAfterHandover = 'DAY_SPEECH';
      this.state.pendingSkill = {
        skillType: 'sheriff_handover',
        seat: knightSeat,
        reason: '原警長出局，請選擇移交或撕毀警徽',
      };
      this.setPhase('SHERIFF_HANDOVER');
      this.emitChange();
      return { ok: true };
    }

    if (this.state.currentSpeakerSeat === null) {
      this.enterDayVote();
    } else {
      this.resetDeadline();
      this.emitChange();
    }
    return { ok: true };
  }

  /**
   * Only transitions out of the initial ROLE_ASSIGNMENT phase.
   * All other in-game phases strictly wait for authoritative player actions (no timeouts/auto-skips).
   */
  public handlePhaseTimeout(): void {
    const s = this.state;
    if (s.phase === 'ROLE_ASSIGNMENT') {
      this.proceedFromRoleAssignment();
      return;
    }
    // Strict no-op for all other game phases: wait for player actions.
    return;
  }

  // ============================================================================
  // Internal Phase Transitions
  // ============================================================================

  private enterNight(nightDay: number): void {
    const victory = checkVictory(this.state.players, this.state.rules);
    if (victory.winner) {
      this.finishGame(victory.winner, victory.reason);
      return;
    }

    this.state.day = nightDay;
    this.state.nightWolfVotes = {};
    this.state.currentNightWolfTarget = null;
    this.state.nightWolfBeautyActed = false;
    this.state.nightWolfBeautyTarget = null;
    this.state.nightSeerTarget = null;
    this.state.nightWitchActed = false;
    this.state.nightWitchSave = false;
    this.state.nightWitchPoisonTarget = null;
    this.state.nightGuardActed = false;
    this.state.nightGuardTarget = null;
    this.state.pendingNightResolution = null;
    this.state.deathContext = null;

    this.addEvent('phase', `第 ${nightDay} 夜降臨，天黑請閉眼。`, [], true);

    const hasAliveWolf = this.state.players.some((p) => p.isAlive && isWolfRole(p.role));
    if (hasAliveWolf) {
      this.setPhase('NIGHT_WOLF');
      this.emitChange();
    } else {
      this.advanceAfterNightWolf();
    }
  }

  private finalizeNightWolfStep(): void {
    this.state.currentNightWolfTarget = resolveWolfVotes(
      this.state.nightWolfVotes,
      this.state.players,
      this.state.rules
    );
    this.advanceAfterNightWolf();
  }

  private advanceAfterNightWolf(): void {
    const hasAliveBeauty =
      this.state.rules.wolfBeautyCanCharm &&
      this.state.players.some((p) => p.isAlive && p.role === 'wolf_beauty');

    if (hasAliveBeauty) {
      this.setPhase('NIGHT_WOLF_BEAUTY');
      this.emitChange();
    } else {
      this.advanceAfterWolfBeauty();
    }
  }

  private advanceAfterWolfBeauty(): void {
    const hasAliveSeer = this.state.players.some((p) => p.isAlive && p.role === 'seer');
    if (hasAliveSeer) {
      this.setPhase('NIGHT_SEER');
      this.emitChange();
    } else {
      this.advanceAfterSeer();
    }
  }

  private advanceAfterSeer(): void {
    const hasAliveWitch = this.state.players.some((p) => p.isAlive && p.role === 'witch');
    if (hasAliveWitch) {
      this.setPhase('NIGHT_WITCH');
      this.emitChange();
    } else {
      this.advanceAfterWitch();
    }
  }

  private advanceAfterWitch(): void {
    const hasAliveGuard = this.state.players.some((p) => p.isAlive && p.role === 'guard');
    if (hasAliveGuard) {
      this.setPhase('NIGHT_GUARD');
      this.emitChange();
    } else {
      this.resolveNightAndProceed();
    }
  }

  private resolveNightAndProceed(): void {
    const wolfVotesForResolution: Record<number, number | null> =
      this.state.currentNightWolfTarget !== null ? { 0: this.state.currentNightWolfTarget } : {};

    const result = resolveNight(
      {
        wolfVotes: wolfVotesForResolution,
        wolfBeautyTarget: this.state.nightWolfBeautyTarget,
        seerTarget: this.state.nightSeerTarget,
        witchSave: this.state.nightWitchSave,
        witchPoisonTarget: this.state.nightWitchPoisonTarget,
        guardTarget: this.state.nightGuardTarget,
      },
      this.state.players,
      this.state.rules
    );

    // Update persistent cross-night states
    this.state.guardLastGuardedSeat = this.state.nightGuardTarget;
    if (this.state.players.some((p) => p.isAlive && p.role === 'wolf_beauty')) {
      this.state.wolfBeautyLastCharmedSeat = result.charmedSeat;
    }

    // Clear tonight victim so Witch no longer sees it during the day
    this.state.currentNightWolfTarget = null;
    this.state.pendingNightResolution = result;

    if (this.state.day === 1 && this.state.rules.hasSheriff && !this.state.sheriffDone) {
      this.state.sheriffCandidates = [];
      this.state.sheriffWithdrawn = [];
      this.state.sheriffSignupResponses = {};
      this.addEvent('phase', '天亮了！進入首日警長競選報名階段。', [], true);
      this.setPhase('SHERIFF_SIGNUP');
      this.emitChange();
      return;
    }

    this.enterDayAnnounce();
  }

  private finalizeSheriffSignup(): void {
    const aliveCount = this.state.players.filter((p) => p.isAlive).length;
    const result = resolveSheriffSignupResult(this.state.sheriffCandidates, aliveCount);

    if (result === 'no_sheriff') {
      const reason =
        this.state.sheriffCandidates.length === 0
          ? '無人上警競選警長，本局警徽流失！'
          : '全體存活玩家皆上警，依規則本局警徽流失！';
      this.destroySheriffBadge(reason, 'no_contest');
      this.enterDayAnnounce();
      return;
    }

    if (this.state.sheriffCandidates.length === 1) {
      const sole = this.state.sheriffCandidates[0];
      this.electSheriff(sole, `僅 ${sole} 號玩家上警競選，直接當選警長！`);
      this.enterDayAnnounce();
      return;
    }

    const order = this.rotateFromRandom(this.state.sheriffCandidates);
    this.state.speechOrder = order;
    this.state.currentSpeakerSeat = order[0];
    this.addEvent(
      'sheriff',
      `警長競選開始！上警玩家：${this.state.sheriffCandidates.map((s) => `${s}號`).join('、')}。`,
      [...this.state.sheriffCandidates],
      true
    );
    this.setPhase('SHERIFF_SPEECH');
    this.emitChange();
  }

  private finalizeSheriffVote(): void {
    const isPK = this.state.phase === 'SHERIFF_PK_VOTE';
    const candidates = isPK ? this.state.pkCandidates : this.state.sheriffCandidates;
    const tallyResult = tallySheriffVotes(this.state.currentVotes, candidates);

    const record: VoteRoundRecord = {
      day: this.state.day,
      phase: isPK ? 'SHERIFF_PK_VOTE' : 'SHERIFF_VOTE',
      votes: { ...this.state.currentVotes },
      tally: tallyResult.tally,
      resultSeat: !tallyResult.isTie && tallyResult.topSeats.length === 1 ? tallyResult.topSeats[0] : null,
      isTie: tallyResult.isTie,
      tiedSeats: tallyResult.isTie ? tallyResult.topSeats : undefined,
    };
    this.state.voteHistory.push(record);
    this.state.currentVotes = {};

    if (tallyResult.topSeats.length === 0) {
      this.destroySheriffBadge('警長投票無人獲得票數，本局警徽流失！', 'lost');
      this.enterDayAnnounce();
      return;
    }

    if (!tallyResult.isTie) {
      const winnerSeat = tallyResult.topSeats[0];
      this.electSheriff(winnerSeat, `${winnerSeat} 號玩家在警長投票中勝出，正式當選警長！`);
      this.enterDayAnnounce();
      return;
    }

    if (!isPK) {
      this.state.pkCandidates = tallyResult.topSeats;
      this.state.speechOrder = [...tallyResult.topSeats];
      this.state.currentSpeakerSeat = this.state.speechOrder[0];
      this.addEvent(
        'sheriff',
        `警長投票平票（${tallyResult.topSeats.map((s) => `${s}號`).join('、')}），進入警上 PK 發言！`,
        tallyResult.topSeats,
        true
      );
      this.setPhase('SHERIFF_PK_SPEECH');
      this.emitChange();
      return;
    }

    // Second tie in Sheriff PK -> badge lost
    this.destroySheriffBadge('警長 PK 投票再度平票，本局警徽流失！', 'lost');
    this.enterDayAnnounce();
  }

  private enterDayAnnounce(): void {
    const res = this.state.pendingNightResolution;
    this.state.pendingNightResolution = null;
    this.state.deathContext = 'night';
    this.state.lastWordsQueue = [];
    this.state.pendingDeathSkillQueue = [];

    if (res && res.deaths.length > 0) {
      const addLastWords = this.state.day === 1;
      for (const d of res.deaths) {
        this.killPlayer(d.seat, d.cause, {
          allowDeathSkill: true,
          addLastWords,
        });
      }

      // Collect all night death seats (including any wolf_beauty_link triggered above)
      const tonightDeaths = this.state.deathHistory
        .filter((d) => d.day === this.state.day)
        .map((d) => d.seat);

      this.addEvent(
        'death',
        `天亮了！昨晚出局的玩家為：${tonightDeaths.map((s) => `${s}號`).join('、')}。`,
        tonightDeaths,
        true
      );
    } else {
      this.addEvent('peaceful_night', '天亮了！昨晚是平安夜，無人出局。', [], true);
    }

    this.advanceDeathPipeline();
  }

  private enterDaySpeech(): void {
    const victory = checkVictory(this.state.players, this.state.rules);
    if (victory.winner) {
      this.finishGame(victory.winner, victory.reason);
      return;
    }

    const aliveSeats = this.state.players.filter((p) => p.isAlive).map((p) => p.seat);
    let order: number[];

    if (this.state.sheriffSeat !== null && aliveSeats.includes(this.state.sheriffSeat)) {
      const withoutSheriff = aliveSeats.filter((s) => s !== this.state.sheriffSeat);
      const sheriffIdx = aliveSeats.indexOf(this.state.sheriffSeat);
      // Clockwise starting right after Sheriff, ending with Sheriff in 歸票位
      const after = aliveSeats.slice(sheriffIdx + 1);
      const before = aliveSeats.slice(0, sheriffIdx);
      order = [...after, ...before, this.state.sheriffSeat];
      if (order.length !== aliveSeats.length) {
        order = [...withoutSheriff, this.state.sheriffSeat];
      }
    } else {
      order = this.rotateFromRandom(aliveSeats);
    }

    this.state.speechOrder = order;
    this.state.currentSpeakerSeat = order[0] ?? null;
    this.addEvent('phase', `第 ${this.state.day} 天白天開始，依序進行自由發言。`, [], true);
    this.setPhase('DAY_SPEECH');
    this.emitChange();
  }

  private enterDayVote(): void {
    this.state.currentSpeakerSeat = null;
    this.state.currentVotes = {};
    this.addEvent('phase', `第 ${this.state.day} 天發言結束，開始放逐投票。`, [], true);
    this.setPhase('DAY_VOTE');
    this.emitChange();
  }

  private enterDayPKVote(): void {
    this.state.currentSpeakerSeat = null;
    this.state.currentVotes = {};
    this.addEvent('phase', 'PK 發言結束，進入平票放逐 PK 投票。', [...this.state.pkCandidates], true);
    this.setPhase('DAY_PK_VOTE');
    this.emitChange();
  }

  private enterSheriffVote(): void {
    this.state.currentSpeakerSeat = null;
    this.state.currentVotes = {};
    this.addEvent('sheriff', '警上發言結束，警下玩家開始投票選出警長。', [], true);
    this.setPhase('SHERIFF_VOTE');
    this.emitChange();
  }

  private enterSheriffPKVote(): void {
    this.state.currentSpeakerSeat = null;
    this.state.currentVotes = {};
    this.addEvent('sheriff', '警上 PK 發言結束，開始進行 PK 投票。', [], true);
    this.setPhase('SHERIFF_PK_VOTE');
    this.emitChange();
  }

  private advanceAfterSpeechSequence(): void {
    switch (this.state.phase) {
      case 'SHERIFF_SPEECH':
        this.enterSheriffVote();
        return;
      case 'SHERIFF_PK_SPEECH':
        this.enterSheriffPKVote();
        return;
      case 'DAY_SPEECH':
        this.enterDayVote();
        return;
      case 'DAY_PK_SPEECH':
        this.enterDayPKVote();
        return;
    }
  }

  private finalizeDayVote(): void {
    const isPK = this.state.phase === 'DAY_PK_VOTE';
    const result = resolveDayVotes(
      this.state.currentVotes,
      this.state.players,
      this.state.sheriffSeat,
      this.state.rules
    );

    const record: VoteRoundRecord = {
      day: this.state.day,
      phase: isPK ? 'DAY_PK_VOTE' : 'DAY_VOTE',
      votes: { ...this.state.currentVotes },
      tally: result.tally,
      resultSeat: result.exiledSeat,
      isTie: result.isTie,
      tiedSeats: result.isTie ? result.topSeats : undefined,
    };
    this.state.voteHistory.push(record);
    this.state.currentVotes = {};

    if (result.topSeats.length === 0) {
      this.addEvent('vote', '本輪投票無人得票（全員棄票），今天無人出局，即將進入黑夜。', [], true);
      this.enterNight(this.state.day + 1);
      return;
    }

    if (!result.isTie && result.exiledSeat !== null) {
      this.resolveExile(result.exiledSeat);
      return;
    }

    if (!isPK) {
      this.state.pkCandidates = result.topSeats;
      this.state.speechOrder = [...result.topSeats];
      this.state.currentSpeakerSeat = this.state.speechOrder[0];
      this.addEvent(
        'vote',
        `放逐投票平票（${result.topSeats.map((s) => `${s}號`).join('、')}），進入平票 PK 發言！`,
        result.topSeats,
        true
      );
      this.setPhase('DAY_PK_SPEECH');
      this.emitChange();
      return;
    }

    // Second tie in Day PK -> peaceful day, proceed to night
    this.addEvent('vote', 'PK 投票再度平票，今天無人被放逐，即將進入黑夜。', result.topSeats, true);
    this.enterNight(this.state.day + 1);
  }

  private resolveExile(exiledSeat: number): void {
    const target = this.getPlayer(exiledSeat);
    if (!target) {
      this.enterNight(this.state.day + 1);
      return;
    }

    if (target.role === 'idiot' && this.state.rules.idiotRevealsOnExile) {
      if (!target.revealedRole) {
        target.revealedRole = 'idiot';
        target.canVote = false;
        this.state.playerStats[exiledSeat].skillsUsed++;
        this.addEvent(
          'skill',
          `${exiledSeat} 號玩家翻牌亮出【傻瓜】身分，免疫此次放逐並失去後續投票權！`,
          [exiledSeat],
          true
        );
      } else {
        this.addEvent(
          'vote',
          `${exiledSeat} 號玩家已亮牌為傻瓜，免疫此次放逐，即將進入黑夜。`,
          [exiledSeat],
          true
        );
      }
      this.enterNight(this.state.day + 1);
      return;
    }

    this.addEvent('death', `${exiledSeat} 號玩家獲得最高票，被投票放逐出局！`, [exiledSeat], true);
    this.state.deathContext = 'day';
    this.state.lastWordsQueue = [];
    this.state.pendingDeathSkillQueue = [];

    this.killPlayer(exiledSeat, 'exile', {
      allowDeathSkill: true,
      addLastWords: true,
    });

    this.advanceDeathPipeline();
  }

  private killPlayer(
    seat: number,
    cause: DeathCause,
    options: { allowDeathSkill: boolean; addLastWords: boolean }
  ): void {
    const player = this.getPlayer(seat);
    if (!player || !player.isAlive) {
      return;
    }

    player.isAlive = false;
    player.deathCause = cause;
    player.deathDay = this.state.day;
    this.state.deathHistory.push({ day: this.state.day, seat, cause });

    if (this.state.sheriffSeat === seat) {
      this.state.pendingSheriffHandover = true;
    }

    if (options.addLastWords && !this.state.lastWordsQueue.includes(seat)) {
      this.state.lastWordsQueue.push(seat);
    }

    if (options.allowDeathSkill) {
      if (player.role === 'hunter' && canHunterShoot(cause, this.state.rules)) {
        this.state.pendingDeathSkillQueue.push({
          skillType: 'hunter',
          seat,
          reason: '獵人出局，可選擇開槍帶走一名存活玩家或壓槍不開',
        });
      } else if (player.role === 'black_wolf_king' && canBlackWolfShoot(cause, this.state.rules)) {
        this.state.pendingDeathSkillQueue.push({
          skillType: 'black_wolf_king',
          seat,
          reason: '黑狼王出局，可選擇翻牌帶走一名存活玩家或放棄',
        });
      }
    }

    // Trigger Wolf Beauty charm link when Wolf Beauty dies
    if (player.role === 'wolf_beauty' && this.state.wolfBeautyLastCharmedSeat !== null) {
      const charmed = this.getPlayer(this.state.wolfBeautyLastCharmedSeat);
      if (charmed && charmed.isAlive) {
        this.addEvent(
          'skill',
          `狼美人（${seat}號）出局，被魅惑的 ${charmed.seat} 號玩家隨之殉情出局！`,
          [seat, charmed.seat],
          true
        );
        this.killPlayer(charmed.seat, 'wolf_beauty_link', {
          allowDeathSkill: true,
          addLastWords: options.addLastWords,
        });
      }
    }
  }

  private advanceDeathPipeline(): void {
    const victory = checkVictory(this.state.players, this.state.rules);
    if (victory.winner) {
      this.finishGame(victory.winner, victory.reason);
      return;
    }

    if (this.state.pendingDeathSkillQueue.length > 0) {
      const nextSkill = this.state.pendingDeathSkillQueue.shift()!;
      this.state.pendingSkill = nextSkill;
      const skillPhase: GamePhase =
        this.state.deathContext === 'night' ? 'NIGHT_DEATH_SKILL' : 'DAY_DEATH_SKILL';
      this.setPhase(skillPhase);
      this.emitChange();
      return;
    }

    if (this.state.lastWordsQueue.length > 0) {
      this.state.currentSpeakerSeat = this.state.lastWordsQueue[0];
      this.setPhase('LAST_WORDS');
      this.emitChange();
      return;
    }

    if (this.state.pendingSheriffHandover && this.state.sheriffSeat !== null) {
      this.state.pendingSkill = {
        skillType: 'sheriff_handover',
        seat: this.state.sheriffSeat,
        reason: '原警長出局，請選擇將警徽移交給存活玩家或撕毀警徽',
      };
      this.setPhase('SHERIFF_HANDOVER');
      this.emitChange();
      return;
    }

    if (this.state.resumePhaseAfterHandover) {
      const resume = this.state.resumePhaseAfterHandover;
      this.state.resumePhaseAfterHandover = null;
      if (resume === 'DAY_SPEECH') {
        if (this.state.currentSpeakerSeat === null) {
          this.enterDayVote();
        } else {
          this.setPhase('DAY_SPEECH');
          this.emitChange();
        }
        return;
      }
    }

    if (this.state.deathContext === 'night') {
      this.state.deathContext = null;
      this.enterDaySpeech();
      return;
    }

    this.state.deathContext = null;
    this.enterNight(this.state.day + 1);
  }

  private electSheriff(seat: number, message: string): void {
    const player = this.getPlayer(seat);
    if (player) {
      player.isSheriff = true;
    }
    this.state.sheriffSeat = seat;
    this.state.sheriffDone = true;
    this.state.playerStats[seat].wasSheriff = true;
    this.state.sheriffHistory.push({
      day: this.state.day,
      event: 'elected',
      toSeat: seat,
      note: message,
    });
    this.addEvent('sheriff', message, [seat], true);
  }

  private destroySheriffBadge(
    message: string,
    eventType: 'lost' | 'no_contest',
    fromSeat?: number
  ): void {
    if (this.state.sheriffSeat !== null) {
      const prev = this.getPlayer(this.state.sheriffSeat);
      if (prev) {
        prev.isSheriff = false;
      }
    }
    this.state.sheriffSeat = null;
    this.state.sheriffBadgeDestroyed = true;
    this.state.sheriffDone = true;
    this.state.sheriffHistory.push({
      day: this.state.day,
      event: eventType,
      fromSeat: fromSeat ?? null,
      toSeat: null,
      note: message,
    });
    this.addEvent('sheriff', message, fromSeat ? [fromSeat] : [], true);
  }

  private finishGame(winner: Camp, reason: string): void {
    this.state.winner = winner;
    this.state.winReason = reason;
    this.state.endedAt = Date.now();
    this.state.currentSpeakerSeat = null;
    this.state.pendingSkill = null;
    this.state.pendingDeathSkillQueue = [];
    this.state.lastWordsQueue = [];
    this.state.currentNightWolfTarget = null;
    this.addEvent('system', `遊戲結束！${reason}`, [], true);
    this.setPhase('GAME_OVER');
    this.state.gameOverSummary = this.buildGameOverSummary(winner, reason);
    this.emitChange();
  }

  private buildGameOverSummary(winner: Camp, reason: string): GameOverSummary {
    const board = BOARDS[this.state.boardId];
    const players: GameOverPlayerSummary[] = this.state.players.map((p) => {
      const st = this.state.playerStats[p.seat];
      const survivalDays = p.isAlive ? this.state.day : (p.deathDay ?? this.state.day);
      const winBonus = p.camp === winner ? 30 : 0;
      const mvpScore =
        winBonus +
        survivalDays * 5 +
        st.correctVotesOnWolf * 10 +
        st.skillsUsed * 10 +
        (st.wasSheriff ? 5 : 0) +
        Math.min(st.speechesCount, 5) * 2;

      return {
        seat: p.seat,
        name: p.name,
        avatarId: p.avatarId,
        isAI: p.isAI,
        voiceId: p.voiceId,
        role: p.role,
        camp: p.camp,
        isAlive: p.isAlive,
        deathCause: p.deathCause,
        deathDay: p.deathDay,
        wasSheriff: st.wasSheriff,
        stats: {
          survivalDays,
          votesCast: st.votesCast,
          correctVotesOnWolf: st.correctVotesOnWolf,
          skillsUsed: st.skillsUsed,
          speechesCount: st.speechesCount,
          mvpScore,
        },
      };
    });

    const thiefReveal =
      this.state.thiefInfo && this.state.thiefChosenRole && this.state.thiefBuriedRole
        ? {
            originalSeat: this.state.thiefInfo.thiefSeat,
            options: this.state.thiefInfo.options,
            chosenRole: this.state.thiefChosenRole,
            buriedRole: this.state.thiefBuriedRole,
          }
        : null;

    return {
      gameId: this.state.gameId,
      boardId: this.state.boardId,
      boardName: board.name,
      winner,
      winReason: reason,
      totalDays: this.state.day,
      startedAt: this.state.startedAt,
      endedAt: this.state.endedAt ?? Date.now(),
      players,
      thiefReveal,
      voteHistory: [...this.state.voteHistory],
      deathHistory: [...this.state.deathHistory],
      sheriffHistory: [...this.state.sheriffHistory],
      events: [...this.state.events],
    };
  }

  // ============================================================================
  // Helpers
  // ============================================================================

  private getPlayer(seat: number): ServerPlayer | undefined {
    return this.state.players.find((p) => p.seat === seat);
  }

  private getValidWolfBeautyTargets(selfSeat: number): number[] {
    return this.state.players
      .filter(
        (p) =>
          p.isAlive &&
          canWolfBeautyCharm(p.seat, this.state.wolfBeautyLastCharmedSeat, selfSeat)
      )
      .map((p) => p.seat);
  }

  private rotateFromRandom(seats: number[]): number[] {
    if (seats.length <= 1) return [...seats];
    const sorted = [...seats].sort((a, b) => a - b);
    const startIdx = Math.floor(Math.random() * sorted.length);
    return [...sorted.slice(startIdx), ...sorted.slice(0, startIdx)];
  }

  private setPhase(phase: GamePhase): void {
    this.state.phase = phase;
    this.resetDeadline();
  }

  private resetDeadline(): void {
    this.state.phaseDeadline = null;
  }

  private addEvent(
    type: GameEvent['type'],
    text: string,
    involvedSeats: number[],
    isPublic: boolean
  ): void {
    this.state.events.push({
      id: this.nextId('evt'),
      day: this.state.day,
      phase: this.state.phase,
      type,
      text,
      involvedSeats: involvedSeats.length > 0 ? involvedSeats : undefined,
      timestamp: Date.now(),
      isPublic,
    });
  }

  private nextId(prefix: string): string {
    this.idCounter++;
    return `${prefix}_${Date.now()}_${this.idCounter}`;
  }

  private emitChange(): void {
    if (this.onStateChange) {
      this.onStateChange(this);
    }
  }
}

export { ROLES_MAP };
