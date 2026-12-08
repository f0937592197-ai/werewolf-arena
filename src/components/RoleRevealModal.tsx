import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, AlertTriangle, Check, X } from 'lucide-react';
import type { PrivatePlayerInfo, RoleId } from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { RoleEmblem, WolfLogo } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface RoleRevealModalProps {
  isOpen: boolean;
  privateInfo: PrivatePlayerInfo | null;
  thiefMustPickWolf: boolean;
  isThiefPhase: boolean;
  onThiefPick: (chosenRole: RoleId) => Promise<void>;
  onClose: () => void;
}

export const RoleRevealModal: React.FC<RoleRevealModalProps> = ({
  isOpen,
  privateInfo,
  thiefMustPickWolf,
  isThiefPhase,
  onThiefPick,
  onClose,
}) => {
  const [flipped, setFlipped] = useState(false);
  const [picking, setPicking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const thiefOptions = privateInfo?.thiefOptions ?? null;
  const isThiefPicking = Boolean(isThiefPhase && thiefOptions && thiefOptions.length === 2);

  useEffect(() => {
    if (isOpen && !isThiefPicking) {
      setErrorMsg(null);
      setFlipped(false);
      const timer = window.setTimeout(() => {
        setFlipped(true);
        soundEngine.playCardFlip();
      }, 260);
      return () => window.clearTimeout(timer);
    }
    setFlipped(false);
  }, [isOpen, isThiefPicking]);

  if (!isOpen || !privateInfo) return null;

  const roleDef = getRoleDef(privateInfo.myRole);

  const hasWolfInOptions = Boolean(
    isThiefPicking && thiefOptions?.some((r) => getRoleDef(r).camp === 'wolf')
  );

  const handleChooseThiefCard = async (chosen: RoleId) => {
    soundEngine.playCardFlip();
    setErrorMsg(null);
    setPicking(true);
    try {
      await onThiefPick(chosen);
      // Do NOT call onClose() here: the incoming game:state transitions this modal
      // smoothly from Thief selection into the 3D tarot card reveal of the chosen role.
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '選擇底牌失敗');
    } finally {
      setPicking(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 overflow-y-auto"
      >
        <motion.div
          initial={{ scale: 0.9, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          className="gothic-panel shimmer-gold-border rounded-3xl max-w-2xl w-full max-h-[92vh] overflow-y-auto my-auto p-6 sm:p-8 relative space-y-6"
        >
          {!isThiefPicking && (
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-xl bg-white/5 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {isThiefPicking ? (
            /* Thief 2-card selection UI */
            <div className="space-y-5 text-center">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-200 text-xs font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                盜賊開局抉擇 · 12 牌池剩餘底牌
              </div>

              <h2 className="text-2xl font-serif font-bold text-amber-200">
                你是本局盜賊，請從兩張底牌中擇一進場
              </h2>

              {thiefMustPickWolf && hasWolfInOptions ? (
                <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 flex items-center justify-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                  <span>
                    規則「見狼必選狼」已生效！兩張底牌中包含狼人陣營角色，你必須選擇狼人牌！
                  </span>
                </div>
              ) : (
                <p className="text-xs sm:text-sm text-slate-300">
                  未被選中的另一張底牌將被埋入牌底（本局不會登場），這將是你獨有的資訊優勢。
                </p>
              )}

              {errorMsg && (
                <div className="p-2.5 rounded-xl bg-rose-950/80 border border-rose-500/60 text-xs text-rose-200">
                  {errorMsg}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                {(thiefOptions ?? []).map((optRoleId, idx) => {
                  const def = getRoleDef(optRoleId);
                  const blockedByRule =
                    thiefMustPickWolf && hasWolfInOptions && def.camp !== 'wolf';

                  return (
                    <button
                      key={`${optRoleId}-${idx}`}
                      type="button"
                      disabled={picking || blockedByRule}
                      onClick={() => handleChooseThiefCard(optRoleId)}
                      className={`gothic-card rounded-2xl p-5 flex flex-col items-center text-center gap-3 transition-all ${
                        blockedByRule
                          ? 'opacity-40 cursor-not-allowed grayscale'
                          : 'hover:-translate-y-1 hover:border-amber-400 hover:shadow-[0_0_24px_rgba(212,175,55,0.25)]'
                      }`}
                    >
                      <RoleEmblem roleId={optRoleId} size={82} />
                      <div>
                        <div className="text-lg font-serif font-bold text-slate-100">
                          {def.name}
                        </div>
                        <div
                          className="text-[11px] font-semibold mt-0.5"
                          style={{ color: def.camp === 'wolf' ? '#fb7185' : '#38bdf8' }}
                        >
                          {def.camp === 'wolf' ? '狼人陣營' : '好人陣營'}
                        </div>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">{def.shortDesc}</p>
                      <span className="mt-auto px-4 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/50 text-xs font-bold text-amber-200">
                        {blockedByRule ? '見狼必選狼（不可選）' : `選擇成為 ${def.name}`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* 3D Tarot Card Flip Reveal */
            <div className="flex flex-col items-center space-y-6">
              <div className="text-center space-y-1">
                <div className="text-xs text-amber-300 font-semibold tracking-wider">
                  第 {privateInfo.mySeat} 號席位・秘密底牌
                </div>
                <h2 className="text-2xl font-serif font-bold text-slate-100">你的本局身分</h2>
              </div>

              <div
                className="perspective-1000 w-64 h-80 cursor-pointer"
                onClick={() => {
                  soundEngine.playCardFlip();
                  setFlipped((f) => !f);
                }}
              >
                <div
                  className={`relative w-full h-full duration-700 preserve-3d transition-transform ${
                    flipped ? 'rotate-y-180' : ''
                  }`}
                >
                  {/* Card Back */}
                  <div className="absolute inset-0 backface-hidden rounded-3xl gothic-card border-2 border-amber-500/50 flex flex-col items-center justify-center gap-4 p-6">
                    <WolfLogo size={92} />
                    <div className="font-display text-sm tracking-widest text-amber-300">
                      WEREWOLF ARENA
                    </div>
                    <div className="text-xs text-slate-400">點擊翻開塔羅底牌</div>
                  </div>

                  {/* Card Front */}
                  <div className="absolute inset-0 backface-hidden rotate-y-180 rounded-3xl bg-gradient-to-b from-[#1e1538] to-[#0c0817] border-2 border-amber-400/70 flex flex-col items-center justify-between p-5 text-center shadow-[0_0_35px_rgba(212,175,55,0.28)]">
                    <div className="w-full flex items-center justify-between text-[11px]">
                      <span className="text-amber-300 font-bold">{privateInfo.mySeat} 號</span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          roleDef.camp === 'wolf'
                            ? 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                            : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                        }`}
                      >
                        {roleDef.camp === 'wolf' ? '狼人陣營' : '好人陣營'}
                      </span>
                    </div>

                    <RoleEmblem roleId={roleDef.id} size={104} />

                    <div className="space-y-1.5">
                      <div className="text-2xl font-serif font-bold text-amber-200">
                        {roleDef.name}
                      </div>
                      <p className="text-[11px] text-slate-300 leading-relaxed line-clamp-3">
                        {roleDef.shortDesc}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Teammates / Tips */}
              <div className="w-full space-y-2.5 text-xs">
                {privateInfo.wolfTeammates && privateInfo.wolfTeammates.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200">
                    <span className="font-bold">狼隊同伴：</span>
                    {privateInfo.wolfTeammates
                      .map((w) => `${w.seat} 號（${getRoleDef(w.role).name}）`)
                      .join('、')}
                  </div>
                )}

                <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 text-slate-300 leading-relaxed">
                  <span className="text-amber-300 font-semibold">操作心法：</span>
                  {roleDef.tips}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onClose();
                }}
                className="w-full sm:w-auto px-8 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b7891d] hover:from-[#f3d87a] hover:to-[#d4af37] text-[#08070d] font-bold text-sm flex items-center justify-center gap-2"
              >
                <Check className="w-4 h-4" />
                記住底牌，進入神殿對局
              </button>
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
