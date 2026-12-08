import type { AIVoiceId, HostVoiceId } from './types';

export interface VoiceSynthesisProfile {
  id: string;
  label: string;
  description: string;
  neuralVoice: string;
  taiwanVoice: string;
  macosVoice: 'Meijia' | 'Tingting' | 'Sinji';
  openaiVoice: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';
  neuralRate: string;
  neuralPitch: string;
  browserRate: number;
  browserPitch: number;
  browserLang?: string;
  sampleText: string;
}

export interface AIVoiceProfile extends VoiceSynthesisProfile {
  id: AIVoiceId;
}

export interface HostVoiceProfile extends VoiceSynthesisProfile {
  id: HostVoiceId;
}

export const AI_VOICE_PROFILES: Record<AIVoiceId, AIVoiceProfile> = {
  voice_1: {
    id: 'voice_1',
    label: '聲線一號（沉穩男聲）',
    description: '自然清晰的台灣華語男聲，語速平穩。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'onyx',
    neuralRate: '+0%',
    neuralPitch: '-3Hz',
    browserRate: 0.98,
    browserPitch: 0.9,
    browserLang: 'zh-TW',
    sampleText: '這輪我先聽前面幾位的發言，再決定要怎麼投。',
  },
  voice_2: {
    id: 'voice_2',
    label: '聲線二號（清亮男聲）',
    description: '字句明快清楚、略具節奏感的年輕男聲。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'echo',
    neuralRate: '+6%',
    neuralPitch: '+4Hz',
    browserRate: 1.06,
    browserPitch: 1.05,
    browserLang: 'zh-TW',
    sampleText: '注意一下剛剛投票的順序，這裡面一定有資訊可以思考。',
  },
  voice_3: {
    id: 'voice_3',
    label: '聲線三號（溫潤女聲）',
    description: '柔和從容的台灣女聲，語調自然親切。',
    neuralVoice: 'zh-TW-HsiaoYuNeural',
    taiwanVoice: 'zh-TW-HsiaoYuNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'shimmer',
    neuralRate: '-4%',
    neuralPitch: '+0Hz',
    browserRate: 0.93,
    browserPitch: 1.02,
    browserLang: 'zh-TW',
    sampleText: '我們先對齊一下昨晚與今天的場上資訊，不要太快下定論。',
  },
  voice_4: {
    id: 'voice_4',
    label: '聲線四號（清晰女聲）',
    description: '咬字俐落的台灣華語女聲，適合長段分析。',
    neuralVoice: 'zh-TW-HsiaoChenNeural',
    taiwanVoice: 'zh-TW-HsiaoChenNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'nova',
    neuralRate: '+3%',
    neuralPitch: '+2Hz',
    browserRate: 1.02,
    browserPitch: 1.08,
    browserLang: 'zh-TW',
    sampleText: '我來整理一下剛剛雙方互相指認的時間線，大家聽聽看合不合理。',
  },
  voice_5: {
    id: 'voice_5',
    label: '聲線五號（輕快女聲）',
    description: '靈動鮮明的年輕女聲，語調富於變化。',
    neuralVoice: 'zh-TW-HsiaoChenNeural',
    taiwanVoice: 'zh-TW-HsiaoChenNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'nova',
    neuralRate: '+8%',
    neuralPitch: '+7Hz',
    browserRate: 1.08,
    browserPitch: 1.16,
    browserLang: 'zh-TW',
    sampleText: '等一下，這兩個人的說法明顯互相矛盾喔，大家有發現嗎？',
  },
  voice_6: {
    id: 'voice_6',
    label: '聲線六號（低厚男聲）',
    description: '音色偏低厚重、從容沉著的嗓音。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'onyx',
    neuralRate: '-6%',
    neuralPitch: '-7Hz',
    browserRate: 0.9,
    browserPitch: 0.82,
    browserLang: 'zh-TW',
    sampleText: '資訊還不夠多，我先保留判斷，把票投給疑點最大的位置。',
  },
  voice_7: {
    id: 'voice_7',
    label: '聲線七號（沉著男聲）',
    description: '音質均衡、口氣坦誠自然的台灣男聲。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'alloy',
    neuralRate: '+2%',
    neuralPitch: '-1Hz',
    browserRate: 1.0,
    browserPitch: 0.96,
    browserLang: 'zh-TW',
    sampleText: '我修正一下上一輪的想法，因為剛剛的投票結果改變了我的判斷。',
  },
  voice_8: {
    id: 'voice_8',
    label: '聲線八號（自然女聲）',
    description: '語氣平實流暢、音色亮麗的親切女聲。',
    neuralVoice: 'zh-TW-HsiaoYuNeural',
    taiwanVoice: 'zh-TW-HsiaoYuNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'fable',
    neuralRate: '+5%',
    neuralPitch: '+4Hz',
    browserRate: 1.04,
    browserPitch: 1.12,
    browserLang: 'zh-TW',
    sampleText: '如果我是被懷疑的那一方，我會先把自己的投票原因講清楚。',
  },
  voice_9: {
    id: 'voice_9',
    label: '聲線九號（微慢男聲）',
    description: '節奏稍緩、帶有思索停頓感的低音男聲。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'echo',
    neuralRate: '-8%',
    neuralPitch: '-5Hz',
    browserRate: 0.88,
    browserPitch: 0.86,
    browserLang: 'zh-TW',
    sampleText: '慢著，從這兩輪的出局順序來推算，夜裡發生的事可能沒那麼單純。',
  },
  voice_10: {
    id: 'voice_10',
    label: '聲線十號（爽朗女聲）',
    description: '語速明朗有力、表達直接的台灣女聲。',
    neuralVoice: 'zh-TW-HsiaoChenNeural',
    taiwanVoice: 'zh-TW-HsiaoChenNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'shimmer',
    neuralRate: '+6%',
    neuralPitch: '+3Hz',
    browserRate: 1.07,
    browserPitch: 1.1,
    browserLang: 'zh-TW',
    sampleText: '不管上一輪支持哪一邊，這輪出現新的矛盾我們就得重新分析一次！',
  },
};

export const AI_VOICE_IDS: AIVoiceId[] = Object.keys(AI_VOICE_PROFILES) as AIVoiceId[];
export const AI_VOICE_LIST: AIVoiceProfile[] = Object.values(AI_VOICE_PROFILES);

// Dedicated mysterious, crisp Host Narrator voices (distinct from AI player voices)
export const HOST_VOICE_PROFILES: Record<HostVoiceId, HostVoiceProfile> = {
  host_classic_taiwan: {
    id: 'host_classic_taiwan',
    label: '經典台灣主持人（沉穩神秘）',
    description: '清晰富節奏感的台灣華語旁白聲線，不喧賓奪主且具桌遊主持儀式感。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'onyx',
    neuralRate: '-4%',
    neuralPitch: '-6Hz',
    browserRate: 0.94,
    browserPitch: 0.85,
    browserLang: 'zh-TW',
    sampleText: '天黑了，請所有玩家閉眼。狼人請睜眼，確認同伴並選擇今晚的襲擊目標。',
  },
  host_narrator_female: {
    id: 'host_narrator_female',
    label: '月夜女法官（清冷神秘）',
    description: '冷靜優雅的台灣女聲法官，字正腔圓、掌控全場節奏。',
    neuralVoice: 'zh-TW-HsiaoYuNeural',
    taiwanVoice: 'zh-TW-HsiaoYuNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'shimmer',
    neuralRate: '-5%',
    neuralPitch: '-3Hz',
    browserRate: 0.93,
    browserPitch: 0.95,
    browserLang: 'zh-TW',
    sampleText: '天亮了，所有玩家請睜眼。昨晚的結果已經公布，現在進入警長競選階段。',
  },
  host_narrator_male: {
    id: 'host_narrator_male',
    label: '神殿男法官（清晰播報）',
    description: '標準台灣華語男播音員聲線，層次分明、指令明確。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'alloy',
    neuralRate: '-2%',
    neuralPitch: '-2Hz',
    browserRate: 0.96,
    browserPitch: 0.9,
    browserLang: 'zh-TW',
    sampleText: '預言家請睜眼，選擇今晚要查驗的玩家。預言家請閉眼。',
  },
  host_dramatic_male: {
    id: 'host_dramatic_male',
    label: '暗夜低音司儀（深沉氛圍）',
    description: '偏低厚沉穩的劇場旁白聲線，營造濃厚的黑夜懸念氛圍。',
    neuralVoice: 'zh-TW-YunJheNeural',
    taiwanVoice: 'zh-TW-YunJheNeural',
    macosVoice: 'Meijia',
    openaiVoice: 'onyx',
    neuralRate: '-8%',
    neuralPitch: '-8Hz',
    browserRate: 0.88,
    browserPitch: 0.8,
    browserLang: 'zh-TW',
    sampleText: '投票結果已公布。遊戲尚未結束，夜幕再次降臨，請所有玩家閉眼。',
  },
};

export const HOST_VOICE_LIST: HostVoiceProfile[] = Object.values(HOST_VOICE_PROFILES);

export function getAIVoiceProfile(
  voiceId?: AIVoiceId,
  seat?: number
): AIVoiceProfile {
  const resolvedId =
    voiceId && AI_VOICE_PROFILES[voiceId]
      ? voiceId
      : typeof seat === 'number' && seat > 0
        ? AI_VOICE_IDS[(seat - 1) % AI_VOICE_IDS.length]
        : 'voice_1';
  const base = AI_VOICE_PROFILES[resolvedId];
  if (typeof seat === 'number' && seat > 0) {
    const rateOffset = ((seat % 3) - 1) * 0.02;
    const pitchOffset = ((seat % 4) - 1.5) * 0.02;
    return {
      ...base,
      browserRate: Number(Math.min(1.22, Math.max(0.82, base.browserRate + rateOffset)).toFixed(2)),
      browserPitch: Number(Math.min(1.26, Math.max(0.76, base.browserPitch + pitchOffset)).toFixed(2)),
    };
  }
  return base;
}

export function getHostVoiceProfile(hostVoiceId?: HostVoiceId): HostVoiceProfile {
  if (hostVoiceId && HOST_VOICE_PROFILES[hostVoiceId]) {
    return HOST_VOICE_PROFILES[hostVoiceId];
  }
  return HOST_VOICE_PROFILES.host_classic_taiwan;
}

export function pickDistinctAIVoiceIds(count: number, exclude: AIVoiceId[] = []): AIVoiceId[] {
  const excluded = new Set(exclude);
  const pool = AI_VOICE_IDS.filter((id) => !excluded.has(id));
  const shuffled = [...(pool.length > 0 ? pool : AI_VOICE_IDS)];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const result: AIVoiceId[] = [];
  for (let i = 0; i < count; i++) {
    result.push(shuffled[i % shuffled.length]);
  }
  return result;
}

export function estimateSpeechDurationMs(text: string, rate = 1): number {
  const cleanLen = text.replace(/\s+/g, '').length;
  const safeRate = Math.max(0.65, Math.min(1.6, rate));
  const rawMs = (cleanLen / 4.6) * 1000 + 850;
  return Math.max(1800, Math.min(28000, Math.round(rawMs / safeRate)));
}
