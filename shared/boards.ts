import type { BoardConfig, BoardId, RuleModules } from './types';

export const DEFAULT_RULE_MODULES: RuleModules = {
  hasSheriff: false,
  sheriffVoteWeight: 1.5,
  voteDisclosureMode: 'live_public',
  hasThief: false,
  thiefMustPickWolf: true,
  winCondition: 'side_kill',
  witchCanSelfSave: 'first_night_only',
  witchSameNightBothPotions: false,
  sameGuardSameSaveDies: true,
  guardConsecutiveSameTarget: false,
  wolfCanEmptyKill: true,
  blackWolfKingCanShootOnExile: true,
  blackWolfKingCanShootOnNightDeath: true,
  whiteWolfKingSelfDestruct: false,
  whiteWolfBlocksHunter: true,
  idiotRevealsOnExile: false,
  knightCanDuel: false,
  wolfBeautyCanCharm: false,
};

export const BOARDS: Record<BoardId, BoardConfig> = {
  classic_guard: {
    id: 'classic_guard',
    name: '經典預女獵守',
    subtitle: 'Board A · 黃金平衡入門局',
    difficulty: '新手入門',
    difficultyStars: 2,
    tagline: '最經典的 10 人標準陣容，規則直覺、邏輯清楚、適合所有人快速上手。',
    description:
      '採用狼人殺最經典的「預言家、女巫、獵人、守衛」四神配置對抗三隻狼人。好人方有完整的查驗、解救與毒殺、守護與出局帶人能力；狼隊則靠白天偽裝發言與投票說服力爭取勝利。非常適合專注在純粹的發言邏輯與推理。',
    features: [
      '3 狼人 vs 預言家・女巫・獵人・守衛 + 3 平民',
      '無複雜特殊技能，專注觀察發言與投票邏輯',
      '女巫解藥首夜可自救，若女巫救人與守衛保護同一人則該玩家仍出局',
      '可自由設定是否開啟警長競選，預設即時公開投票進度',
    ],
    accentColor: '#38bdf8',
    totalPlayers: 10,
    roles: [
      { roleId: 'werewolf', count: 3 },
      { roleId: 'seer', count: 1 },
      { roleId: 'witch', count: 1 },
      { roleId: 'hunter', count: 1 },
      { roleId: 'guard', count: 1 },
      { roleId: 'villager', count: 3 },
    ],
    defaultRules: {
      ...DEFAULT_RULE_MODULES,
      hasSheriff: false,
      voteDisclosureMode: 'live_public',
      hasThief: false,
      sameGuardSameSaveDies: true,
    },
  },

  yule_thief_sheriff: {
    id: 'yule_thief_sheriff',
    name: '凹嗚警長盜賊局',
    subtitle: 'Board B · 《娛樂百分百》風格 10 人版',
    difficulty: '經典進階',
    difficultyStars: 3,
    tagline: '開局盜賊二選一埋底牌！結合黑狼王、傻瓜與首日警長競選的綜藝高張力賽局。',
    description:
      '致敬《娛樂百分百》凹嗚狼人殺經典 10 人警長盜賊局！12 張牌庫在發完 10 個座位後保留 2 張底牌，盜賊玩家於首夜前檢視並二選一（預設見狼必選狼），確保最終場上恆為 10 人且不出現重複神職。首日白天並開啟警長競選，黑狼王與傻瓜讓投票充滿戲劇張力！',
    features: [
      '開局盜賊機制：從 12 張牌池中保證不會兩張底牌都是狼，二選一後嚴格維持 10 人',
      '核心卡池：黑狼王、2 狼人、預言家、女巫、獵人、傻瓜、4 平民、盜賊（共 12 張）',
      '首日開啟警長競選（1.5 票權重・可移交或撕毀警徽）',
      '黑狼王出局可帶走一人（被毒除外）；傻瓜被放逐會翻牌免死並失去投票權',
    ],
    accentColor: '#d4af37',
    totalPlayers: 10,
    // Display standard 10-player target shape + Thief pool explanation
    roles: [
      { roleId: 'black_wolf_king', count: 1 },
      { roleId: 'werewolf', count: 2 },
      { roleId: 'seer', count: 1 },
      { roleId: 'witch', count: 1 },
      { roleId: 'hunter', count: 1 },
      { roleId: 'idiot', count: 1 },
      { roleId: 'villager', count: 3 },
    ],
    thiefPool: {
      baseRoles: [
        { roleId: 'black_wolf_king', count: 1 },
        { roleId: 'werewolf', count: 2 },
        { roleId: 'seer', count: 1 },
        { roleId: 'witch', count: 1 },
        { roleId: 'hunter', count: 1 },
        { roleId: 'idiot', count: 1 },
        { roleId: 'villager', count: 4 },
        { roleId: 'thief', count: 1 },
      ],
      description:
        '系統自 12 張牌池發牌：盜賊必發給其中一名玩家，另 9 位玩家發 9 張牌，剩餘 2 張底牌不會同時出現 2 張狼牌。盜賊二選一後埋下 1 張底牌，最終 10 人進場且絕無重複神職。',
    },
    defaultRules: {
      ...DEFAULT_RULE_MODULES,
      hasSheriff: true,
      sheriffVoteWeight: 1.5,
      voteDisclosureMode: 'voters_only',
      hasThief: true,
      thiefMustPickWolf: true,
      blackWolfKingCanShootOnExile: true,
      blackWolfKingCanShootOnNightDeath: true,
      idiotRevealsOnExile: true,
    },
  },

  white_wolf_king: {
    id: 'white_wolf_king',
    name: '白狼王特色局',
    subtitle: 'Board C · 爆裂突襲與心理博弈',
    difficulty: '高階博弈',
    difficultyStars: 4,
    tagline: '白狼王隨時準備白天自爆帶走神職，好人必須在隱藏身分與帶隊之間取得平衡。',
    description:
      '由「白狼王」領銜兩隻一般狼人對陣預言家、女巫、獵人、守衛。與黑狼王不同，白狼王在白天發言或警長競選期間可主動翻牌自爆，直接強行帶走一名重要神職並立刻結束白天入夜！若被投票放逐則無法帶走其他人。',
    features: [
      '白狼王 + 2 狼人 vs 預言家・女巫・獵人・守衛 + 3 平民',
      '白狼王規則：僅可於白天主動自爆帶走一人，並立刻結束白天進入黑夜',
      '被白狼王自爆帶走的玩家沒有遺言，且無法觸發獵人開槍',
      '預設開啟警長競選，投票過程僅顯示已投票名單，結算時公開所有票型',
    ],
    accentColor: '#e11d48',
    totalPlayers: 10,
    roles: [
      { roleId: 'white_wolf_king', count: 1 },
      { roleId: 'werewolf', count: 2 },
      { roleId: 'seer', count: 1 },
      { roleId: 'witch', count: 1 },
      { roleId: 'hunter', count: 1 },
      { roleId: 'guard', count: 1 },
      { roleId: 'villager', count: 3 },
    ],
    defaultRules: {
      ...DEFAULT_RULE_MODULES,
      hasSheriff: true,
      sheriffVoteWeight: 1.5,
      voteDisclosureMode: 'voters_only',
      whiteWolfKingSelfDestruct: true,
      whiteWolfBlocksHunter: true,
      sameGuardSameSaveDies: true,
    },
  },

  advanced_knight_mix: {
    id: 'advanced_knight_mix',
    name: '進階混合局・騎士魅影',
    subtitle: 'Board D · 狼美人 × 黑狼王 × 騎士',
    difficulty: '極限燒腦',
    difficultyStars: 5,
    tagline: '狼美人魅惑連死、黑狼王壓迫投票，好人則由騎士在白天發動決鬥一辨真偽。',
    description:
      '專為進階玩家設計的高資訊量混合板子！狼隊派出「狼美人＋黑狼王＋一般狼人」組合，無論夜晚還是放逐都暗藏連鎖危機；好人則以「預言家、女巫、騎士、守衛」迎戰，騎士在白天發言中可隨時翻牌決鬥一名玩家！',
    features: [
      '狼美人 + 黑狼王 + 1 狼人 vs 預言家・女巫・騎士・守衛 + 3 平民',
      '狼美人每晚可魅惑一人（不能連續魅惑同一人），出局時被魅惑者會一併出局',
      '騎士白天可主動翻牌決鬥：選中狼人直接入夜，選中好人則騎士出局',
      '開啟警長競選，預設投票採結算後統一揭曉模式，考驗獨立判斷力',
    ],
    accentColor: '#a855f7',
    totalPlayers: 10,
    roles: [
      { roleId: 'wolf_beauty', count: 1 },
      { roleId: 'black_wolf_king', count: 1 },
      { roleId: 'werewolf', count: 1 },
      { roleId: 'seer', count: 1 },
      { roleId: 'witch', count: 1 },
      { roleId: 'knight', count: 1 },
      { roleId: 'guard', count: 1 },
      { roleId: 'villager', count: 3 },
    ],
    defaultRules: {
      ...DEFAULT_RULE_MODULES,
      hasSheriff: true,
      sheriffVoteWeight: 1.5,
      voteDisclosureMode: 'hidden_until_end',
      blackWolfKingCanShootOnExile: true,
      blackWolfKingCanShootOnNightDeath: true,
      knightCanDuel: true,
      wolfBeautyCanCharm: true,
      sameGuardSameSaveDies: true,
    },
  },
};

export const BOARD_LIST: BoardConfig[] = [
  BOARDS.classic_guard,
  BOARDS.yule_thief_sheriff,
  BOARDS.white_wolf_king,
  BOARDS.advanced_knight_mix,
];

export function getBoardConfig(boardId: BoardId): BoardConfig {
  return BOARDS[boardId];
}

export function validateBoardComposition(board: BoardConfig): {
  valid: boolean;
  totalSeats: number;
  error?: string;
} {
  const totalSeats = board.roles.reduce((sum, entry) => sum + entry.count, 0);
  if (totalSeats !== 10) {
    return {
      valid: false,
      totalSeats,
      error: `板子 ${board.name} 人數錯誤：目前為 ${totalSeats} 人，必須為 10 人`,
    };
  }
  if (board.thiefPool) {
    const poolTotal = board.thiefPool.baseRoles.reduce((sum, entry) => sum + entry.count, 0);
    if (poolTotal !== 12) {
      return {
        valid: false,
        totalSeats,
        error: `盜賊牌池必須為 12 張，目前為 ${poolTotal} 張`,
      };
    }
  }
  return { valid: true, totalSeats };
}
