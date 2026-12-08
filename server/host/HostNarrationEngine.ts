import { BOARDS } from '../../shared/boards';
import { estimateSpeechDurationMs } from '../../shared/voices';
import type {
  BoardId,
  Camp,
  DeathCause,
  GameEvent,
  GamePhase,
  HostNarrationCue,
  HostNarrationEventType,
  RoleId,
  RuleModules,
  VoteRoundRecord,
} from '../../shared/types';

export interface RoleNarrationDefinition {
  roleKey: string;
  displayName: string;
  phase?: GamePhase;
  nightOrder: number;
  openText: string;
  closeText: string;
  isEnabled?: (rules: RuleModules) => boolean;
  matchesActiveRoles?: (activeRoles: ReadonlySet<string>) => boolean;
}

const WOLF_FAMILY_ROLES = new Set<string>([
  'werewolf',
  'black_wolf_king',
  'white_wolf_king',
  'wolf_beauty',
  'mechanical_wolf',
]);

/**
 * Extensible role-narration registry keyed by roleKey.
 * Future boards/roles (e.g. mechanical_wolf, psychic) plug in here without changing engine flow.
 */
export const ROLE_NIGHT_NARRATION: Record<string, RoleNarrationDefinition> = {
  thief: {
    roleKey: 'thief',
    displayName: '盜賊',
    phase: 'THIEF_SELECTION',
    nightOrder: 0,
    openText: '盜賊請睜眼，請檢視兩張底牌並選擇本局身分。',
    closeText: '盜賊請閉眼，本局身分已確認完畢。',
    isEnabled: (rules) => rules.hasThief,
  },
  werewolf: {
    roleKey: 'werewolf',
    displayName: '狼人',
    phase: 'NIGHT_WOLF',
    nightOrder: 10,
    openText: '狼人請睜眼，請確認同伴並選擇今晚要襲擊的玩家。',
    closeText: '狼人請閉眼。',
    matchesActiveRoles: (activeRoles) => {
      for (const role of WOLF_FAMILY_ROLES) {
        if (activeRoles.has(role)) return true;
      }
      return false;
    },
  },
  mechanical_wolf: {
    roleKey: 'mechanical_wolf',
    displayName: '機械狼',
    nightOrder: 15,
    openText: '機械狼請睜眼，請選擇今晚要學習技能的目標。',
    closeText: '機械狼請閉眼。',
  },
  wolf_beauty: {
    roleKey: 'wolf_beauty',
    displayName: '狼美人',
    phase: 'NIGHT_WOLF_BEAUTY',
    nightOrder: 20,
    openText: '狼美人請睜眼，請選擇今晚要魅惑的玩家。',
    closeText: '狼美人請閉眼。',
    isEnabled: (rules) => rules.wolfBeautyCanCharm,
  },
  seer: {
    roleKey: 'seer',
    displayName: '預言家',
    phase: 'NIGHT_SEER',
    nightOrder: 30,
    openText: '預言家請睜眼，請選擇今晚要查驗身分的玩家。',
    closeText: '預言家請閉眼。',
  },
  psychic: {
    roleKey: 'psychic',
    displayName: '通靈師',
    nightOrder: 35,
    openText: '通靈師請睜眼，請選擇今晚要查驗身分的玩家。',
    closeText: '通靈師請閉眼。',
  },
  witch: {
    roleKey: 'witch',
    displayName: '女巫',
    phase: 'NIGHT_WITCH',
    nightOrder: 40,
    // Public cue strictly never reveals tonight's victim seat (delivered privately via privateHostCue)
    openText: '女巫請睜眼，請選擇是否使用藥劑。',
    closeText: '女巫請閉眼。',
  },
  guard: {
    roleKey: 'guard',
    displayName: '守衛',
    phase: 'NIGHT_GUARD',
    nightOrder: 50,
    openText: '守衛請睜眼，請選擇今晚要守護的玩家。',
    closeText: '守衛請閉眼。',
  },
};

const NIGHT_PHASE_TO_ROLE_KEY: Partial<Record<GamePhase, string>> = {
  NIGHT_WOLF: 'werewolf',
  NIGHT_WOLF_BEAUTY: 'wolf_beauty',
  NIGHT_SEER: 'seer',
  NIGHT_WITCH: 'witch',
  NIGHT_GUARD: 'guard',
};

const BUILTIN_ROLE_IDS = new Set<RoleId>([
  'werewolf',
  'black_wolf_king',
  'white_wolf_king',
  'wolf_beauty',
  'seer',
  'witch',
  'hunter',
  'guard',
  'idiot',
  'knight',
  'villager',
  'thief',
]);

function isNightRolePhase(phase: GamePhase | null): boolean {
  return (
    phase === 'NIGHT_START' ||
    phase === 'NIGHT_WOLF' ||
    phase === 'NIGHT_WOLF_BEAUTY' ||
    phase === 'NIGHT_SEER' ||
    phase === 'NIGHT_WITCH' ||
    phase === 'NIGHT_GUARD'
  );
}

function isSpeechPhase(phase: GamePhase | null): boolean {
  return (
    phase === 'SHERIFF_SPEECH' ||
    phase === 'SHERIFF_PK_SPEECH' ||
    phase === 'DAY_SPEECH' ||
    phase === 'DAY_PK_SPEECH' ||
    phase === 'LAST_WORDS'
  );
}

function formatSeatList(seats: number[]): string {
  return seats.map((s) => `${s} 號`).join('、');
}

export function getNightNarrationSequence(
  activeRoles: Iterable<string>,
  rules: RuleModules,
  registry: Record<string, RoleNarrationDefinition> = ROLE_NIGHT_NARRATION
): RoleNarrationDefinition[] {
  const activeSet = new Set(activeRoles);
  return Object.values(registry)
    .filter((def) => {
      if (def.roleKey === 'thief') return false;
      if (def.isEnabled && !def.isEnabled(rules)) return false;
      if (def.matchesActiveRoles) return def.matchesActiveRoles(activeSet);
      return activeSet.has(def.roleKey);
    })
    .sort((a, b) => a.nightOrder - b.nightOrder);
}

export interface HostNarrationStateSnapshot {
  boardId: BoardId;
  rules: RuleModules;
  phase: GamePhase;
  day: number;
  players?: Array<{ seat: number; role?: RoleId; isAlive: boolean }>;
  currentSpeakerSeat: number | null;
  sheriffSeat: number | null;
  sheriffCandidates?: number[];
  events: GameEvent[];
  voteHistory: VoteRoundRecord[];
  deathHistory?: { day: number; seat: number; cause: DeathCause }[];
  winner: Camp | null;
  winReason?: string;
  thiefBuriedRole?: RoleId | null;
}

export interface HostNarrationEngineConfig {
  boardId: BoardId;
  rules: RuleModules;
  activeRoles?: string[];
  customRoleNarrations?: Record<string, RoleNarrationDefinition>;
}

/**
 * Independent, event-driven Host Narration Engine.
 * Produces ordered Traditional Chinese cues from authoritative state snapshots
 * while strictly respecting active board roles, Thief-buried roles, and secret boundaries.
 */
export class HostNarrationEngine {
  private boardId: BoardId;
  private rules: RuleModules;
  private activeRoles: Set<string>;
  private readonly registry: Record<string, RoleNarrationDefinition>;

  private seq = 0;
  private cueCounter = 0;
  private lastPhase: GamePhase | null = null;
  private lastDay = -1;
  private lastSpeakerSeat: number | null = null;
  private lastEventCount = 0;
  private lastVoteHistoryCount = 0;
  private currentNightRole: string | null = null;
  private gameStartedEmitted = false;
  private gameEndedEmitted = false;
  private readonly emittedCues: HostNarrationCue[] = [];

  constructor(config: HostNarrationEngineConfig) {
    this.boardId = config.boardId;
    this.rules = { ...config.rules };
    this.registry = {
      ...ROLE_NIGHT_NARRATION,
      ...(config.customRoleNarrations ?? {}),
    };

    const initialRoles =
      config.activeRoles && config.activeRoles.length > 0
        ? config.activeRoles
        : this.deriveDefaultBoardRoles(config.boardId);
    this.activeRoles = new Set(initialRoles);
  }

  public registerRoleNarration(def: RoleNarrationDefinition): void {
    this.registry[def.roleKey] = def;
  }

  public setActiveRoles(roles: Iterable<string>): void {
    this.activeRoles = new Set(roles);
  }

  public getActiveRoles(): string[] {
    return Array.from(this.activeRoles);
  }

  public getRoleNarration(roleKey: string): RoleNarrationDefinition | null {
    return this.registry[roleKey] ?? null;
  }

  public getNightRoleSequence(): RoleNarrationDefinition[] {
    return getNightNarrationSequence(this.activeRoles, this.rules, this.registry);
  }

  public isRoleActiveInMatch(roleKey: string): boolean {
    const def = this.registry[roleKey];
    if (!def) return this.activeRoles.has(roleKey);
    if (def.isEnabled && !def.isEnabled(this.rules)) return false;
    if (def.matchesActiveRoles) return def.matchesActiveRoles(this.activeRoles);
    return this.activeRoles.has(roleKey);
  }

  public getEmittedCues(): HostNarrationCue[] {
    return this.emittedCues.map((c) => ({ ...c }));
  }

  public getLastSeq(): number {
    return this.seq;
  }

  /**
   * Generates ordered HostNarrationCues for a specific custom/extensible night role step.
   */
  public emitCustomNightRoleCue(
    action: 'start' | 'complete',
    roleKey: string,
    day: number,
    phase: GamePhase = 'NIGHT_START'
  ): HostNarrationCue | null {
    if (!this.isRoleActiveInMatch(roleKey)) {
      return null;
    }
    const def = this.registry[roleKey];
    if (!def) return null;
    const text = action === 'start' ? def.openText : def.closeText;
    const eventType: HostNarrationEventType =
      action === 'start' ? 'ROLE_ACTION_STARTED' : 'ROLE_ACTION_COMPLETED';
    const roleId = BUILTIN_ROLE_IDS.has(roleKey as RoleId) ? (roleKey as RoleId) : undefined;
    const cue = this.createCue({
      eventType,
      day,
      phase,
      roleId,
      text,
      blocking: true,
    });
    this.emittedCues.push(cue);
    return cue;
  }

  /**
   * Processes a game state transition and returns newly generated narration cues in chronological order.
   */
  public processStateTransition(
    snapshot: HostNarrationStateSnapshot,
    explicitActiveRoles?: string[]
  ): HostNarrationCue[] {
    this.boardId = snapshot.boardId;
    this.rules = { ...snapshot.rules };
    this.syncActiveRoles(snapshot, explicitActiveRoles);

    const newCues: HostNarrationCue[] = [];
    const pushCue = (params: {
      eventType: HostNarrationEventType;
      day?: number;
      phase?: GamePhase;
      roleId?: RoleId;
      text: string;
      blocking?: boolean;
    }) => {
      const cue = this.createCue({
        eventType: params.eventType,
        day: params.day ?? snapshot.day,
        phase: params.phase ?? snapshot.phase,
        roleId: params.roleId,
        text: params.text,
        blocking: params.blocking ?? true,
      });
      this.emittedCues.push(cue);
      newCues.push(cue);
    };

    const prevPhase = this.lastPhase;
    const prevDay = this.lastDay;
    const prevSpeaker = this.lastSpeakerSeat;
    const phaseChanged = prevPhase !== snapshot.phase;

    // 1. Game start cue
    if (!this.gameStartedEmitted && snapshot.phase !== 'WAITING') {
      this.gameStartedEmitted = true;
      const board = BOARDS[snapshot.boardId];
      const boardName = board?.name ?? snapshot.boardId;
      pushCue({
        eventType: 'GAME_STARTED',
        text: `歡迎來到《Werewolf Arena》，本局採用〈${boardName}〉，共十位玩家就座，身分已派發完畢。`,
      });
    }

    // 2. Thief completion (when transitioning out of THIEF_SELECTION)
    if (prevPhase === 'THIEF_SELECTION' && snapshot.phase !== 'THIEF_SELECTION' && this.rules.hasThief) {
      const thiefDef = this.registry.thief;
      pushCue({
        eventType: 'THIEF_COMPLETED',
        roleId: 'thief',
        text: thiefDef?.closeText ?? '盜賊請閉眼，本局身分已確認完畢。',
      });
    }

    // 3. New VoteRoundRecord entries (Day vote / Day PK vote)
    const newVotes = snapshot.voteHistory.slice(this.lastVoteHistoryCount);
    this.lastVoteHistoryCount = snapshot.voteHistory.length;
    for (const vote of newVotes) {
      if (vote.phase === 'DAY_VOTE' || vote.phase === 'DAY_PK_VOTE') {
        let text: string;
        if (vote.resultSeat !== null) {
          text = `投票結束，${vote.resultSeat} 號玩家獲得最高票。`;
        } else if (vote.isTie && vote.tiedSeats && vote.tiedSeats.length > 0) {
          text = `投票結束，${formatSeatList(vote.tiedSeats)}玩家出現平票。`;
        } else {
          text = '投票結束，無人得票，今天無人被放逐。';
        }
        pushCue({
          eventType: 'VOTING_COMPLETED',
          day: vote.day,
          phase: vote.phase,
          text,
        });
      }
    }

    // 4. Close previous night role if night role changed or night ended
    const incomingNightRole = NIGHT_PHASE_TO_ROLE_KEY[snapshot.phase] ?? null;
    if (
      this.currentNightRole !== null &&
      (snapshot.phase !== prevPhase || snapshot.day !== prevDay) &&
      this.currentNightRole !== incomingNightRole
    ) {
      const prevDef = this.registry[this.currentNightRole];
      if (prevDef) {
        const prevRoleId = BUILTIN_ROLE_IDS.has(this.currentNightRole as RoleId)
          ? (this.currentNightRole as RoleId)
          : undefined;
        pushCue({
          eventType: 'ROLE_ACTION_COMPLETED',
          day: prevDay >= 0 ? prevDay : snapshot.day,
          phase: prevPhase ?? snapshot.phase,
          roleId: prevRoleId,
          text: prevDef.closeText,
        });
      }
      this.currentNightRole = null;
    }

    // 5. Dawn transition when exiting night into any morning/day/sheriff/game-over phase
    const exitedNight =
      isNightRolePhase(prevPhase) &&
      !isNightRolePhase(snapshot.phase) &&
      snapshot.phase !== 'WAITING' &&
      snapshot.phase !== 'ROLE_ASSIGNMENT';

    if (exitedNight && snapshot.phase !== 'GAME_OVER') {
      pushCue({
        eventType: 'DAWN_STARTED',
        text: '天亮了，所有玩家請睜眼。',
      });
    }

    // 6. Process newly added authoritative events in chronological order
    const newEvents = snapshot.events.slice(this.lastEventCount);
    this.lastEventCount = snapshot.events.length;
    for (const ev of newEvents) {
      const cueSpec = this.mapEventToCue(ev);
      if (cueSpec) {
        pushCue({
          eventType: cueSpec.eventType,
          day: ev.day,
          phase: ev.phase,
          roleId: cueSpec.roleId,
          text: cueSpec.text,
        });
      }
    }

    // 7. Game Over short-circuit (after closing/revealing if needed, emit GAME_ENDED)
    if (snapshot.phase === 'GAME_OVER') {
      if (!this.gameEndedEmitted) {
        this.gameEndedEmitted = true;
        const campLabel = snapshot.winner === 'good' ? '好人陣營' : '狼人陣營';
        const reason = snapshot.winReason ? ` ${snapshot.winReason}` : '';
        pushCue({
          eventType: 'GAME_ENDED',
          text: `遊戲結束，${campLabel}獲得勝利！${reason}`.trim(),
        });
      }
      this.lastPhase = snapshot.phase;
      this.lastDay = snapshot.day;
      this.lastSpeakerSeat = snapshot.currentSpeakerSeat;
      return newCues;
    }

    // 8. Phase-entry cues
    if (phaseChanged || snapshot.day !== prevDay) {
      switch (snapshot.phase) {
        case 'THIEF_SELECTION': {
          if (this.rules.hasThief) {
            const thiefDef = this.registry.thief;
            pushCue({
              eventType: 'THIEF_STARTED',
              roleId: 'thief',
              text: thiefDef?.openText ?? '盜賊請睜眼，請檢視兩張底牌並選擇本局身分。',
            });
          }
          break;
        }

        case 'NIGHT_START':
        case 'NIGHT_WOLF':
        case 'NIGHT_WOLF_BEAUTY':
        case 'NIGHT_SEER':
        case 'NIGHT_WITCH':
        case 'NIGHT_GUARD': {
          const enteredNight = !isNightRolePhase(prevPhase) || snapshot.day !== prevDay;
          if (enteredNight) {
            pushCue({
              eventType: 'NIGHT_STARTED',
              text: '天黑了，請所有玩家閉眼。',
            });
          }
          if (incomingNightRole && this.isRoleActiveInMatch(incomingNightRole)) {
            const def = this.registry[incomingNightRole];
            if (def) {
              this.currentNightRole = incomingNightRole;
              const roleId = BUILTIN_ROLE_IDS.has(incomingNightRole as RoleId)
                ? (incomingNightRole as RoleId)
                : undefined;
              pushCue({
                eventType: 'ROLE_ACTION_STARTED',
                roleId,
                text: def.openText,
              });
            }
          }
          break;
        }

        case 'SHERIFF_SIGNUP': {
          pushCue({
            eventType: 'SHERIFF_ELECTION_STARTED',
            text: '現在進入警長競選報名階段，有意參選警長的玩家請舉手報名。',
          });
          break;
        }

        case 'SHERIFF_SPEECH': {
          pushCue({
            eventType: 'SHERIFF_SPEECH_STARTED',
            text: '警長競選報名結束，現在依序進行候選人發言。',
          });
          break;
        }

        case 'SHERIFF_PK_SPEECH': {
          pushCue({
            eventType: 'SHERIFF_SPEECH_STARTED',
            text: '警長投票出現平票，現在進入平票候選人發言階段。',
          });
          break;
        }

        case 'SHERIFF_VOTE': {
          pushCue({
            eventType: 'SHERIFF_VOTE_STARTED',
            text: '候選人發言結束，請未參選的玩家投票選出本局警長。',
          });
          break;
        }

        case 'SHERIFF_PK_VOTE': {
          pushCue({
            eventType: 'SHERIFF_VOTE_STARTED',
            text: '候選人發言結束，請進行警長平票決選投票。',
          });
          break;
        }

        case 'DAY_SPEECH': {
          pushCue({
            eventType: 'DAY_SPEECH_STARTED',
            text: `現在進入第 ${snapshot.day} 天白天發言階段。`,
          });
          break;
        }

        case 'DAY_PK_SPEECH': {
          pushCue({
            eventType: 'DAY_SPEECH_STARTED',
            text: '投票出現平票，現在進入平票玩家發言階段。',
          });
          break;
        }

        case 'DAY_VOTE': {
          pushCue({
            eventType: 'VOTING_STARTED',
            text: '發言結束，現在開始放逐投票，請投給懷疑的玩家。',
          });
          break;
        }

        case 'DAY_PK_VOTE': {
          pushCue({
            eventType: 'VOTING_STARTED',
            text: '發言結束，現在進行平票放逐決選投票。',
          });
          break;
        }

        default:
          break;
      }
    }

    // 9. Speaker transition cues
    if (isSpeechPhase(snapshot.phase) && snapshot.currentSpeakerSeat !== null) {
      const nextSeat = snapshot.currentSpeakerSeat;
      const speakerChanged = phaseChanged || prevSpeaker !== nextSeat;
      if (speakerChanged) {
        const sameSpeechSequence = !phaseChanged && prevSpeaker !== null && prevSpeaker !== nextSeat;
        let text: string;
        if (snapshot.phase === 'LAST_WORDS') {
          text = sameSpeechSequence
            ? `${prevSpeaker} 號玩家遺言結束，接下來請 ${nextSeat} 號玩家發表遺言。`
            : `請 ${nextSeat} 號玩家發表遺言。`;
        } else if (sameSpeechSequence) {
          text = `${prevSpeaker} 號玩家發言結束，接下來請 ${nextSeat} 號玩家發言。`;
        } else {
          text = `請 ${nextSeat} 號玩家開始發言。`;
        }

        pushCue({
          eventType: 'PLAYER_SPEECH_STARTED',
          text,
        });
      }
    }

    this.lastPhase = snapshot.phase;
    this.lastDay = snapshot.day;
    this.lastSpeakerSeat = snapshot.currentSpeakerSeat;
    return newCues;
  }

  private mapEventToCue(
    ev: GameEvent
  ): { eventType: HostNarrationEventType; roleId?: RoleId; text: string } | null {
    if (ev.type === 'peaceful_night') {
      return {
        eventType: 'DEATHS_REVEALED',
        text: '昨晚是平安夜，無人出局。',
      };
    }

    if (ev.type === 'death') {
      const seats = ev.involvedSeats ?? [];
      if (ev.text.includes('昨晚')) {
        return {
          eventType: 'DEATHS_REVEALED',
          text:
            seats.length > 0
              ? `昨晚的結果已經公布，出局的是 ${formatSeatList(seats)}玩家。`
              : '昨晚的結果已經公布。',
        };
      }
      if (ev.text.includes('放逐出局') && seats.length > 0) {
        return {
          eventType: 'PLAYER_ELIMINATED',
          text: `${formatSeatList(seats)}玩家被投票放逐出局。`,
        };
      }
      return null;
    }

    if (ev.type === 'sheriff') {
      const seats = ev.involvedSeats ?? [];
      if (ev.text.includes('當選警長') && seats.length > 0) {
        return {
          eventType: 'SHERIFF_RESULT',
          text: `警長競選結果公布，由 ${seats[0]} 號玩家當選本局警長。`,
        };
      }
      if (ev.text.includes('移交給') && seats.length >= 2) {
        return {
          eventType: 'SHERIFF_RESULT',
          text: `原警長 ${seats[0]} 號玩家將警徽移交給 ${seats[1]} 號玩家。`,
        };
      }
      if (ev.text.includes('警徽流失')) {
        return {
          eventType: 'SHERIFF_RESULT',
          text: '警徽流失，本局後續將不再設有警長。',
        };
      }
      return null;
    }

    if (ev.type === 'skill') {
      // Thief completion is handled cleanly on THIEF_SELECTION -> NIGHT transition
      if (ev.text.includes('盜賊')) {
        return null;
      }

      const seats = ev.involvedSeats ?? [];
      if (ev.text.includes('白狼王') && ev.text.includes('自爆')) {
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'white_wolf_king',
          text:
            seats.length >= 2
              ? `白狼王 ${seats[0]} 號玩家翻牌自爆，帶走 ${seats[1]} 號玩家，立即進入黑夜！`
              : ev.text,
        };
      }
      if (ev.text.includes('騎士') && ev.text.includes('決鬥')) {
        const won = ev.text.includes('中劍出局');
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'knight',
          text:
            seats.length >= 2
              ? won
                ? `騎士 ${seats[0]} 號玩家翻牌與 ${seats[1]} 號玩家決鬥成功，狼人中劍出局，立即進入黑夜！`
                : `騎士 ${seats[0]} 號玩家翻牌與 ${seats[1]} 號玩家決鬥失敗，騎士翻牌出局！`
              : ev.text,
        };
      }
      if (ev.text.includes('獵人')) {
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'hunter',
          text:
            ev.text.includes('壓槍') || ev.text.includes('不開槍')
              ? `獵人 ${seats[0] ?? ''} 號玩家選擇不開槍。`.replace(/\s+號/, ' 號')
              : seats.length >= 2
                ? `獵人 ${seats[0]} 號玩家翻牌開槍，帶走 ${seats[1]} 號玩家！`
                : ev.text,
        };
      }
      if (ev.text.includes('黑狼王')) {
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'black_wolf_king',
          text:
            ev.text.includes('放棄')
              ? `黑狼王 ${seats[0] ?? ''} 號玩家選擇不發動帶人技能。`.replace(/\s+號/, ' 號')
              : seats.length >= 2
                ? `黑狼王 ${seats[0]} 號玩家翻牌帶走了 ${seats[1]} 號玩家！`
                : ev.text,
        };
      }
      if (ev.text.includes('傻瓜')) {
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'idiot',
          text:
            seats.length >= 1
              ? `${seats[0]} 號玩家翻牌亮出傻瓜身分，免疫本次放逐並失去後續投票權。`
              : ev.text,
        };
      }
      if (ev.text.includes('狼美人') && ev.text.includes('殉情')) {
        return {
          eventType: 'SPECIAL_SKILL_TRIGGERED',
          roleId: 'wolf_beauty',
          text:
            seats.length >= 2
              ? `狼美人 ${seats[0]} 號玩家出局，被魅惑的 ${seats[1]} 號玩家隨之殉情出局！`
              : ev.text,
        };
      }
      return {
        eventType: 'SPECIAL_SKILL_TRIGGERED',
        text: ev.text,
      };
    }

    return null;
  }

  private syncActiveRoles(
    snapshot: HostNarrationStateSnapshot,
    explicitActiveRoles?: string[]
  ): void {
    if (explicitActiveRoles && explicitActiveRoles.length > 0) {
      this.activeRoles = new Set(explicitActiveRoles);
      return;
    }

    if (snapshot.players && snapshot.players.some((p) => p.role !== undefined)) {
      const roles = new Set<string>();
      for (const p of snapshot.players) {
        if (p.role) {
          roles.add(p.role);
        }
      }
      if (snapshot.thiefBuriedRole) {
        // Ensure a role buried by Thief is never mistakenly considered active
        roles.delete(snapshot.thiefBuriedRole);
      }
      if (roles.size > 0) {
        this.activeRoles = roles;
      }
    }
  }

  private deriveDefaultBoardRoles(boardId: BoardId): string[] {
    const board = BOARDS[boardId];
    if (!board) return [];
    const roles: string[] = [];
    for (const entry of board.roles) {
      roles.push(entry.roleId);
    }
    if (this.rules.hasThief && !roles.includes('thief')) {
      roles.push('thief');
    }
    return roles;
  }

  private createCue(params: {
    eventType: HostNarrationEventType;
    day: number;
    phase: GamePhase;
    roleId?: RoleId;
    text: string;
    blocking: boolean;
  }): HostNarrationCue {
    this.seq += 1;
    this.cueCounter += 1;
    const createdAt = Date.now();
    return {
      id: `host-cue-${this.seq}-${this.cueCounter}-${createdAt}`,
      seq: this.seq,
      eventType: params.eventType,
      day: params.day,
      phase: params.phase,
      ...(params.roleId ? { roleId: params.roleId } : {}),
      text: params.text,
      audioUrl: null,
      estimatedDurationMs: estimateSpeechDurationMs(params.text, 0.94),
      blocking: params.blocking,
      createdAt,
    };
  }
}
