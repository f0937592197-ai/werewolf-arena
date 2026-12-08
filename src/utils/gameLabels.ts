import type {
  AISpeed,
  DeathCause,
  GamePhase,
  RuleModules,
  VoteDisclosureMode,
} from '@shared/types';

export const DEATH_CAUSE_LABELS: Record<DeathCause, { label: string; short: string; color: string }> = {
  wolf_kill: { label: '遭狼人襲擊出局', short: '被刀', color: '#e11d48' },
  witch_poison: { label: '遭女巫毒藥毒殺', short: '毒殺', color: '#a855f7' },
  same_guard_save: { label: '同守同救奶穿出局', short: '奶穿', color: '#ec4899' },
  exile: { label: '白天投票放逐出局', short: '放逐', color: '#f59e0b' },
  hunter_shot: { label: '遭獵人開槍帶走', short: '獵殺', color: '#fb923c' },
  black_wolf_drag: { label: '遭黑狼王翻牌帶走', short: '狼王槍', color: '#dc2626' },
  white_wolf_destruct: { label: '白狼王自爆出局', short: '自爆', color: '#f43f5e' },
  white_wolf_drag: { label: '遭白狼王自爆帶走', short: '爆帶', color: '#fb7185' },
  knight_duel_win: { label: '遭騎士決鬥斬殺', short: '決鬥斬', color: '#eab308' },
  knight_duel_fail: { label: '騎士決鬥誤傷謝罪', short: '決鬥亡', color: '#94a3b8' },
  wolf_beauty_link: { label: '遭狼美人魅惑殉情', short: '殉情', color: '#f472b6' },
};

export const PHASE_LABELS: Record<GamePhase, { label: string; isNight: boolean }> = {
  WAITING: { label: '等待開始', isNight: false },
  ROLE_ASSIGNMENT: { label: '身份派發', isNight: true },
  THIEF_SELECTION: { label: '盜賊抉擇', isNight: true },
  NIGHT_START: { label: '黑夜降臨', isNight: true },
  NIGHT_WOLF: { label: '狼人行動', isNight: true },
  NIGHT_WOLF_BEAUTY: { label: '狼美人魅惑', isNight: true },
  NIGHT_SEER: { label: '預言家查驗', isNight: true },
  NIGHT_WITCH: { label: '女巫用藥', isNight: true },
  NIGHT_GUARD: { label: '守衛守護', isNight: true },
  NIGHT_RESOLVE: { label: '黑夜結算', isNight: true },
  SHERIFF_SIGNUP: { label: '警長競選報名', isNight: false },
  SHERIFF_SPEECH: { label: '警上競選發言', isNight: false },
  SHERIFF_VOTE: { label: '警長投票', isNight: false },
  SHERIFF_PK_SPEECH: { label: '警長平票 PK 發言', isNight: false },
  SHERIFF_PK_VOTE: { label: '警長 PK 投票', isNight: false },
  DAY_ANNOUNCE: { label: '天亮報死訊', isNight: false },
  NIGHT_DEATH_SKILL: { label: '夜死技能發動', isNight: false },
  LAST_WORDS: { label: '發表遺言', isNight: false },
  SHERIFF_HANDOVER: { label: '移交／撕毀警徽', isNight: false },
  DAY_SPEECH: { label: '白天輪流發言', isNight: false },
  DAY_VOTE: { label: '放逐投票', isNight: false },
  DAY_PK_SPEECH: { label: '平票 PK 發言', isNight: false },
  DAY_PK_VOTE: { label: 'PK 放逐投票', isNight: false },
  DAY_VOTE_RESULT: { label: '投票結算', isNight: false },
  DAY_DEATH_SKILL: { label: '出局技能發動', isNight: false },
  GAME_OVER: { label: '對局結束', isNight: false },
};

export const AI_SPEED_LABELS: Record<AISpeed, { label: string; desc: string }> = {
  fast: { label: '快速', desc: '節奏緊湊，適合高效率推演' },
  normal: { label: '正常', desc: '仿真人思考節奏，最推薦' },
  slow: { label: '慢速', desc: '從容讀條與觀察對話細節' },
};

export const VOTE_DISCLOSURE_MODE_LABELS: Record<
  VoteDisclosureMode,
  { label: string; desc: string }
> = {
  live_public: {
    label: '即時公開票型',
    desc: '投票結束後全員立即看見每位玩家的投票對象',
  },
  voters_only: {
    label: '僅投票者可見',
    desc: '僅有參與投票的存活玩家可看見具體票型',
  },
  hidden_until_end: {
    label: '賽後結算揭曉',
    desc: '對局中僅公布得票數，全場結束後才公開詳細票型',
  },
};

export interface RuleModuleMeta {
  key: keyof RuleModules;
  label: string;
  desc: string;
  type: 'boolean' | 'select';
  options?: { value: string; label: string }[];
  category: '核心機制' | '神職細節' | '狼隊技能';
}

export const RULE_MODULE_META: RuleModuleMeta[] = [
  {
    key: 'hasSheriff',
    label: '警長競選機制',
    desc: '首日白天開啟警長競選，警長擁有 1.5 票權重與發言順序決定權，出局可移交或撕毀警徽。',
    type: 'boolean',
    category: '核心機制',
  },
  {
    key: 'voteDisclosureMode',
    label: '投票結果公開模式',
    desc: '設定放逐與警長投票票型的即時揭露範圍（即時公開／僅投票者可見／賽後結算揭示）。',
    type: 'select',
    options: [
      { value: 'live_public', label: '即時公開票型（全員可見每票投給誰）' },
      { value: 'voters_only', label: '僅投票者可見（只有參與投票者能看見票型）' },
      { value: 'hidden_until_end', label: '暗票模式（僅公布總票數，對局結束才公開票型）' },
    ],
    category: '核心機制',
  },
  {
    key: 'hasThief',
    label: '盜賊開局機制',
    desc: '12 張牌庫發完 10 席後由盜賊從 2 張底牌中二選一並埋掉另 1 張。',
    type: 'boolean',
    category: '核心機制',
  },
  {
    key: 'thiefMustPickWolf',
    label: '盜賊見狼必選狼',
    desc: '若盜賊檢視的 2 張底牌中包含狼人陣營牌，系統將強制要求選擇狼牌。',
    type: 'boolean',
    category: '核心機制',
  },
  {
    key: 'winCondition',
    label: '勝利判定條件',
    desc: '屠邊局：狼隊擊殺所有神職或所有平民即勝；屠城局：需消滅全部好人。',
    type: 'select',
    options: [
      { value: 'side_kill', label: '屠邊制（標準）' },
      { value: 'full_clear', label: '屠城制' },
    ],
    category: '核心機制',
  },
  {
    key: 'witchCanSelfSave',
    label: '女巫解藥自救規則',
    desc: '限制女巫被狼人擊殺時是否可使用解藥自救。',
    type: 'select',
    options: [
      { value: 'first_night_only', label: '僅首夜可自救' },
      { value: 'always', label: '全程可自救' },
      { value: 'never', label: '全程不可自救' },
    ],
    category: '神職細節',
  },
  {
    key: 'witchSameNightBothPotions',
    label: '女巫同夜雙藥',
    desc: '允許女巫在同一晚同時使用解藥與毒藥（預設禁止）。',
    type: 'boolean',
    category: '神職細節',
  },
  {
    key: 'sameGuardSameSaveDies',
    label: '同守同救奶穿',
    desc: '若守衛守護與女巫解藥同時作用於同一名被刀玩家，該玩家仍會出局。',
    type: 'boolean',
    category: '神職細節',
  },
  {
    key: 'guardConsecutiveSameTarget',
    label: '守衛可連守同一人',
    desc: '開啟後守衛可連續兩晚守護同一名玩家（預設不可連守）。',
    type: 'boolean',
    category: '神職細節',
  },
  {
    key: 'idiotRevealsOnExile',
    label: '傻瓜放逐翻牌免死',
    desc: '傻瓜被白天投票放逐時翻牌免疫死亡並保留發言權，但失去投票權。',
    type: 'boolean',
    category: '神職細節',
  },
  {
    key: 'knightCanDuel',
    label: '騎士白天翻牌決鬥',
    desc: '騎士於白天發言階段可主動翻牌與一名玩家決鬥。',
    type: 'boolean',
    category: '神職細節',
  },
  {
    key: 'wolfCanEmptyKill',
    label: '狼人允許空刀',
    desc: '夜晚狼人可選擇不擊殺任何玩家（空刀）以干擾女巫與守衛判斷。',
    type: 'boolean',
    category: '狼隊技能',
  },
  {
    key: 'blackWolfKingCanShootOnExile',
    label: '黑狼王被放逐可帶人',
    desc: '黑狼王白天被投票放逐出局時可翻牌開槍帶走一人。',
    type: 'boolean',
    category: '狼隊技能',
  },
  {
    key: 'blackWolfKingCanShootOnNightDeath',
    label: '黑狼王夜死可帶人（毒死除外）',
    desc: '黑狼王夜晚被狼刀或獵殺時可翻牌帶人，被女巫毒死仍會悶死。',
    type: 'boolean',
    category: '狼隊技能',
  },
  {
    key: 'whiteWolfKingSelfDestruct',
    label: '白狼王白天自爆帶人',
    desc: '白狼王在白天發言或警長競選期間可隨時自爆帶走一人並直接入夜。',
    type: 'boolean',
    category: '狼隊技能',
  },
  {
    key: 'whiteWolfBlocksHunter',
    label: '白狼王自爆封鎖獵人槍',
    desc: '被白狼王自爆帶走的玩家無法發動獵人開槍與遺言。',
    type: 'boolean',
    category: '狼隊技能',
  },
  {
    key: 'wolfBeautyCanCharm',
    label: '狼美人夜晚魅惑殉情',
    desc: '狼美人每晚可魅惑一名玩家，狼美人出局時該玩家一同殉情。',
    type: 'boolean',
    category: '狼隊技能',
  },
];

export const QUICK_WEREWOLF_PHRASES = [
  '我是好人身分，這輪先聽大家分析再做決定。',
  '我是預言家，昨晚查驗的結果向大家報告！',
  '這局大家有不同看法，建議先聽警長的分析。',
  '我的身分問心無愧，隨時歡迎預言家查驗我。',
  '我覺得前面幾位玩家的說法有疑點，建議重點討論。',
  '目前掌握的線索就這些，先把時間留給後面玩家發言。',
];
