// ============================================================================
// Neutral Taiwanese Gamer Nickname Pool for AI Players
// Strictly display names only — zero personality tags, weights, or templates.
// ============================================================================

export const AI_NICKNAMES: string[] = [
  '小陳',
  '凱文',
  '芸熙',
  '阿哲',
  '草莓牛奶',
  '柏翰',
  '柔依',
  '子軒',
  '奶茶微糖',
  '宇翔',
  '佳穎',
  '瑞奇',
  '饅頭人',
  '語彤',
  '奕辰',
  '檸檬紅茶',
  '宗翰',
  '心怡',
  '威廷',
  '佩珊',
  '皓宇',
  '薇安',
  '冠宇',
  '思妤',
  '承翰',
  '映萱',
  '珍奶去冰',
  '俊廷',
];

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function pickAINicknames(count: number, exclude: string[] = []): string[] {
  const excludedSet = new Set(exclude.map((name) => name.trim().toLowerCase()));
  const available = shuffleArray(
    AI_NICKNAMES.filter((name) => !excludedSet.has(name.toLowerCase()))
  );

  const picked: string[] = [];
  for (let i = 0; i < count; i++) {
    if (i < available.length) {
      picked.push(available[i]);
    } else {
      const base = AI_NICKNAMES[i % AI_NICKNAMES.length];
      let suffix = 2;
      let candidate = `${base}${suffix}`;
      while (excludedSet.has(candidate.toLowerCase()) || picked.includes(candidate)) {
        suffix++;
        candidate = `${base}${suffix}`;
      }
      picked.push(candidate);
    }
  }
  return picked;
}
