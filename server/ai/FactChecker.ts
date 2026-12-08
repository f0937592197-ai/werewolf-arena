import type { AIView, RoleId, StructuredGameHistory } from '../../shared/types';
import { didSeatClaimRole, didSeatVoteFor } from '../engine/GameHistoryLog';

/**
 * List of banned raw, unexplained jargon that AI must NEVER use directly in public speech.
 */
export const BANNED_RAW_JARGON: readonly string[] = [
  '金水',
  '查殺',
  '表水',
  '歸票',
  '站邊',
  '衝票',
  '悍跳',
  '銀水',
  '倒鉤',
  '抗推',
  '警徽流',
  '退水',
  '自刀',
] as const;

/**
 * Maps raw werewolf jargon to friendly, natural Taiwanese spoken expressions.
 */
const JARGON_REPLACEMENTS: [RegExp, string][] = [
  // Phrases with modifiers first
  [/發金水/g, '查驗確認是好人'],
  [/給金水/g, '查驗確認是好人'],
  [/接金水/g, '被確認為好人'],
  [/發查殺/g, '查驗確認是狼人'],
  [/給查殺/g, '查驗確認是狼人'],
  [/接查殺/g, '被查出是狼人'],
  [/悍跳預言家/g, '冒充預言家跳出來'],
  [/強行抗推/g, '強行把人推下局'],
  [/倒鉤狼/g, '假裝站在好人那邊的狼'],
  [/深水倒鉤/g, '隱藏很深假裝好人的狼'],
  [/自刀騙藥/g, '夜裡自殘騙女巫解藥'],
  [/衝票出局/g, '集中灌票出局'],

  // Core single jargon words
  [/金水/g, '好人認證'],
  [/查殺/g, '查驗出的狼人'],
  [/表水/g, '好好說明自己的想法'],
  [/歸票/g, '號召集中投票'],
  [/站邊/g, '選擇相信'],
  [/衝票/g, '集中灌票'],
  [/悍跳/g, '冒充身分跳出來'],
  [/銀水/g, '昨晚被女巫救起的好人'],
  [/倒鉤/g, '假裝幫好人說話的狼'],
  [/抗推/g, '被當成替罪羔羊出局'],
  [/警徽流/g, '接下來預計查驗的順序'],
  [/退水/g, '退出警長競選'],
  [/自刀/g, '狼人夜裡故意殺自己人'],
];

/**
 * Replaces raw werewolf jargon with clear, beginner-friendly Taiwanese phrasing.
 */
export function replaceJargonWithPlainZhTW(text: string): string {
  let result = text;
  for (const [pattern, replacement] of JARGON_REPLACEMENTS) {
    result = result.replace(pattern, replacement);
  }
  return result;
}

/**
 * Mapping of Simplified Chinese characters to Traditional Taiwanese characters.
 */
const S2TW_MAP: Record<string, string> = {
  '预': '預',
  '验': '驗',
  '杀': '殺',
  '竞': '競',
  '选': '選',
  '归': '歸',
  '票': '票',
  '认': '認',
  '证': '證',
  '边': '邊',
  '冲': '衝',
  '银': '銀',
  '钩': '鉤',
  '药': '藥',
  '阵': '陣',
  '营': '營',
  '决': '決',
  '对': '對',
  '让': '讓',
  '还': '還',
  '没': '沒',
  '这': '這',
  '么': '麼',
  '们': '們',
  '样': '樣',
  '话': '話',
  '谁': '誰',
  '经': '經',
  '过': '過',
  '现': '現',
  '在': '在',
  '虽': '雖',
  '然': '然',
  '实': '實',
  '单': '單',
  '纯': '純',
  '听': '聽',
  '点': '點',
  '机': '機',
  '会': '會',
  '报': '報',
  '护': '護',
  '举': '舉',
  '猎': '獵',
  '骑': '騎',
  '卫': '衛',
  '当': '當',
  '从': '從',
  '给': '給',
  '别': '別',
  '变': '變',
  '发': '發',
  '开': '開',
  '关': '關',
  '总': '總',
  '结': '結',
  '论': '論',
  '说': '說',
  '头': '頭',
  '带': '帶',
  '进': '進',
  '条': '條',
  '动': '動',
  '态': '態',
  '况': '況',
  '难': '難',
  '适': '適',
  '应': '應',
  '虑': '慮',
  '质': '質',
  '驳': '駁',
  '谎': '謊',
  '伪': '偽',
  '装': '裝',
  '险': '險',
  '恶': '惡',
  '视': '視',
  '独': '獨',
  '联': '聯',
  '系': '繫',
  '线': '線',
  '胜': '勝',
  '负': '負',
  '输': '輸',
  '赢': '贏',
  '双': '雙',
  '残': '殘',
  '击': '擊',
  '败': '敗',
  '转': '轉',
  '弃': '棄',
  '权': '權',
  '随': '隨',
  '觉': '覺',
  '请': '請',
  '问': '問',
  '题': '題',
  '办': '辦',
  '记': '記',
  '错': '錯',
  '体': '體',
  '导': '導',
  '师': '師',
  '帮': '幫',
  '电': '電',
  '确': '確',
  '两': '兩',
  '个': '個',
  '只': '隻',
  '后': '後',
  '里': '裡',
  '面': '面',
  '查': '查',
};

const SIMPLIFIED_CHARS_REGEX = /[预验杀竞选归认证边冲银钩药阵营决对让还没这么们样话谁经过虽实单纯听点机会报护举猎骑卫当从变发开关总结论说头带进条动态况难适应虑质驳谎伪装险恶视独联系线胜负输赢双残击败转弃权随觉请问题办记错体导师帮电确两个后]/;

/**
 * Checks if the text contains any Simplified Chinese characters.
 */
export function containsSimplifiedChinese(text: string): boolean {
  return SIMPLIFIED_CHARS_REGEX.test(text);
}

/**
 * Normalizes text to Traditional Taiwanese Chinese (zh-TW).
 */
export function normalizeToZhTW(text: string): string {
  let res = '';
  for (const ch of text) {
    res += S2TW_MAP[ch] ?? ch;
  }
  return res;
}

const ROLE_NAME_TO_ID: Record<string, RoleId> = {
  預言家: 'seer',
  女巫: 'witch',
  獵人: 'hunter',
  守衛: 'guard',
  白痴: 'idiot',
  騎士: 'knight',
  村民: 'villager',
  平民: 'villager',
  狼人: 'werewolf',
  白狼王: 'white_wolf_king',
  黑狼王: 'black_wolf_king',
  狼美人: 'wolf_beauty',
};

/**
 * Verifies and fact-checks an AI speech against structured game history.
 * Detects and repairs hallucinations (e.g. fabricated votes, fabricated role claims,
 * asserting a living player is dead), softens speculative statements, and applies
 * jargon replacement and Traditional Chinese normalization.
 */
export function verifySpeechAgainstHistory(
  text: string,
  aiView: AIView | { mySeat?: number; players: Array<{ seat: number; isAlive: boolean; revealedRole?: RoleId }>; playerPrivate?: import('../../shared/types').PlayerPrivateContext },
  history: StructuredGameHistory
): {
  text: string;
  corrections: string[];
  hadHallucination: boolean;
} {
  const corrections: string[] = [];
  let hadHallucination = false;
  let verifiedText = text;

  // 1. Check claims about voting: "X號投了Y號 / 投給Y號 / 投票給Y號"
  const votePattern = /(10|[1-9])\s*號(?:\s*玩家)?(?:先前|剛才|昨天|今天)?(?:投(?:了|給|向|給了)|把票投給)\s*(10|[1-9])\s*號/g;
  verifiedText = verifiedText.replace(votePattern, (match, voterStr, targetStr) => {
    const voter = Number(voterStr);
    const target = Number(targetStr);

    // If voter is the current speaker, check own recorded votes or intent
    if (voter === aiView.mySeat) {
      return match;
    }

    const didVote = didSeatVoteFor(history, voter, target);
    if (!didVote) {
      hadHallucination = true;
      // Look up what voter actually did
      const voterHistory = history.votesBySeat[voter];
      const lastVote = voterHistory && voterHistory.length > 0 ? voterHistory[voterHistory.length - 1] : null;

      if (lastVote && lastVote.targetSeat !== null) {
        corrections.push(`修正投票描述：${voter}號並未投票給${target}號，實為投票給${lastVote.targetSeat}號`);
        return `${voter}號如果我沒記錯先前投給了${lastVote.targetSeat}號`;
      } else {
        corrections.push(`修正投票描述：${voter}號並未在歷史中投票給${target}號`);
        return `${voter}號先前似乎關注過${target}號`;
      }
    }
    return match;
  });

  // 2. Check claims about role declarations: "X號說自己是預言家 / X號跳了預言家 / X號自稱是..."
  const claimPattern = /(10|[1-9])\s*號(?:\s*玩家)?(?:說自己是|跳了|自稱是|表明是|宣告自己是)\s*(預言家|女巫|獵人|守衛|白痴|騎士|村民|平民|狼人)/g;
  verifiedText = verifiedText.replace(claimPattern, (match, seatStr, roleNameStr) => {
    const seat = Number(seatStr);
    const roleId = ROLE_NAME_TO_ID[roleNameStr];

    // If seat is myself, I am claiming it now, which is valid
    if (seat === aiView.mySeat) {
      return match;
    }

    if (roleId) {
      const didClaim = didSeatClaimRole(history, seat, roleId);
      const isPubliclyRevealed = aiView.players.find((p) => p.seat === seat)?.revealedRole === roleId;

      if (!didClaim && !isPubliclyRevealed) {
        hadHallucination = true;
        corrections.push(`修正身分宣告：${seat}號並未公開宣稱是【${roleNameStr}】`);
        return `我個人懷疑${seat}號可能是【${roleNameStr}】`;
      }
    }
    return match;
  });

  // 3. Check claims about death/elimination: "X號出局了 / 已經死了 / 昨晚走了"
  const deathPattern = /(10|[1-9])\s*號(?:\s*玩家)?(?:已經出局|出局了|昨晚走了|昨夜走了|已經死了|倒牌了)/g;
  verifiedText = verifiedText.replace(deathPattern, (match, seatStr) => {
    const seat = Number(seatStr);
    const player = aiView.players.find((p) => p.seat === seat);

    if (player && player.isAlive) {
      hadHallucination = true;
      corrections.push(`修正生存狀態：${seat}號依然存活在場上，並未出局`);
      return `${seat}號目前依然在場上`;
    }
    return match;
  });

  // 4. Soften subjective speculative inferences if needed
  // Ensure "肯定", "絕對" without proof are replaced with conversational hedge words
  const aggressiveCertaintyPattern = /(?:我敢肯定|我絕對保證|毫無疑問)(.+?是狼)/g;
  verifiedText = verifiedText.replace(aggressiveCertaintyPattern, (match, p1) => {
    return `以我目前的理解${p1}的機率很高`;
  });

  // 5. Final jargon clean-up and Traditional Chinese conversion
  verifiedText = replaceJargonWithPlainZhTW(verifiedText);
  verifiedText = normalizeToZhTW(verifiedText);

  return {
    text: verifiedText,
    corrections,
    hadHallucination,
  };
}
