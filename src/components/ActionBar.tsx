import React, { useEffect, useState } from 'react';
import {
  Send,
  SkipForward,
  Crosshair,
  Shield,
  Eye,
  FlaskConical,
  Skull,
  Heart,
  Crown,
  Swords,
  Flame,
  Ban,
  Sparkles,
} from 'lucide-react';
import type { ClientGameState, DeathSkillPayload, NightActionPayload } from '@shared/types';
import { QUICK_WEREWOLF_PHRASES } from '@/utils/gameLabels';
import { soundEngine } from '@/audio/soundEngine';

interface ActionBarProps {
  gameState: ClientGameState;
  selectedSeat: number | null;
  onClearSelection: () => void;
  onNightAction: (payload: NightActionPayload) => Promise<void>;
  onSendWolfChat: (content: string) => Promise<void>;
  onSheriffSignup: (join: boolean) => Promise<void>;
  onSheriffWithdraw: () => Promise<void>;
  onSpeak: (content: string, endTurn?: boolean) => Promise<void>;
  onEndSpeech: () => Promise<void>;
  onVote: (targetSeat: number | null) => Promise<void>;
  onDeathSkill: (payload: DeathSkillPayload) => Promise<void>;
  onWhiteWolfDestruct: (targetSeat: number) => Promise<void>;
  onKnightDuel: (targetSeat: number) => Promise<void>;
  onOpenThiefModal: () => void;
}

export const ActionBar: React.FC<ActionBarProps> = ({
  gameState,
  selectedSeat,
  onClearSelection,
  onNightAction,
  onSendWolfChat,
  onSheriffSignup,
  onSheriffWithdraw,
  onSpeak,
  onEndSpeech,
  onVote,
  onDeathSkill,
  onWhiteWolfDestruct,
  onKnightDuel,
  onOpenThiefModal,
}) => {
  const [speechText, setSpeechText] = useState('');
  const [wolfChatText, setWolfChatText] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [sheriffSignupChoice, setSheriffSignupChoice] = useState<boolean | null>(null);

  useEffect(() => {
    setActionError(null);
    if (gameState.phase !== 'SHERIFF_SIGNUP') {
      setSheriffSignupChoice(null);
    }
  }, [gameState.gameId, gameState.phase, gameState.day]);

  const priv = gameState.privateInfo;
  const mySeat = priv?.mySeat ?? 0;
  const myPlayer = gameState.players.find((p) => p.seat === mySeat);
  const isAlive = myPlayer?.isAlive ?? false;
  const phase = gameState.phase;

  const wrap = async (fn: () => Promise<void>) => {
    setActionError(null);
    setBusy(true);
    try {
      await fn();
      onClearSelection();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : '操作失敗');
    } finally {
      setBusy(false);
    }
  };

  const renderWolfChatBox = () => {
    if (phase !== 'NIGHT_WOLF' || priv?.myCamp !== 'wolf' || !isAlive) return null;
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const msg = wolfChatText.trim();
          if (!msg) return;
          soundEngine.playClick();
          wrap(async () => {
            await onSendWolfChat(msg);
            setWolfChatText('');
          });
        }}
        className="flex items-center gap-2 pt-2 border-t border-rose-500/20"
      >
        <span className="text-[11px] font-bold text-rose-300 shrink-0">🐺 狼隊密談</span>
        <input
          type="text"
          maxLength={120}
          value={wolfChatText}
          onChange={(e) => setWolfChatText(e.target.value)}
          placeholder="傳送僅狼隊可見的夜聊訊息（今晚行動與策略討論）..."
          className="flex-1 px-3 py-1.5 rounded-xl bg-rose-950/40 border border-rose-500/30 text-xs text-rose-100 placeholder:text-rose-300/40 focus:outline-none focus:border-rose-400"
        />
        <button
          type="submit"
          disabled={busy || !wolfChatText.trim()}
          className="px-3 py-1.5 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1"
        >
          <Send className="w-3.5 h-3.5" />
          密談
        </button>
      </form>
    );
  };

  const renderSpecialDayAbilities = () => {
    if (!isAlive) return null;
    const canWWK =
      priv?.whiteWolfDestructAvailable &&
      (phase === 'DAY_SPEECH' ||
        phase === 'SHERIFF_SPEECH' ||
        phase === 'SHERIFF_PK_SPEECH' ||
        phase === 'DAY_PK_SPEECH');
    const canKnight = priv?.knightDuelAvailable && phase === 'DAY_SPEECH';

    if (!canWWK && !canKnight) return null;

    return (
      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10">
        {canWWK && (
          <button
            type="button"
            disabled={busy || !selectedSeat || selectedSeat === mySeat}
            onClick={() => {
              if (!selectedSeat) return;
              soundEngine.playWolfKill();
              wrap(() => onWhiteWolfDestruct(selectedSeat));
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-800/80 hover:bg-rose-700 disabled:opacity-40 border border-rose-400/50 text-xs font-bold text-rose-100"
          >
            <Flame className="w-3.5 h-3.5" />
            {selectedSeat && selectedSeat !== mySeat
              ? `白狼王自爆帶走 ${selectedSeat} 號`
              : '請先點選座位發動白狼王自爆'}
          </button>
        )}

        {canKnight && (
          <button
            type="button"
            disabled={busy || !selectedSeat || selectedSeat === mySeat}
            onClick={() => {
              if (!selectedSeat) return;
              soundEngine.playGunshot();
              wrap(() => onKnightDuel(selectedSeat));
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600/80 hover:bg-amber-500 disabled:opacity-40 border border-amber-300/60 text-xs font-bold text-[#08070d]"
          >
            <Swords className="w-3.5 h-3.5" />
            {selectedSeat && selectedSeat !== mySeat
              ? `騎士翻牌決鬥 ${selectedSeat} 號`
              : '請先點選座位發動騎士決鬥'}
          </button>
        )}
      </div>
    );
  };

  const renderContent = () => {
    // 1. Thief Selection
    if (phase === 'THIEF_SELECTION') {
      if (priv?.thiefOptions) {
        return (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-violet-200">
              你是本局的「盜賊」，請從兩張剩餘底牌中二選一作為你的最終身分！
            </div>
            <button
              type="button"
              onClick={() => {
                soundEngine.playCardFlip();
                onOpenThiefModal();
              }}
              className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <Sparkles className="w-4 h-4" />
              開啟盜賊底牌抉擇
            </button>
          </div>
        );
      }
      return (
        <div className="text-xs sm:text-sm text-slate-300">
          盜賊正在檢視底牌並選擇身分，請稍候...
        </div>
      );
    }

    // 2. NIGHT_WOLF
    if (phase === 'NIGHT_WOLF' && priv?.myCamp === 'wolf' && isAlive) {
      return (
        <div className="space-y-3">
          {gameState.myNightActionSubmitted ? (
            <div className="text-xs sm:text-sm text-emerald-300">
              已提交今晚狼刀目標，等待狼隊與系統結算...
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-rose-200">
                {selectedSeat
                  ? `已鎖定擊殺目標：${selectedSeat} 號玩家`
                  : '請點選上方座位指定今晚擊殺目標，或選擇空刀'}
              </div>
              <div className="flex items-center gap-2">
                {gameState.rules.wolfCanEmptyKill && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      soundEngine.playClick();
                      wrap(() =>
                        onNightAction({ actionType: 'wolf_kill', targetSeat: null })
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
                  >
                    今晚空刀
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy || !selectedSeat}
                  onClick={() => {
                    if (!selectedSeat) return;
                    soundEngine.playWolfKill();
                    wrap(() =>
                      onNightAction({ actionType: 'wolf_kill', targetSeat: selectedSeat })
                    );
                  }}
                  className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
                >
                  <Skull className="w-4 h-4" />
                  確認擊殺
                </button>
              </div>
            </div>
          )}
          {renderWolfChatBox()}
        </div>
      );
    }

    // 3. NIGHT_WOLF_BEAUTY
    if (phase === 'NIGHT_WOLF_BEAUTY' && priv?.myRole === 'wolf_beauty' && isAlive) {
      const lastCharmed = priv.wolfBeautyState?.lastCharmedSeat;
      const invalidSame = selectedSeat !== null && selectedSeat === lastCharmed;
      const invalidSelf = selectedSeat === mySeat;
      return (
        <div className="space-y-3">
          {gameState.myNightActionSubmitted ? (
            <div className="text-xs sm:text-sm text-pink-300">已完成今晚魅惑操作...</div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-pink-200">
                {lastCharmed
                  ? `上晚已魅惑 ${lastCharmed} 號（今晚不可連魅）。請選擇一名其他玩家：`
                  : '狼美人請點選座位魅惑一名玩家，若你出局他將一同殉情：'}
              </div>
              <button
                type="button"
                disabled={busy || !selectedSeat || invalidSame || invalidSelf}
                onClick={() => {
                  if (!selectedSeat) return;
                  soundEngine.playClick();
                  wrap(() =>
                    onNightAction({
                      actionType: 'wolf_beauty_charm',
                      targetSeat: selectedSeat,
                    })
                  );
                }}
                className="px-5 py-2 rounded-xl bg-pink-700 hover:bg-pink-600 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
              >
                <Heart className="w-4 h-4" />
                {invalidSelf
                  ? '不可魅惑自己'
                  : invalidSame
                    ? '不可連續兩晚魅惑同一人'
                    : selectedSeat
                      ? `魅惑 ${selectedSeat} 號`
                      : '確認魅惑'}
              </button>
            </div>
          )}
        </div>
      );
    }

    // 4. NIGHT_SEER
    if (phase === 'NIGHT_SEER' && priv?.myRole === 'seer' && isAlive) {
      const checks = priv.seerChecks ?? [];
      return (
        <div className="space-y-2.5">
          {checks.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[11px]">
              <span className="text-sky-300 font-semibold">查驗紀錄：</span>
              {checks.map((c, idx) => (
                <span
                  key={idx}
                  className={`px-2 py-0.5 rounded-md border ${
                    c.camp === 'wolf'
                      ? 'bg-rose-500/20 border-rose-400/40 text-rose-200'
                      : 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                  }`}
                >
                  D{c.day} {c.targetSeat}號：{c.camp === 'wolf' ? '指認狼人' : '認證好人'}
                </span>
              ))}
            </div>
          )}
          {gameState.myNightActionSubmitted ? (
            <div className="text-xs sm:text-sm text-sky-300">已完成今晚查驗，靜待天亮...</div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-sky-200">
                {selectedSeat && selectedSeat !== mySeat
                  ? `準備查驗 ${selectedSeat} 號玩家的真實陣營`
                  : '預言家請點選上方座位查驗一名玩家'}
              </div>
              <button
                type="button"
                disabled={busy || !selectedSeat || selectedSeat === mySeat}
                onClick={() => {
                  if (!selectedSeat) return;
                  soundEngine.playCardFlip();
                  wrap(() =>
                    onNightAction({ actionType: 'seer_check', targetSeat: selectedSeat })
                  );
                }}
                className="px-5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
              >
                <Eye className="w-4 h-4" />
                確認查驗
              </button>
            </div>
          )}
        </div>
      );
    }

    // 5. NIGHT_WITCH
    if (phase === 'NIGHT_WITCH' && priv?.myRole === 'witch' && isAlive) {
      const ws = priv.witchState;
      return (
        <div className="space-y-2.5">
          {gameState.myNightActionSubmitted ? (
            <div className="text-xs sm:text-sm text-purple-300">女巫已行動完畢，等待天亮...</div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs sm:text-sm text-purple-200 font-medium">
                  {ws?.tonightVictimSeat
                    ? `今晚被狼人襲擊的是：${ws.tonightVictimSeat} 號玩家`
                    : '今晚為平安夜（狼人空刀或無人受襲）'}
                </div>
                <div className="text-[11px] text-slate-400">
                  剩餘藥劑：解藥 {ws?.hasAntidote ? '1 瓶' : '已用盡'} · 毒藥{' '}
                  {ws?.hasPoison ? '1 瓶' : '已用盡'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ws?.hasAntidote && ws.tonightVictimSeat && ws.canSaveTonightVictim && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      soundEngine.playClick();
                      wrap(() =>
                        onNightAction({
                          actionType: 'witch_action',
                          witchUseAntidote: true,
                          witchPoisonTarget: null,
                        })
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white flex items-center gap-1.5"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    使用解藥救 {ws.tonightVictimSeat} 號
                  </button>
                )}

                {ws?.hasPoison && (
                  <button
                    type="button"
                    disabled={busy || !selectedSeat || selectedSeat === mySeat}
                    onClick={() => {
                      if (!selectedSeat) return;
                      soundEngine.playClick();
                      wrap(() =>
                        onNightAction({
                          actionType: 'witch_action',
                          witchUseAntidote: false,
                          witchPoisonTarget: selectedSeat,
                        })
                      );
                    }}
                    className="px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-600 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
                  >
                    <Skull className="w-3.5 h-3.5" />
                    {selectedSeat && selectedSeat !== mySeat
                      ? `使用毒藥毒殺 ${selectedSeat} 號`
                      : '選取目標使用毒藥'}
                  </button>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    soundEngine.playClick();
                    wrap(() =>
                      onNightAction({
                        actionType: 'witch_action',
                        witchUseAntidote: false,
                        witchPoisonTarget: null,
                      })
                    );
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
                >
                  不用藥
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    // 6. NIGHT_GUARD
    if (phase === 'NIGHT_GUARD' && priv?.myRole === 'guard' && isAlive) {
      const lastGuarded = priv.guardState?.lastGuardedSeat;
      const consecutiveBlocked =
        !gameState.rules.guardConsecutiveSameTarget &&
        selectedSeat !== null &&
        selectedSeat === lastGuarded;

      return (
        <div className="space-y-2.5">
          {gameState.myNightActionSubmitted ? (
            <div className="text-xs sm:text-sm text-emerald-300">已完成今晚守護任務...</div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-emerald-200">
                {lastGuarded && !gameState.rules.guardConsecutiveSameTarget
                  ? `昨晚已守護 ${lastGuarded} 號（今晚不可連守）。請點選要守護的座位：`
                  : '守衛請點選座位守護一名玩家（可自守或空守）：'}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    soundEngine.playClick();
                    wrap(() =>
                      onNightAction({ actionType: 'guard_protect', targetSeat: null })
                    );
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
                >
                  今晚空守
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedSeat || consecutiveBlocked}
                  onClick={() => {
                    if (!selectedSeat) return;
                    soundEngine.playClick();
                    wrap(() =>
                      onNightAction({ actionType: 'guard_protect', targetSeat: selectedSeat })
                    );
                  }}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
                >
                  <Shield className="w-4 h-4" />
                  {consecutiveBlocked
                    ? '不可連守同一人'
                    : selectedSeat
                      ? `守護 ${selectedSeat} 號`
                      : '確認守護'}
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    // 7. SHERIFF_SIGNUP
    if (phase === 'SHERIFF_SIGNUP' && isAlive) {
      const alreadyJoined = gameState.sheriffCandidates.includes(mySeat);
      const alreadySubmitted = alreadyJoined || sheriffSignupChoice !== null;
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-amber-200">
            {alreadySubmitted
              ? alreadyJoined || sheriffSignupChoice
                ? '你已報名上警競選，等待其他玩家表態...'
                : '你已選擇不上警（警下投票），等待其他玩家表態...'
              : '警長競選報名開始！上警者將參與競選發言，當選警長擁有 1.5 票權重與號召投票優勢。'}
          </div>
          {!alreadySubmitted && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playClick();
                  wrap(async () => {
                    await onSheriffSignup(true);
                    setSheriffSignupChoice(true);
                  });
                }}
                className="px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 bg-amber-500/25 hover:bg-amber-500/40 border border-amber-400 text-amber-200"
              >
                <Crown className="w-4 h-4" />
                競選警長 (上警)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playClick();
                  wrap(async () => {
                    await onSheriffSignup(false);
                    setSheriffSignupChoice(false);
                  });
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
              >
                不上警 (警下投票)
              </button>
            </div>
          )}
        </div>
      );
    }

    // 8. SHERIFF_VOTE / SHERIFF_PK_VOTE
    if ((phase === 'SHERIFF_VOTE' || phase === 'SHERIFF_PK_VOTE') && isAlive) {
      const candidates =
        phase === 'SHERIFF_PK_VOTE' ? gameState.pkCandidates : gameState.sheriffCandidates;
      const aliveCount = gameState.players.filter((p) => p.isAlive).length;
      const isCandidateBlocked = candidates.includes(mySeat) && candidates.length < aliveCount;
      const validTarget = selectedSeat !== null && candidates.includes(selectedSeat);

      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-amber-200">
            {isCandidateBlocked
              ? '你是警上候選人，本輪無法參與警長投票，請等待警下玩家投票。'
              : gameState.myVoteSubmitted
                ? gameState.votingState?.myVoteTarget === null
                  ? '你已完成警長投票（選擇「棄票」），等待其他玩家投票...'
                  : typeof gameState.votingState?.myVoteTarget === 'number'
                    ? `你已完成警長投票（已投給 ${gameState.votingState.myVoteTarget} 號），等待其他玩家投票...`
                    : '你已完成警長投票，等待其他玩家投票...'
                : `請點選警上候選人（${candidates.map((s) => `${s}號`).join('、')}）投出警徽一票：`}
          </div>
          {!isCandidateBlocked && !gameState.myVoteSubmitted && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playVote();
                  wrap(() => onVote(null));
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
              >
                棄票
              </button>
              <button
                type="button"
                disabled={busy || !validTarget}
                onClick={() => {
                  if (!selectedSeat) return;
                  soundEngine.playVote();
                  wrap(() => onVote(selectedSeat));
                }}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-bold text-[#08070d]"
              >
                {validTarget ? `投票選 ${selectedSeat} 號為警長` : '請選擇候選人'}
              </button>
            </div>
          )}
        </div>
      );
    }

    // 9. SHERIFF_HANDOVER
    if (
      phase === 'SHERIFF_HANDOVER' ||
      priv?.canUseSkill?.skillType === 'sheriff_handover'
    ) {
      if (priv?.canUseSkill?.skillType === 'sheriff_handover') {
        return (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-amber-200">
              身為警長出局，請點選一名存活玩家移交警徽，或直接撕毀警徽！
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playClick();
                  wrap(() =>
                    onDeathSkill({ skillType: 'sheriff_handover', targetSeat: null })
                  );
                }}
                className="px-4 py-2 rounded-xl bg-rose-900/70 hover:bg-rose-800 border border-rose-400/40 text-xs font-bold text-rose-100 flex items-center gap-1"
              >
                <Ban className="w-3.5 h-3.5" />
                撕毀警徽
              </button>
              <button
                type="button"
                disabled={busy || !selectedSeat || selectedSeat === mySeat}
                onClick={() => {
                  if (!selectedSeat) return;
                  soundEngine.playSheriffFanfare();
                  wrap(() =>
                    onDeathSkill({
                      skillType: 'sheriff_handover',
                      targetSeat: selectedSeat,
                    })
                  );
                }}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-xs font-bold text-[#08070d] flex items-center gap-1.5"
              >
                <Crown className="w-4 h-4" />
                {selectedSeat ? `移交警徽給 ${selectedSeat} 號` : '請選取移交對象'}
              </button>
            </div>
          </div>
        );
      }
      return (
        <div className="text-xs sm:text-sm text-amber-200">
          正在等待出局警長決定移交或撕毀警徽...
        </div>
      );
    }

    // 10. DEATH SKILLS (Hunter / Black Wolf King)
    if (phase === 'NIGHT_DEATH_SKILL' || phase === 'DAY_DEATH_SKILL') {
      const skill = priv?.canUseSkill;
      if (skill && (skill.skillType === 'hunter' || skill.skillType === 'black_wolf_king')) {
        const isHunter = skill.skillType === 'hunter';
        return (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-rose-200 font-medium">
              {isHunter
                ? '獵人發動死後技能！請點選場上一名存活玩家開槍帶走，或選擇不開槍：'
                : '黑狼王發動死後技能！請點選場上一名存活玩家帶走，或放棄技能：'}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playClick();
                  wrap(() =>
                    onDeathSkill({ skillType: skill.skillType, targetSeat: null })
                  );
                }}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
              >
                {isHunter ? '選擇不開槍' : '放棄技能'}
              </button>
              <button
                type="button"
                disabled={busy || !selectedSeat || selectedSeat === mySeat}
                onClick={() => {
                  if (!selectedSeat) return;
                  soundEngine.playGunshot();
                  wrap(() =>
                    onDeathSkill({
                      skillType: skill.skillType,
                      targetSeat: selectedSeat,
                    })
                  );
                }}
                className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 text-xs font-bold text-white flex items-center gap-1.5"
              >
                <Crosshair className="w-4 h-4" />
                {selectedSeat
                  ? isHunter
                    ? `開槍帶走 ${selectedSeat} 號`
                    : `帶走 ${selectedSeat} 號`
                  : '請點選目標座位'}
              </button>
            </div>
          </div>
        );
      }
      return (
        <div className="text-xs sm:text-sm text-slate-300">
          出局玩家正在抉擇是否發動死亡技能...
        </div>
      );
    }

    // 11. DAY_VOTE / DAY_PK_VOTE
    if (phase === 'DAY_VOTE' || phase === 'DAY_PK_VOTE') {
      if (!isAlive || !myPlayer?.canVote) {
        return (
          <div className="text-xs sm:text-sm text-slate-400">
            {!isAlive
              ? '你已出局，目前正在觀戰放逐投票...'
              : '你已因翻牌傻瓜失去投票權，請等待其他玩家投票。'}
          </div>
        );
      }
      if (phase === 'DAY_PK_VOTE') {
        const hasNonPkVoters = gameState.players.some(
          (p) => p.isAlive && p.canVote && !gameState.pkCandidates.includes(p.seat)
        );
        if (hasNonPkVoters && gameState.pkCandidates.includes(mySeat)) {
          return (
            <div className="text-xs sm:text-sm text-amber-200">
              你是本輪平票 PK 候選人，無法參與 PK 投票，請等待其他玩家投票...
            </div>
          );
        }
      }
      if (gameState.myVoteSubmitted) {
        return (
          <div className="text-xs sm:text-sm text-emerald-300">
            {gameState.votingState?.myVoteTarget === null
              ? '你已完成放逐投票（選擇「棄票」），等待其他玩家計票中...'
              : typeof gameState.votingState?.myVoteTarget === 'number'
                ? `你已完成放逐投票（已投給 ${gameState.votingState.myVoteTarget} 號玩家），等待其他玩家計票中...`
                : '已完成投票，等待其他玩家計票中...'}
          </div>
        );
      }
      const pkRestricted =
        phase === 'DAY_PK_VOTE' &&
        selectedSeat !== null &&
        !gameState.pkCandidates.includes(selectedSeat);

      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs sm:text-sm text-amber-200">
            {phase === 'DAY_PK_VOTE'
              ? `PK 投票！僅可投給平票候選人（${gameState.pkCandidates.map((s) => `${s}號`).join('、')}）或棄票：`
              : selectedSeat
                ? `準備投票放逐：${selectedSeat} 號玩家`
                : '請點選上方座位投票放逐嫌疑人，或選擇棄票'}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                soundEngine.playVote();
                wrap(() => onVote(null));
              }}
              className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs text-slate-200"
            >
              棄票
            </button>
            <button
              type="button"
              disabled={busy || !selectedSeat || pkRestricted}
              onClick={() => {
                if (!selectedSeat) return;
                soundEngine.playVote();
                wrap(() => onVote(selectedSeat));
              }}
              className="px-5 py-2 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-40 text-xs font-bold text-white"
            >
              {pkRestricted
                ? 'PK 輪僅可投平票者'
                : selectedSeat
                  ? `投票放逐 ${selectedSeat} 號`
                  : '確認投票'}
            </button>
          </div>
        </div>
      );
    }

    // 12. SPEECH PHASES (DAY_SPEECH, DAY_PK_SPEECH, SHERIFF_SPEECH, SHERIFF_PK_SPEECH, LAST_WORDS)
    const isSpeechPhase =
      phase === 'DAY_SPEECH' ||
      phase === 'DAY_PK_SPEECH' ||
      phase === 'SHERIFF_SPEECH' ||
      phase === 'SHERIFF_PK_SPEECH' ||
      phase === 'LAST_WORDS';

    if (isSpeechPhase) {
      const isMyTurn = gameState.currentSpeakerSeat === mySeat;
      const isSheriffCandidate =
        (phase === 'SHERIFF_SPEECH' || phase === 'SHERIFF_PK_SPEECH') &&
        gameState.sheriffCandidates.includes(mySeat) &&
        !gameState.sheriffWithdrawn.includes(mySeat);

      return (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs sm:text-sm text-amber-200 font-medium">
              {isMyTurn
                ? '輪到你發言！請輸入你的觀點後送出，或直接結束發言。'
                : `目前由 ${gameState.currentSpeakerSeat ?? '-'} 號玩家發言中，請聆聽...`}
            </div>
            {isSheriffCandidate && isAlive && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  soundEngine.playClick();
                  wrap(() => onSheriffWithdraw());
                }}
                className="px-3 py-1.5 rounded-xl bg-rose-900/60 hover:bg-rose-800 border border-rose-400/40 text-xs font-medium text-rose-200"
              >
                退出警長競選
              </button>
            )}
          </div>

          {isMyTurn && (
            <>
              {/* Quick Taiwan Werewolf Phrases */}
              <div className="flex flex-wrap items-center gap-1.5 pb-1">
                {QUICK_WEREWOLF_PHRASES.map((phrase, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSpeechText((prev) => (prev ? `${prev} ${phrase}` : phrase))}
                    className="max-w-full text-left px-2.5 py-1 rounded-lg bg-white/5 hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/40 text-[11px] text-slate-300 hover:text-amber-200 transition-colors"
                  >
                    {phrase}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const txt = speechText.trim();
                  if (!txt) return;
                  soundEngine.playClick();
                  wrap(async () => {
                    await onSpeak(txt, false);
                    setSpeechText('');
                  });
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  maxLength={280}
                  value={speechText}
                  onChange={(e) => setSpeechText(e.target.value)}
                  placeholder="輸入你的發言內容（可分多次送出，最後按結束發言）..."
                  className="flex-1 px-3.5 py-2 rounded-xl bg-[#110d20] border border-white/15 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    disabled={busy || !speechText.trim()}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#08070d] text-xs font-bold flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    送出發言
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      soundEngine.playClick();
                      wrap(async () => {
                        if (speechText.trim()) {
                          await onSpeak(speechText.trim(), true);
                          setSpeechText('');
                        } else {
                          await onEndSpeech();
                        }
                      });
                    }}
                    className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-xs font-bold text-slate-100 flex items-center gap-1.5"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    結束發言
                  </button>
                </div>
              </form>
            </>
          )}

          {renderSpecialDayAbilities()}
        </div>
      );
    }

    // Default waiting / night passive state
    return (
      <div className="space-y-2">
        <div className="text-xs sm:text-sm text-slate-300">
          {gameState.phasePrompt || '系統正在推進階段流程，請稍候...'}
        </div>
        {renderWolfChatBox()}
      </div>
    );
  };

  return (
    <div className="gothic-panel shimmer-gold-border rounded-2xl p-4 space-y-2">
      {actionError && (
        <div className="px-3 py-1.5 rounded-lg bg-rose-950/80 border border-rose-500/50 text-xs text-rose-200">
          {actionError}
        </div>
      )}
      {renderContent()}
    </div>
  );
};
