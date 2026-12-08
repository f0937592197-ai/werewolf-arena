import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Moon, Sun, Crown, Flame, Swords, Sparkles, Crosshair } from 'lucide-react';
import type { GamePhase } from '@shared/types';
import { PHASE_LABELS } from '@/utils/gameLabels';

export interface PhaseBannerData {
  id: string;
  phase: GamePhase;
  title: string;
  subtitle: string;
  day: number;
}

interface PhaseOverlayProps {
  banner: PhaseBannerData | null;
}

export const PhaseOverlay: React.FC<PhaseOverlayProps> = ({ banner }) => {
  const renderIcon = (bannerItem: PhaseBannerData) => {
    const t = bannerItem.title;
    if (t.includes('自爆')) return <Flame className="w-6 h-6 text-rose-400" />;
    if (t.includes('決鬥')) return <Swords className="w-6 h-6 text-amber-300" />;
    if (t.includes('警長')) return <Crown className="w-6 h-6 text-amber-300" />;
    if (t.includes('開槍') || t.includes('帶走'))
      return <Crosshair className="w-6 h-6 text-rose-400" />;
    if (t.includes('傻瓜')) return <Sparkles className="w-6 h-6 text-teal-300" />;

    const isNight = PHASE_LABELS[bannerItem.phase]?.isNight;
    return isNight ? (
      <Moon className="w-6 h-6 text-violet-300" />
    ) : (
      <Sun className="w-6 h-6 text-amber-300" />
    );
  };

  return (
    <AnimatePresence>
      {banner && (
        <motion.div
          key={banner.id}
          initial={{ opacity: 0, y: -26, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -20, scale: 0.96 }}
          transition={{ duration: 0.28 }}
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none px-4 w-full max-w-lg"
        >
          <div className="gothic-panel shimmer-gold-border rounded-2xl px-5 py-3.5 flex items-center gap-4 shadow-[0_14px_44px_rgba(0,0,0,0.85)]">
            <div className="p-2.5 rounded-xl bg-black/50 border border-amber-400/35 shrink-0">
              {renderIcon(banner)}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-amber-300 tracking-wider">
                第 {banner.day} {PHASE_LABELS[banner.phase]?.isNight ? '夜' : '天'}
              </div>
              <div className="text-base sm:text-lg font-serif font-bold text-slate-100 truncate">
                {banner.title}
              </div>
              {banner.subtitle && (
                <div className="text-xs text-slate-300 line-clamp-2">{banner.subtitle}</div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
