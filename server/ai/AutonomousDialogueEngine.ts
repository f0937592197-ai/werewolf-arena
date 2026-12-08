import { getRoleDef } from '../../shared/roles';
import type { Camp, SpeechClaim } from '../../shared/types';
import type { AIReasoningContext } from './AIContextBuilder';
import type { AIMemory, BeliefShiftRecord } from './AIMemory';
import type {
  AutonomousDecisionPlan,
  SpeechMode,
  TargetSpeechLength,
} from './AutonomousReasoner';
import {
  normalizeToZhTW,
  replaceJargonWithPlainZhTW,
  verifySpeechAgainstHistory,
} from './FactChecker';

export interface ComposedSpeech {
  content: string;
  claim?: SpeechClaim;
  stanceSummary: string;
  openingPhrase: string;
}

export interface GeneratedSpeech {
  content: string;
  claim?: SpeechClaim;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function formatSeatList(seats: number[]): string {
  return seats.map((s) => `${s}號`).join('、');
}

function extractSpeechOpening(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const firstClause = trimmed.split(/[，。！？、：；\n]/)[0]?.trim() ?? '';
  return firstClause || trimmed.slice(0, 12);
}

function pickFreshOpening(
  candidates: string[],
  usedOpenings: string[],
  recentPublicSpeeches: Array<{ content: string; isWolfChat?: boolean }> = []
): string {
  const recentTableOpenings = recentPublicSpeeches
    .filter((s) => !s.isWolfChat)
    .slice(-8)
    .map((s) => extractSpeechOpening(s.content))
    .filter(Boolean);

  const blocked = [...usedOpenings, ...recentTableOpenings];
  const fresh = candidates.filter((cand) => {
    const cleanCand = cand.trim();
    const prefix4 = cleanCand.slice(0, 4);
    return !blocked.some((used) => {
      const cleanUsed = used.trim();
      return (
        cleanUsed === cleanCand ||
        (prefix4.length >= 4 && cleanUsed.startsWith(prefix4)) ||
        (cleanUsed.length >= 4 && cleanCand.startsWith(cleanUsed.slice(0, 4)))
      );
    });
  });
  return fresh.length > 0 ? pick(fresh) : pick(candidates);
}

function getNightDeathsForDay(ctx: AIReasoningContext, day: number): number[] {
  return ctx.publicState.deathHistory
    .filter(
      (d) =>
        d.day === day &&
        (d.cause === 'wolf_kill' ||
          d.cause === 'witch_poison' ||
          d.cause === 'same_guard_save' ||
          d.cause === 'wolf_beauty_link')
    )
    .map((d) => d.seat);
}

function describeNightOutcome(ctx: AIReasoningContext): string {
  const deaths = getNightDeathsForDay(ctx, ctx.publicState.day);
  if (deaths.length === 0) {
    return pick(['昨晚開出平安夜', '昨夜沒有人倒牌', '這夜是個平安夜']);
  }
  if (deaths.length === 1) {
    return pick([
      `昨夜 ${deaths[0]}號倒牌`,
      `今天看到 ${deaths[0]}號倒在夜裡`,
      `昨晚單死 ${deaths[0]}號`,
    ]);
  }
  return pick([
    `昨晚開出雙死，${formatSeatList(deaths)}倒牌`,
    `這夜 ${formatSeatList(deaths)}一起倒牌`,
  ]);
}

function describeLatestVoteContext(ctx: AIReasoningContext): string {
  const dayVotes = ctx.publicState.voteHistory.filter(
    (v) => v.phase === 'DAY_VOTE' || v.phase === 'DAY_PK_VOTE'
  );
  if (dayVotes.length === 0) return '';
  const last = dayVotes[dayVotes.length - 1];
  if (last.resultSeat !== null) {
    const supporters = Object.entries(last.votes)
      .filter(([, target]) => target === last.resultSeat)
      .map(([voter]) => Number(voter))
      .slice(0, 3);
    const supporterText =
      supporters.length > 0 ? `（包含 ${formatSeatList(supporters)}都有投）` : '';
    return `回看第${last.day}天票型，${last.resultSeat}號被集中票出${supporterText}`;
  }
  if (last.isTie) {
    return `上一輪出現平票局面，代表場上分票嚴重`;
  }
  return '';
}

const PRIVATE_REASON_MARKERS = [
  '銀水',
  '落刀',
  '夜查驗',
  '查驗為',
  '狼隊同伴',
  '己方',
  '底牌',
  '魅惑',
  '自刀',
  '受救',
  '私密',
];

function isPrivateReasonText(reason: string): boolean {
  return PRIVATE_REASON_MARKERS.some((marker) => reason.includes(marker));
}

function summarizeSeatReason(ctx: AIReasoningContext, seat: number): string {
  const reasons = ctx.memory.ownHypotheses[seat]?.reasons ?? [];
  for (let i = reasons.length - 1; i >= 0; i--) {
    const r = reasons[i];
    if (r && !isPrivateReasonText(r)) {
      return r;
    }
  }

  const spokeToday = ctx.publicState.speeches.some(
    (s) => !s.isWolfChat && s.day === ctx.publicState.day && s.seat === seat
  );
  const publicFallbacks = spokeToday
    ? [
        '剛才發言對關鍵位置的態度比較模糊',
        '發言提到的時間線跟大家對不太起來',
        '發言節奏有點緊繃、沒有把焦點講透',
        '在場上避開了正面說明立場',
      ]
    : [
        '目前在場上的態度與想法還看不清楚',
        '先前投票或立場與多數好人視角有落差',
        '一直處於觀望位置、對局勢推進不多',
        '整體場上資訊對他來說不算乾淨',
      ];
  return publicFallbacks[(seat + ctx.publicState.day + ctx.playerPrivate.mySeat) % publicFallbacks.length];
}

function buildPublicSpeakerRef(
  ctx: AIReasoningContext,
  excludeSeats: number[] = []
): string {
  const excluded = new Set([ctx.playerPrivate.mySeat, ...excludeSeats]);
  const priorViews = (ctx.preContext?.priorSpeakerViews ?? []).filter(
    (s) => !excluded.has(s.seat)
  );

  if (priorViews.length > 0) {
    const consistencyIssues = Object.entries(ctx.preContext?.claimsConsistency ?? {}).filter(
      ([seatStr, c]) => !c.consistent && !excluded.has(Number(seatStr))
    );
    if (consistencyIssues.length > 0 && Math.random() < 0.45) {
      const [issueSeat, issue] = consistencyIssues[0];
      return `剛才注意到 ${issueSeat}號${issue.note}`;
    }

    const latest = priorViews[priorViews.length - 1];
    if (latest.claimedRole === 'seer' && latest.accusedSeats.length > 0) {
      return `剛才 ${latest.seat}號宣稱預言家並指控 ${latest.accusedSeats[0]}號是壞人`;
    }
    if (latest.claimedRole === 'seer' && latest.defendedSeats.length > 0) {
      return `剛才 ${latest.seat}號宣稱預言家給 ${latest.defendedSeats[0]}號好人認證`;
    }
    if (latest.voteIntent !== undefined && latest.voteIntent !== ctx.playerPrivate.mySeat) {
      return `前面 ${latest.seat}號說他這輪想把票投給 ${latest.voteIntent}號`;
    }
    if (latest.accusedSeats.length > 0 && latest.accusedSeats[0] !== ctx.playerPrivate.mySeat) {
      return `前面 ${latest.seat}號把焦點壓在 ${latest.accusedSeats[0]}號身上`;
    }
    if (latest.defendedSeats.length > 0 && latest.defendedSeats[0] !== ctx.playerPrivate.mySeat) {
      return `剛聽完 ${latest.seat}號替 ${latest.defendedSeats[0]}號說話`;
    }
    return `接續剛才 ${latest.seat}號聊到的重點`;
  }

  const todaySpeeches = ctx.publicState.speeches.filter(
    (s) => !s.isWolfChat && s.day === ctx.publicState.day && !excluded.has(s.seat)
  );
  if (todaySpeeches.length === 0) return '';

  const latest = todaySpeeches[todaySpeeches.length - 1];
  return `接續剛才 ${latest.seat}號聊到的盤面`;
}

function boardHasWhiteWolfDanger(ctx: AIReasoningContext): boolean {
  return (
    ctx.publicState.boardId === 'white_wolf_king' ||
    ctx.publicState.rules.whiteWolfKingSelfDestruct
  );
}

function chooseFakeSeerCheck(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): { checkedSeat: number; result: Camp } | null {
  const mySeat = ctx.playerPrivate.mySeat;
  const todayClaim = plan.seerClaims.find(
    (c) => c.seat === mySeat && c.day === ctx.publicState.day
  );
  if (todayClaim) {
    return { checkedSeat: todayClaim.checkedSeat, result: todayClaim.result };
  }

  const alreadyFakeChecked = new Set(
    plan.seerClaims.filter((c) => c.seat === mySeat).map((c) => c.checkedSeat)
  );

  const aliveOthers = ctx.publicState.players
    .filter(
      (p) => p.isAlive && p.seat !== mySeat && !alreadyFakeChecked.has(p.seat)
    )
    .map((p) => p.seat);

  if (aliveOthers.length === 0) return null;

  const nonWolves = aliveOthers.filter((s) => !plan.wolfTeammates.has(s));
  const rivalSeer = nonWolves.find((s) => plan.claimedRoles[s] === 'seer');

  if (rivalSeer !== undefined && (ctx.publicState.day >= 2 || Math.random() < 0.55)) {
    return { checkedSeat: rivalSeer, result: 'wolf' };
  }

  if (nonWolves.length > 0 && Math.random() < 0.7) {
    const target = pick(nonWolves);
    const result: Camp = ctx.publicState.day >= 2 && Math.random() < 0.45 ? 'wolf' : 'good';
    return { checkedSeat: target, result };
  }

  const target = pick(aliveOthers);
  const result: Camp = plan.wolfTeammates.has(target) ? 'good' : 'wolf';
  return { checkedSeat: target, result };
}

function composeSeerReportSpeech(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan,
  isFakeSeer: boolean
): ComposedSpeech {
  const { publicState, playerPrivate, memory } = ctx;
  const opening = pickFreshOpening(
    [
      '這邊先把驗人牌攤開來講',
      '輪到我直接報昨晚的驗人結果',
      '不繞圈子，我直接起跳預言家交資訊',
      '先把我的查驗線報給好人對齊視角',
      '我把昨晚拿到的查驗資訊先交代清楚',
    ],
    memory.usedOpenings,
    publicState.speeches
  );

  const nightPart = publicState.phase.startsWith('SHERIFF')
    ? ''
    : `${describeNightOutcome(ctx)}。`;

  let checkedSeat: number | undefined;
  let checkResult: Camp | undefined;
  const checkHistoryParts: string[] = [];

  if (!isFakeSeer) {
    const checks = playerPrivate.seerChecks ?? [];
    if (checks.length > 0) {
      const latest = checks[checks.length - 1];
      checkedSeat = latest.targetSeat;
      checkResult = latest.camp;
      for (const c of checks) {
        const label = c.camp === 'good' ? '好人' : '狼人';
        checkHistoryParts.push(`第${c.day}夜 ${c.targetSeat}號是${label}`);
      }
    }
  } else {
    const fake = chooseFakeSeerCheck(ctx, plan);
    if (fake) {
      checkedSeat = fake.checkedSeat;
      checkResult = fake.result;
      const prevClaims = plan.seerClaims.filter((c) => c.seat === playerPrivate.mySeat);
      for (const c of prevClaims) {
        checkHistoryParts.push(
          `第${c.day}夜 ${c.checkedSeat}號是${c.result === 'good' ? '好人' : '狼人'}`
        );
      }
      checkHistoryParts.push(
        `昨晚摸到 ${fake.checkedSeat}號是${fake.result === 'good' ? '好人' : '狼人'}`
      );
    }
  }

  const suspects = plan.primarySuspects.filter((s) => s !== checkedSeat);
  const badgeFlowSeats = suspects.slice(0, 2);
  const rivalSeers = plan.contestedSeers.filter((s) => s !== playerPrivate.mySeat);

  const checkSentence =
    checkedSeat !== undefined && checkResult !== undefined
      ? checkResult === 'good'
        ? `昨晚查驗 ${checkedSeat}號確認是好人，先幫他定個好人身分`
        : `昨晚直接查出 ${checkedSeat}號是狼人，今天這張必須先集中處理`
      : '目前把我的查驗想法先報出來給大家核對';

  const historyLine =
    checkHistoryParts.length > 1
      ? `，累積驗人為 ${checkHistoryParts.join('、')}`
      : '';

  const rivalLine =
    rivalSeers.length > 0
      ? `。場上 ${formatSeatList(rivalSeers)}跟我搶預言家身分，從查驗順序與大家的說法就能看穿對跳破綻`
      : '';

  const badgeFlowLine =
    badgeFlowSeats.length > 0
      ? `。接下來預計查驗的順序往 ${formatSeatList(badgeFlowSeats)}去排`
      : '。接下來視後面大家的發言再來決定查驗順序';

  const shiftLine =
    plan.beliefShiftsThisTurn.length > 0
      ? `。另外補充一下，剛才${formatShiftSentence(plan.beliefShiftsThisTurn[0])}`
      : '';

  const content = `${opening}，${nightPart}${checkSentence}${historyLine}${rivalLine}${badgeFlowLine}${shiftLine}。`;

  const accusedSeats: number[] = [];
  const defendedSeats: number[] = [];
  if (checkedSeat !== undefined && checkResult === 'wolf') accusedSeats.push(checkedSeat);
  if (checkedSeat !== undefined && checkResult === 'good') defendedSeats.push(checkedSeat);
  for (const r of rivalSeers) {
    if (!accusedSeats.includes(r)) accusedSeats.push(r);
  }
  if (accusedSeats.length === 0 && suspects[0] !== undefined) {
    accusedSeats.push(suspects[0]);
  }

  const voteIntent =
    checkResult === 'wolf' && checkedSeat !== undefined
      ? checkedSeat
      : rivalSeers[0] ?? suspects[0];

  return {
    content,
    claim: {
      claimedRole: 'seer',
      checkedSeat,
      checkResult,
      accusedSeats: accusedSeats.length > 0 ? accusedSeats : undefined,
      defendedSeats: defendedSeats.length > 0 ? defendedSeats : undefined,
      voteIntent,
    },
    stanceSummary: `報預言家：${checkSentence}`,
    openingPhrase: opening,
  };
}

function formatShiftSentence(shift: BeliefShiftRecord): string {
  const dropped = shift.toProb < shift.fromProb;
  if (dropped) {
    if (shift.fromProb >= 60) {
      return `我前面其實滿懷疑 ${shift.seat}號，不過看他${shift.reason}，對他的戒心降下來了`;
    }
    return `原本 ${shift.seat}號還在觀望區，現在因為${shift.reason}，可以先暫時往好人方向放`;
  }
  if (shift.fromProb <= 38) {
    return `本來我對 ${shift.seat}號沒那麼重疑心，但他後來${shift.reason}，這讓我得把警訊拉高`;
  }
  return `${shift.seat}號剛剛出現新的警訊（${shift.reason}），讓我把他的懷疑度往上拉了不少`;
}

function composeSheriffNonSeerSpeech(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): ComposedSpeech {
  const { publicState, playerPrivate, memory } = ctx;
  const isPK = publicState.phase === 'SHERIFF_PK_SPEECH';
  const opening = pickFreshOpening(
    isPK
      ? [
          '進到警上 PK 我再把立場講透一點',
          '既然打進 PK，我就把相信誰跟退選的邏輯說清楚',
        ]
      : [
          '上警先替好人佔個發言視角',
          '我這輪上警主要是想聽後置位跳預言家的反應',
          '先上警表個態，幫大家把警上節奏穩住',
        ],
    memory.usedOpenings,
    publicState.speeches
  );

  const seerCount = plan.contestedSeers.length;
  const content =
    seerCount > 0
      ? `${opening}，目前已經看到 ${formatSeatList(plan.contestedSeers)}起跳預言家，我不是真預，等下確認場上查驗後會看狀況退出競選不分散票數。`
      : `${opening}，前面還沒看到預言家發話，我想先聽聽後置位有沒有查驗要報，沒有人表明身分的話等下再決定要不要退選。`;

  return {
    content,
    claim: playerPrivate.myCamp === 'good' ? { claimedRole: 'villager' } : undefined,
    stanceSummary: '警上表態聽預言家發言',
    openingPhrase: opening,
  };
}

function composeLastWords(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): ComposedSpeech {
  const { playerPrivate, memory } = ctx;
  const topSuspect = plan.primarySuspects[0];
  const secondSuspect = plan.primarySuspects[1];
  const topTrusted = plan.trustedSeats[0];

  const opening = pickFreshOpening(
    [
      '既然走到遺言階段，我把底牌跟視角一次留給場上',
      '這輪出局沒關係，但我必須把關鍵資訊交代清楚',
      '走之前把我的立場與觀察整理給還在場的人',
    ],
    memory.usedOpenings,
    ctx.publicState.speeches
  );

  if (playerPrivate.myRole === 'seer') {
    const checks = (playerPrivate.seerChecks ?? [])
      .map((c) => `${c.targetSeat}號為${c.camp === 'good' ? '好人' : '狼人'}`)
      .join('、');
    const content = `${opening}：我底牌確實是預言家，${
      checks ? `所有查驗紀錄是 ${checks}。` : '這幾夜的資訊都已經攤在檯面上。'
    }${
      topSuspect
        ? `走前最盯不放的就是 ${topSuspect}號${
            secondSuspect ? `跟 ${secondSuspect}號` : ''
          }，請好人務必把票型收斂到他身上！`
        : '請好人穩住輪次，不要被場上帶風向！'
    }`;

    return {
      content,
      claim: {
        claimedRole: 'seer',
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
      },
      stanceSummary: '預言家遺言交代驗人與焦點',
      openingPhrase: opening,
    };
  }

  if (playerPrivate.myCamp === 'wolf') {
    const nonWolves = ctx.publicState.players
      .filter(
        (p) =>
          p.isAlive &&
          p.seat !== playerPrivate.mySeat &&
          !plan.wolfTeammates.has(p.seat)
      )
      .map((p) => p.seat);
    const frameTarget = nonWolves[0];
    const content = frameTarget
      ? `${opening}，好人這輪真的投錯人了！我一張閉眼好人被硬推出去，反而是 ${frameTarget}號一直帶風向踩我，留給還在場的好人自己回去翻這輪票型。`
      : `${opening}，你們投走一張好人了，後面輪次自己算清楚吧。`;

    return {
      content,
      claim: {
        accusedSeats: frameTarget !== undefined ? [frameTarget] : undefined,
      },
      stanceSummary: '偽裝好人遺言反咬',
      openingPhrase: opening,
    };
  }

  const roleName = getRoleDef(playerPrivate.myRole).name;
  const content = `${opening}：我底牌就是${roleName}！${
    topTrusted ? `場上 ${topTrusted}號的發言和票型目前比較乾淨，可以多信一分；` : ''
  }${
    topSuspect
      ? `至於 ${topSuspect}號（${summarizeSeatReason(ctx, topSuspect)}），走前強烈建議好人把焦點壓在他身上。`
      : '好人不要分散票型，穩穩打完剩下的輪次！'
  }`;

  return {
    content,
    claim: {
      claimedRole: playerPrivate.myRole,
      accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
      defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
    },
    stanceSummary: `亮底牌${roleName}留遺言`,
    openingPhrase: opening,
  };
}

function composeWolfPretendSpeech(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): ComposedSpeech {
  const { publicState, playerPrivate, memory } = ctx;
  const nonWolves = publicState.players
    .filter(
      (p) =>
        p.isAlive &&
        p.seat !== playerPrivate.mySeat &&
        !plan.wolfTeammates.has(p.seat)
    )
    .map((p) => p.seat);

  const wolfSeerTeammate = Array.from(plan.wolfTeammates).find(
    (s) => s !== playerPrivate.mySeat && plan.claimedRoles[s] === 'seer'
  );

  // Pick plausible non-wolf mislynch target
  const target =
    nonWolves.find((s) => (plan.accusedBy[s]?.size ?? 0) >= 1) ?? nonWolves[0];

  const nightDesc = publicState.phase.startsWith('SHERIFF')
    ? ''
    : `${describeNightOutcome(ctx)}，`;

  if (plan.targetLength === 'short') {
    const opening = pickFreshOpening(
      [
        '剛開局線索還不明朗',
        '我這邊先簡單過一下資訊',
        '前幾位講得都偏謹慎',
        '場上訊息還沒打開',
        '這輪前面資訊還算空白',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const shortVariants = wolfSeerTeammate
      ? [
          `${opening}，目前先聽 ${wolfSeerTeammate}號報的驗人方向，其他人我再聽一輪。`,
          `${opening}，${wolfSeerTeammate}號剛報出的方向比較清楚，我先暫時聽那邊。`,
        ]
      : [
          `${opening}，場上還沒收斂出明確線索，我先聽後面怎麼發言說明再跟票。`,
          `${opening}，純好人視角先不亂點坑，等後面幾位補足發言再說。`,
        ];
    const shortBody =
      shortVariants[(playerPrivate.mySeat + publicState.speeches.length) % shortVariants.length];
    return {
      content: shortBody,
      claim: {
        claimedRole: 'villager',
        defendedSeats: wolfSeerTeammate !== undefined ? [wolfSeerTeammate] : undefined,
      },
      stanceSummary: '低調發言觀望',
      openingPhrase: opening,
    };
  }

  const opening = pickFreshOpening(
    [
      '聽完前面一輪的發言節奏',
      '從昨晚夜況跟目前對話串起來看',
      '這輪我有幾個想提出來對質的點',
      '把目前的發言順序跟視角整理一下',
      '順著剛才幾位聊出來的線索來看',
      '剛才那幾段說明聽下來',
    ],
    memory.usedOpenings,
    publicState.speeches
  );

  const speakerRef = buildPublicSpeakerRef(
    ctx,
    target !== undefined ? [target] : []
  );
  const refPrefix = speakerRef ? `${speakerRef}，` : '';

  const defendedSeats: number[] = [];
  let middle = '';

  if (wolfSeerTeammate !== undefined) {
    defendedSeats.push(wolfSeerTeammate);
    const rival = nonWolves.find((s) => plan.claimedRoles[s] === 'seer');
    const supportVariants = [
      `我聽下來 ${wolfSeerTeammate}號預言家的查驗順序跟邏輯都很清楚${
        rival ? `，相較之下 ${rival}號的視角有點勉強` : ''
      }`,
      `${refPrefix}我比較認得下 ${wolfSeerTeammate}號給出的驗證節奏${
        rival ? `，反而 ${rival}號那邊一直沒交代清楚` : ''
      }`,
    ];
    middle =
      supportVariants[
        (playerPrivate.mySeat + publicState.day) % supportVariants.length
      ];
  } else if (plan.underPressure && target !== undefined) {
    middle = `剛剛聽到有人把箭頭指到我身上，但我這張純閉眼好人完全沒拿過狼視角，反而是 ${target}號前後節奏一直對不起來`;
  } else if (target !== undefined) {
    const attackVariants = [
      `${refPrefix}仔細聽 ${target}號剛才的發言，總覺得他在關鍵位置一直在繞開正面問題`,
      `${refPrefix}我反而對 ${target}號有點起疑，他的說法跟場上實際發生的事對不太起來`,
      `把前面幾位對比一下，${target}號在態度跟節奏上明顯偏保守又閃躲`,
    ];
    middle =
      attackVariants[
        (playerPrivate.mySeat + publicState.speeches.length) % attackVariants.length
      ];
  } else {
    middle = '目前場上好幾個人都在閃躲問題，還看不出誰是真的帶隊視角';
  }

  const votePart = describeLatestVoteContext(ctx);
  const tailVariants =
    plan.targetLength === 'detailed'
      ? [
          `${votePart ? `，而且${votePart}` : ''}。這輪我會先把票型往 ${
            target ?? '破綻最大的人'
          }號那邊靠，也請後面玩家直接把懷疑點講白一點。`,
          `${votePart ? `，配合${votePart}` : ''}，如果後面沒有更硬的反證，這輪我偏向先出 ${
            target ?? '最模糊的位置'
          }號。`,
        ]
      : [
          `，這輪可以先多盯緊 ${target ?? '後續發言'}的動向。`,
          `，看後面幾位是不是也跟我看法接近，再一起收票。`,
        ];
  const tail =
    tailVariants[(playerPrivate.mySeat + publicState.day) % tailVariants.length];

  return {
    content: `${opening}，${nightDesc}${middle}${tail}`,
    claim: {
      claimedRole: 'villager',
      accusedSeats: target !== undefined ? [target] : undefined,
      defendedSeats: defendedSeats.length > 0 ? defendedSeats : undefined,
      voteIntent: target,
    },
    stanceSummary: wolfSeerTeammate
      ? `相信 ${wolfSeerTeammate}號`
      : `質疑 ${target ?? '後置位'}`,
    openingPhrase: opening,
  };
}

function composeBySpeechMode(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan,
  mode: SpeechMode,
  length: TargetSpeechLength
): ComposedSpeech {
  const { publicState, playerPrivate, memory } = ctx;
  const topSuspect = plan.primarySuspects[0];
  const secondSuspect = plan.primarySuspects[1];
  const topTrusted = plan.trustedSeats[0];
  const voteSentence = describeLatestVoteContext(ctx);
  const nightDesc = publicState.phase.startsWith('SHERIFF')
    ? ''
    : `${describeNightOutcome(ctx)}。`;

  // Special god reveal under pressure or Witch silver water reveal
  if (playerPrivate.myRole === 'witch') {
    const silverList = Array.from(plan.silverWaterSeats);
    const shouldReveal =
      plan.underPressure ||
      (publicState.day >= 2 && silverList.length > 0 && Math.random() < 0.6);
    if (shouldReveal) {
      const opening = pickFreshOpening(
        ['這裡我直接攤牌幫好人收斂資訊', '局面已經到這裡了，我直接拍女巫報藥水'],
        memory.usedOpenings,
        publicState.speeches
      );
      const silverText =
        silverList.length > 0
          ? `這局 ${formatSeatList(silverList)}是我在夜裡用解藥救起的人，先保住這條好人線`
          : '我手上的解藥與毒藥去向很明確';
      const suspectText =
        topSuspect !== undefined
          ? `。至於 ${topSuspect}號（${summarizeSeatReason(ctx, topSuspect)}），今天可以優先放上焦點處理`
          : '';
      const shiftNote =
        plan.beliefShiftsThisTurn.length > 0
          ? `。另外，${formatShiftSentence(plan.beliefShiftsThisTurn[0])}`
          : '';
      return {
        content: `${opening}，${nightDesc}${silverText}${suspectText}${shiftNote}。`,
        claim: {
          claimedRole: 'witch',
          defendedSeats: silverList.length > 0 ? silverList : undefined,
          accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
          voteIntent: topSuspect,
        },
        stanceSummary: `女巫亮牌保護救起的人並點名 ${topSuspect ?? '焦點位'}`,
        openingPhrase: opening,
      };
    }
  }

  if (
    (playerPrivate.myRole === 'guard' ||
      playerPrivate.myRole === 'hunter' ||
      playerPrivate.myRole === 'idiot' ||
      playerPrivate.myRole === 'knight') &&
    plan.underPressure &&
    (playerPrivate.myRole !== 'guard' || !boardHasWhiteWolfDanger(ctx))
  ) {
    const roleName = getRoleDef(playerPrivate.myRole).name;
    const opening = pickFreshOpening(
      [
        `既然火已經燒到我這，我直接拍出${roleName}底牌`,
        `被點到這個份上就不藏了，我就是${roleName}`,
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const accuserText =
      plan.accusedBySeats.length > 0
        ? `前面 ${formatSeatList(plan.accusedBySeats)}一直想把我推出去當替罪羔羊，`
        : '';
    const content = `${opening}。${nightDesc}${accuserText}誰敢過來穿我這件${roleName}衣服就直接在檯面上對質！${
      topSuspect !== undefined
        ? `從目前的發言跟票型來看，反而是 ${topSuspect}號（${summarizeSeatReason(
            ctx,
            topSuspect
          )}）最該被檢驗，請好人別把神職輪次投浪費了。`
        : '請好人看清場上結構，不要亂交這輪票。'
    }`;
    return {
      content,
      claim: {
        claimedRole: playerPrivate.myRole,
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
        defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
        voteIntent: topSuspect,
      },
      stanceSummary: `受壓拍${roleName}自證`,
      openingPhrase: opening,
    };
  }

  const publicEvidence = plan.keyEvidence.filter((e) => !isPrivateReasonText(e));
  const todayCount = publicState.speeches.filter(
    (s) => !s.isWolfChat && s.day === publicState.day
  ).length;
  const variantSeed = todayCount * 2 + playerPrivate.mySeat + publicState.day * 5;

  if (mode === 'cautious_hold' || (length === 'short' && mode === 'question_first')) {
    const opening = pickFreshOpening(
      [
        '剛開局桌面線索還很有限',
        '前幾位發言給的東西還不多',
        '目前場上還沒看到明確對跳或破綻',
        '現在資訊量偏少，先不急著貼標籤',
        '這個位置聽下來訊息還太零散',
        '暫時還看不出哪邊有明顯破口',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const shortQuestionVariants = [
      `${opening}，我想先問後面幾位對夜況有什麼看法？我先聽大家發言說明。`,
      `${opening}，後面發言的玩家能不能點一下誰的語氣最卡？我先過麥聽牌。`,
      `${opening}，後面有人能幫場上帶出一條比較明確的線嗎？我這張先聽。`,
    ];
    const shortHoldVariants = [
      `${opening}，我這邊純閉眼好人視角，先保留判斷聽完後置位再決定。`,
      `${opening}，這輪不想盲推誤傷好人，先聽完一輪再跟票。`,
      `${opening}，沒有把握的事我不亂踩，先把發言權交給後面。`,
      `${opening}，等後面幾位把想法說清楚，我再做比較準的判斷。`,
    ];
    const content =
      mode === 'question_first'
        ? shortQuestionVariants[variantSeed % shortQuestionVariants.length]
        : shortHoldVariants[variantSeed % shortHoldVariants.length];
    return {
      content,
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
      },
      stanceSummary: '資訊不足先觀望提問',
      openingPhrase: opening,
    };
  }

  if (mode === 'revision' && plan.beliefShiftsThisTurn.length > 0) {
    const primaryShift = plan.beliefShiftsThisTurn[0];
    const opening = pickFreshOpening(
      [
        '先修正一下我前面幾輪的判斷',
        '這輪聽完新的動作後，我得把原本的結論改一改',
        '老實講我剛才對場上幾個人的看法有翻轉',
        '把剛發生的線索補進來後，我原本的排坑要重調整',
        '結合剛才這輪的動向，我要收回先前的部分看法',
        '場上剛剛多了一手新資訊，我的判斷也跟著調整',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const shiftText = formatShiftSentence(primaryShift);
    const secondShift = plan.beliefShiftsThisTurn[1]
      ? `；同時，${formatShiftSentence(plan.beliefShiftsThisTurn[1])}`
      : '';
    const speakerRef = buildPublicSpeakerRef(ctx, [primaryShift.seat]);
    const nextFocus =
      topSuspect !== undefined && topSuspect !== primaryShift.seat
        ? `。既然把 ${primaryShift.seat}號重新評估過了，這輪我的警覺會改壓在 ${topSuspect}號（${summarizeSeatReason(
            ctx,
            topSuspect
          )}）身上`
        : topSuspect !== undefined
        ? `。因此這輪我決定把焦點收攏到 ${topSuspect}號這裡`
        : '';
    const tail = voteSentence
      ? `，配合${voteSentence}來看，大家票型一定要跟著最新資訊走。`
      : '，建議大家這輪也重新核對一下場上的對位與立場變化。';

    const revisionVariants = [
      `${opening}：${shiftText}${secondShift}${nextFocus}${tail}`,
      `${opening}，${speakerRef ? `${speakerRef}，` : ''}${shiftText}${secondShift}${nextFocus}，這輪的投票方向不能再用舊視角去硬套。`,
    ];

    return {
      content: revisionVariants[variantSeed % revisionVariants.length],
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
        defendedSeats:
          primaryShift.toProb < primaryShift.fromProb
            ? [primaryShift.seat]
            : topTrusted !== undefined
            ? [topTrusted]
            : undefined,
        voteIntent: topSuspect,
      },
      stanceSummary: `修正對 ${primaryShift.seat}號看法（${primaryShift.fromProb}->${primaryShift.toProb}）`,
      openingPhrase: opening,
    };
  }

  if (mode === 'self_defense' || mode === 'rebuttal') {
    const opening = pickFreshOpening(
      mode === 'self_defense'
        ? [
            '前面有人把焦點打到我這裡，我直接正面回應',
            '既然被點名要被推出去，我把自己的視角跟時間線講清楚',
            '針對剛才踩過來的論點，我直接把我的立場攤開講',
          ]
        : [
            '剛才聽完前面的指控，有幾個邏輯斷層我必須直接反駁',
            '針對場上剛丟出來的說法，我這裡要直接提出反證',
            '聽完前面幾位的踩人邏輯，我覺得方向有點偏掉',
            '有些點我沒辦法照單全收，必須先點出來對質',
          ],
      memory.usedOpenings,
      publicState.speeches
    );
    const accuserList =
      plan.accusedBySeats.length > 0
        ? formatSeatList(plan.accusedBySeats)
        : topSuspect !== undefined
        ? `${topSuspect}號`
        : '質疑我的人';
    const evidenceText =
      publicEvidence.length > 0 ? publicEvidence.slice(0, 2).join('，而且') : '';
    const counterTarget = plan.accusedBySeats[0] ?? topSuspect;
    const votePart = voteSentence ? `${voteSentence}，` : '';
    const speakerRef = buildPublicSpeakerRef(
      ctx,
      counterTarget !== undefined ? [counterTarget] : []
    );

    const content =
      mode === 'self_defense'
        ? `${opening}。${nightDesc}${votePart}${accuserList}說法站不住腳的地方在於，${
            evidenceText || '我的發言和投票一直都站在排除未知狼坑的位置上'
          }。${
            counterTarget !== undefined
              ? `反過來問 ${counterTarget}號（${summarizeSeatReason(
                  ctx,
                  counterTarget
                )}），你這輪急著想把我推下局，究竟是想幫誰擋刀？`
              : ''
          }${topTrusted ? `目前我比較認可 ${topTrusted}號的視角，希望好人冷靜別投錯輪次。` : ''}`
        : `${opening}。${nightDesc}${speakerRef ? `${speakerRef}，` : ''}${votePart}${
            evidenceText ? `關鍵事實是${evidenceText}，` : ''
          }${
            counterTarget !== undefined
              ? `但 ${counterTarget}號（${summarizeSeatReason(
                  ctx,
                  counterTarget
                )}）卻沒有解釋這段落差，這讓我對他的立場更懷疑。`
              : '整體邏輯根本串不起來。'
          }${topTrusted ? `反而 ${topTrusted}號的視角相對穩健，值得再多聽一輪。` : ''}`;

    return {
      content,
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: counterTarget !== undefined ? [counterTarget] : undefined,
        defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
        voteIntent: counterTarget,
      },
      stanceSummary: `正面反駁 ${accuserList}`,
      openingPhrase: opening,
    };
  }

  if (mode === 'hypothesis_compare' && plan.contestedSeers.length >= 2) {
    const opening = pickFreshOpening(
      [
        '場上現在兩邊預言家對跳，我們把兩條世界線拆開來比',
        '針對這兩張預言家的對立面，我直接用場上證據做交叉比對',
        '既然雙預已經對槓起來，我用各自帶動的人脈和發言來拆線',
        '兩張預言家的立場互斥，這輪必須先分出誰的視角能落地',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const bestLine = plan.worldLines[0];
    const worstLine = plan.worldLines[plan.worldLines.length - 1];
    const bestSeat = bestLine?.seerSeat ?? plan.contestedSeers[0];
    const worstSeat = worstLine?.seerSeat ?? plan.contestedSeers[1];
    const bestReason = bestLine?.supports[0] ?? '查驗線與投票立場比較一致';
    const worstReason = worstLine?.contradictions[0] ?? '邏輯鏈和場上好人資訊有衝突';
    const votePart = voteSentence ? `再加上${voteSentence}，` : '';
    const speakerRef = buildPublicSpeakerRef(ctx, [bestSeat, worstSeat]);

    const compareVariants = [
      `${opening}：${nightDesc}${speakerRef ? `${speakerRef}。` : ''}一邊是 ${bestSeat}號（${bestReason}），另一邊是 ${worstSeat}號（${worstReason}）。${votePart}兩條線擺在一起看，${bestSeat}號的說法明顯比較能串起整個局勢，所以這輪我傾向相信 ${bestSeat}號，先把 ${worstSeat}號這條線放進重點檢驗。`,
      `${opening}：${nightDesc}把 ${bestSeat}號跟 ${worstSeat}號放在同一張盤面上對照，${worstSeat}號這邊出現了${worstReason}；反觀 ${bestSeat}號目前${bestReason}。${votePart}所以這輪我會先相信 ${bestSeat}號，重點檢視支持 ${worstSeat}號的玩家。`,
    ];
    const content = compareVariants[variantSeed % compareVariants.length];

    return {
      content,
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: [worstSeat],
        defendedSeats: [bestSeat],
        voteIntent: worstSeat,
      },
      stanceSummary: `對比後相信 ${bestSeat}號、質疑 ${worstSeat}號`,
      openingPhrase: opening,
    };
  }

  if (mode === 'vote_explanation' && voteSentence) {
    const opening = pickFreshOpening(
      [
        '拿上一輪的投票紀錄來核對一下身分',
        '比起單聽誰嘴上說明，投票行為其實更騙不了人',
        '我們直接從上一輪交出去的票型反推狼坑',
        '說話可以包裝，但投票落點一定會留下痕跡',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const speakerRef = buildPublicSpeakerRef(
      ctx,
      topSuspect !== undefined ? [topSuspect] : []
    );
    const suspectPart =
      topSuspect !== undefined
        ? `從這條線追蹤下去，${topSuspect}號（${summarizeSeatReason(
            ctx,
            topSuspect
          )}）的立場一直很曖昧`
        : '目前看得出有人刻意跟著邊緣票走';
    const trustedPart =
      topTrusted !== undefined
        ? `，相較之下 ${topTrusted}號至少在關鍵票上沒有站歪`
        : '';

    const content = `${opening}。${nightDesc}${speakerRef ? `${speakerRef}，` : ''}${voteSentence}，${suspectPart}${trustedPart}。這輪投票我會根據實際票型去壓 ${
      topSuspect ?? '還沒交代清楚的位置'
    }號。`;

    return {
      content,
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
        defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
        voteIntent: topSuspect,
      },
      stanceSummary: `盤點票型並指向 ${topSuspect ?? '模糊位'}`,
      openingPhrase: opening,
    };
  }

  if (mode === 'recap_analysis') {
    const opening = pickFreshOpening(
      [
        '把到目前為止的夜況、發言跟票型串成一條時間線來看',
        '這輪資訊量比較夠了，我從整體盤面來梳理一下坑位',
        '一路聽到這個位置，我幫場上對一下前後發言的關聯',
        '把前面幾位的表態跟昨晚資訊接起來盤點一下',
        '從開局到現在的線索已經夠我們畫出幾條對位了',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const speakerRef = buildPublicSpeakerRef(
      ctx,
      topSuspect !== undefined ? [topSuspect] : []
    );
    const seerPart =
      plan.contestedSeers.length === 1
        ? `場上目前只有 ${plan.contestedSeers[0]}號單跳預言家，他的驗人線暫時先收著當基準。`
        : '';
    const evidenceLine =
      publicEvidence.length > 0 ? `${publicEvidence.slice(0, 2).join('；')}。` : '';
    const suspectLine =
      topSuspect !== undefined
        ? `綜合下來，${topSuspect}號（${summarizeSeatReason(ctx, topSuspect)}）的疑點比較集中${
            secondSuspect ? `，另外 ${secondSuspect}號的視角也需要一併檢視` : ''
          }。`
        : '目前還要再等後面幾位補足視角。';
    const trustLine =
      topTrusted !== undefined
        ? `至於 ${topTrusted}號目前表態算坦蕩，我先暫時放過一輪。`
        : '';

    const recapVariants = [
      `${opening}：${nightDesc}${speakerRef ? `${speakerRef}。` : ''}${
        voteSentence ? `${voteSentence}。` : ''
      }${seerPart}${evidenceLine}${suspectLine}${trustLine}`,
      `${opening}。${speakerRef ? `${speakerRef}，` : ''}${nightDesc}${suspectLine}${evidenceLine}${
        voteSentence ? `${voteSentence}。` : ''
      }${seerPart}${trustLine}`,
    ];

    return {
      content: recapVariants[variantSeed % recapVariants.length],
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
        defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
        voteIntent: topSuspect,
      },
      stanceSummary: `時間線複盤聚焦 ${topSuspect ?? '關鍵坑位'}`,
      openingPhrase: opening,
    };
  }

  if (mode === 'question_first') {
    const opening = pickFreshOpening(
      [
        '我有一個問題想先拋給場上',
        '先不急著蓋棺論定，我想聽大家解釋一個矛盾點',
        '聽到這輪我反而對一個位置越聽越困惑',
        '在交出這輪票之前，有件事我想先當場問清楚',
        '前面幾位聊得很快，但有個細節我想抓出來追問',
      ],
      memory.usedOpenings,
      publicState.speeches
    );
    const speakerRef = buildPublicSpeakerRef(
      ctx,
      topSuspect !== undefined ? [topSuspect] : []
    );
    const qVariants =
      topSuspect !== undefined
        ? [
            `${opening}：${speakerRef ? `${speakerRef}，但` : ''}為什麼 ${topSuspect}號的表現（${summarizeSeatReason(
              ctx,
              topSuspect
            )}）跟場上實際線索對不上？如果後面圓不回來，我這票就壓 ${topSuspect}號。`,
            `${opening}：大家都把目光掃過一次後，我想問 ${topSuspect}號，你前面（${summarizeSeatReason(
              ctx,
              topSuspect
            )}）到底是怎麼盤的？${
              topTrusted ? `相較之下 ${topTrusted}號清晰很多，` : ''
            }沒解釋清楚的話這輪很難保你。`,
            `${opening}：${nightDesc}${
              speakerRef ? `${speakerRef}，` : ''
            }那現在輪到 ${topSuspect}號這一線，你覺得誰比你更像要出局的位置？講不出來我只能點你。`,
          ]
        : [
            `${opening}：昨晚這樣走完，後置位誰能把整個局勢的邏輯串起來？我先拋磚引玉，聽完大家怎麼接再決定支持哪邊。`,
            `${opening}：${
              speakerRef ? `${speakerRef}，` : ''
            }後面幾位如果只是一味劃水過麥，好人根本沒辦法排坑，能不能給點實質對位？`,
          ];

    return {
      content: qVariants[variantSeed % qVariants.length],
      claim: {
        claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
        accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
        voteIntent: topSuspect,
      },
      stanceSummary: `先提問追打 ${topSuspect ?? '後置位'}`,
      openingPhrase: opening,
    };
  }

  // open_conclusion — diverse multi-structure variants referencing recent speakers
  const opening = pickFreshOpening(
    [
      '先直接講我的結論再補原因',
      '這輪我的態度很明確',
      '這輪不兜圈子，我先把目標講出來',
      '順著剛才的對話，我直接交代這輪立場',
      '以目前的場上資訊來看，我心裡已經有底',
      '聽完前面幾位的發言後，我先把自己的焦點釘下來',
    ],
    memory.usedOpenings,
    publicState.speeches
  );
  const speakerRef = buildPublicSpeakerRef(
    ctx,
    topSuspect !== undefined ? [topSuspect] : []
  );
  const openVariants =
    topSuspect !== undefined
      ? [
          `${opening}：這輪最需要處理的是 ${topSuspect}號，因為${summarizeSeatReason(
            ctx,
            topSuspect
          )}。${
            topTrusted
              ? `相較之下 ${topTrusted}號（${summarizeSeatReason(ctx, topTrusted)}）視角乾淨多了，`
              : ''
          }好人把節奏收緊，這輪別把票散掉。`,
          `${opening}，${speakerRef ? `${speakerRef}，` : ''}${nightDesc}我目前會把票型押向 ${topSuspect}號（${summarizeSeatReason(
            ctx,
            topSuspect
          )}）。${
            topTrusted ? `至於 ${topTrusted}號我暫時偏信，` : ''
          }大家如果有不同視角等下直接對質。`,
          `${opening}：${nightDesc}現在焦點很清楚，${topSuspect}號${summarizeSeatReason(
            ctx,
            topSuspect
          )}，一直沒給出讓人信服的解釋。${
            secondSuspect ? `如果 ${topSuspect}號能拍出硬邏輯，再回頭看 ${secondSuspect}號，` : ''
          }否則今天先收這張。`,
          `${opening}：${
            speakerRef ? `${speakerRef}，這點我同意一半。` : ''
          }真正卡住盤面的是 ${topSuspect}號（${summarizeSeatReason(
            ctx,
            topSuspect
          )}）${
            topTrusted ? `，而 ${topTrusted}號整體表現自然得多` : ''
          }，這輪沒意外我會集中打 ${topSuspect}號。`,
        ]
      : [
          `${opening}：這局先看緊單邊預言家給出來的驗人方向，把好人輪次穩住再推進。`,
          `${opening}：${speakerRef ? `${speakerRef}，` : ''}目前先跟著單邊預言家的查驗節奏走，等後面有人露出破綻再收票。`,
        ];

  return {
    content: openVariants[variantSeed % openVariants.length],
    claim: {
      claimedRole: playerPrivate.myRole === 'villager' ? 'villager' : undefined,
      accusedSeats: topSuspect !== undefined ? [topSuspect] : undefined,
      defendedSeats: topTrusted !== undefined ? [topTrusted] : undefined,
      voteIntent: topSuspect,
    },
    stanceSummary: `直接表態聚焦 ${topSuspect ?? '單邊線'}`,
    openingPhrase: opening,
  };
}

/**
 * Pure local situational speech composer (never relies on fixed personality templates).
 */
export function composeLocalSpeech(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): ComposedSpeech {
  const phase = ctx.publicState.phase;

  if (phase === 'LAST_WORDS') {
    return composeLastWords(ctx, plan);
  }

  if (phase === 'SHERIFF_SPEECH' || phase === 'SHERIFF_PK_SPEECH') {
    if (ctx.playerPrivate.myRole === 'seer') {
      return composeSeerReportSpeech(ctx, plan, false);
    }
    if (plan.shouldBluffSeer) {
      return composeSeerReportSpeech(ctx, plan, true);
    }
    return composeSheriffNonSeerSpeech(ctx, plan);
  }

  if (ctx.playerPrivate.myRole === 'seer') {
    return composeSeerReportSpeech(ctx, plan, false);
  }

  if (ctx.playerPrivate.myCamp === 'wolf') {
    if (plan.shouldBluffSeer) {
      return composeSeerReportSpeech(ctx, plan, true);
    }
    return composeWolfPretendSpeech(ctx, plan);
  }

  return composeBySpeechMode(ctx, plan, plan.speechMode, plan.targetLength);
}

/**
 * Generates short tactical wolf night-chat coordination message purely from board & situation.
 */
export function generateWolfChat(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan
): string | null {
  if (ctx.playerPrivate.myCamp !== 'wolf' || !ctx.teamPrivate) return null;

  const alreadySpokeTonight = ctx.teamPrivate.wolfChat.some(
    (m) => m.day === ctx.publicState.day && m.seat === ctx.playerPrivate.mySeat
  );
  if (alreadySpokeTonight) return null;

  const nonWolves = ctx.publicState.players
    .filter(
      (p) =>
        p.isAlive &&
        p.seat !== ctx.playerPrivate.mySeat &&
        !plan.wolfTeammates.has(p.seat)
    )
    .map((p) => p.seat);

  if (nonWolves.length === 0) return null;

  const seerTarget = nonWolves.find((s) => plan.claimedRoles[s] === 'seer');
  const godTarget = nonWolves.find((s) => {
    const r = plan.claimedRoles[s];
    return r && getRoleDef(r).category === 'god';
  });
  const sheriffTarget = nonWolves.find(
    (s) => ctx.publicState.players.find((p) => p.seat === s)?.isSheriff
  );
  const suggested = seerTarget ?? godTarget ?? sheriffTarget ?? pick(nonWolves);

  let chatMsg: string | null = null;

  if (ctx.publicState.day === 1) {
    if (ctx.publicState.rules.hasSheriff && ctx.playerPrivate.myRole === 'werewolf') {
      chatMsg = pick([
        `首夜先刀 ${suggested}號吧，明天白天看警上位置，有需要我來跳預言家搶警徽。`,
        `這刀先試 ${suggested}號，明天我們上警分散好人視角。`,
      ]);
    } else {
      chatMsg = pick([
        `第一晚資訊還少，先刀 ${suggested}號怎麼樣？`,
        `今晚統一刀 ${suggested}號，明天白天依場上發言決定要不要低調隱藏。`,
      ]);
    }
  } else if (ctx.playerPrivate.myRole === 'wolf_beauty') {
    chatMsg = `今晚先砍 ${suggested}號，我待會用狼美人魅惑另一張神職位。`;
  } else if (ctx.playerPrivate.myRole === 'white_wolf_king') {
    chatMsg = `今晚集中刀 ${suggested}號，明天神職只要敢露頭我就找機會自爆帶走。`;
  } else {
    chatMsg = pick([
      `這夜目標很明確了，直接砍 ${suggested}號！`,
      `建議今晚刀 ${suggested}號，他在白天對好人節奏帶動太大了。`,
    ]);
  }

  return chatMsg ? normalizeToZhTW(replaceJargonWithPlainZhTW(chatMsg)) : null;
}

function getLengthGuidance(targetLength: TargetSpeechLength): string {
  switch (targetLength) {
    case 'short':
      return '20～45 字的簡短自然口語發言（因為目前資訊稀少，切忌長篇大論）';
    case 'medium':
      return '55～100 字的自然口語發言';
    case 'detailed':
      return '110～190 字的深入推理口語發言（要點出具體座位號、票型或視角修正）';
  }
}

/**
 * Composes situational speech (with optional GEMINI_API_KEY enhancement + 4s timeout)
 * and records the final spoken utterance into AIMemory.
 * All generated speeches strictly undergo FactChecker.verifySpeechAgainstHistory verification.
 */
export async function generateAutonomousSpeech(
  ctx: AIReasoningContext,
  plan: AutonomousDecisionPlan,
  memory: AIMemory
): Promise<GeneratedSpeech> {
  const localResult = composeLocalSpeech(ctx, plan);
  let finalContent = localResult.content;

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      const model = process.env.GEMINI_MODEL?.trim() || 'gemini-2.0-flash';
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const aliveSeats = ctx.publicState.players
        .filter((p) => p.isAlive)
        .map((p) => `${p.seat}號(${p.name})`)
        .join('、');

      const recentSpeeches = ctx.publicState.speeches
        .filter((s) => !s.isWolfChat && s.day === ctx.publicState.day)
        .slice(-5)
        .map((s) => `${s.seat}號: ${s.content}`)
        .join('\n');

      const shiftSummary =
        plan.beliefShiftsThisTurn.length > 0
          ? `本輪觀點修正：${plan.beliefShiftsThisTurn
              .map((b) => `${b.seat}號(${b.fromProb}%→${b.toProb}%: ${b.reason})`)
              .join('；')}`
          : '';

      const avoidOpenings =
        ctx.memory.usedOpenings.length > 0
          ? `不可重複近期開頭：${ctx.memory.usedOpenings.slice(-5).join(' / ')}`
          : '';

      const prompt = [
        '你是《娛樂百分百》凹嗚狼人殺風格的台灣玩家，沒有任何固定人設標籤。請依照當前局勢與事實，用自然口語繁體中文改寫以下發言，保持原本的戰術立場、查驗或點名座位號不變。',
        `你的座位：${ctx.playerPrivate.mySeat}號｜發言策略模式：${plan.speechMode}｜階段：第${ctx.publicState.day}天 ${ctx.publicState.phase}`,
        `存活玩家：${aliveSeats}`,
        shiftSummary,
        avoidOpenings,
        recentSpeeches ? `本輪近期發言：\n${recentSpeeches}` : '',
        `你本輪的核心推理與立場：\n${localResult.content}`,
        `嚴格規則：僅輸出 1 段 ${getLengthGuidance(plan.targetLength)}。禁用「我認為 X 號是狼人」「我今天建議歸票 X 號」「我的分析如下……」「我覺得 Y 號比較像好人」這類制式模板句型，嚴禁任何狼人殺黑話（如金水、查殺、表水、歸票、站邊、衝票、悍跳、銀水、倒鉤、抗推、警徽流、退水、自刀），也不要加引號或標題。`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.78,
            maxOutputTokens: 280,
          },
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as {
          candidates?: Array<{
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const llmText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (llmText && llmText.length >= 8) {
          finalContent = llmText;
        }
      }
    } catch {
      // Fall back cleanly to local situational composer
    } finally {
      clearTimeout(timer);
    }
  }

  // Mandatory fact-check verification, hallucination repair, jargon ban & zh-TW normalization
  const verification = verifySpeechAgainstHistory(
    finalContent,
    {
      mySeat: ctx.playerPrivate.mySeat,
      players: ctx.publicState.players,
      playerPrivate: ctx.playerPrivate,
    },
    ctx.publicState.history
  );
  finalContent = verification.text;

  memory.recordMySpeech(
    ctx.publicState.day,
    ctx.publicState.phase,
    finalContent,
    localResult.stanceSummary,
    localResult.openingPhrase
  );

  return {
    content: finalContent,
    claim: localResult.claim,
  };
}
