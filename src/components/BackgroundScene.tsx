import React, { useMemo } from 'react';
import type { GamePhase } from '@shared/types';
import { PHASE_LABELS } from '@/utils/gameLabels';

interface BackgroundSceneProps {
  phase?: GamePhase;
  winner?: 'wolf' | 'good' | null;
}

export const BackgroundScene: React.FC<BackgroundSceneProps> = ({ phase, winner }) => {
  const isNight = phase ? PHASE_LABELS[phase]?.isNight : true;
  const isWolfPhase = phase === 'NIGHT_WOLF' || phase === 'NIGHT_WOLF_BEAUTY';
  const isGameOver = phase === 'GAME_OVER' && winner;

  const fireflies = useMemo(
    () =>
      Array.from({ length: 18 }, (_, i) => ({
        id: i,
        left: `${(i * 17 + 9) % 94}%`,
        top: `${(i * 23 + 11) % 86}%`,
        delay: `${(i % 6) * 0.8}s`,
        duration: `${4 + (i % 4) * 1.4}s`,
        size: i % 3 === 0 ? 4 : 2.5,
      })),
    []
  );

  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none select-none">
      {/* Base Sky Gradient */}
      <div
        className="absolute inset-0 transition-all duration-1000"
        style={{
          background: isGameOver
            ? winner === 'good'
              ? 'radial-gradient(circle at 50% 18%, rgba(212,175,55,0.22) 0%, #120d22 50%, #08070d 100%)'
              : 'radial-gradient(circle at 50% 18%, rgba(185,28,58,0.28) 0%, #150916 50%, #08070d 100%)'
            : isWolfPhase
              ? 'radial-gradient(circle at 50% 14%, rgba(190,18,60,0.24) 0%, #130918 52%, #08070d 100%)'
              : isNight
                ? 'radial-gradient(circle at 50% 14%, rgba(76,56,145,0.28) 0%, #0e0b1a 55%, #08070d 100%)'
                : 'radial-gradient(circle at 50% 12%, rgba(212,155,65,0.20) 0%, #1a132c 52%, #08070d 100%)',
        }}
      />

      {/* Glowing Moon / Blood Moon / Dawn Sun */}
      <div
        className="absolute left-1/2 -translate-x-1/2 top-10 w-64 h-64 rounded-full blur-3xl transition-all duration-1000"
        style={{
          background: isWolfPhase
            ? 'rgba(225, 29, 72, 0.24)'
            : isNight
              ? 'rgba(167, 139, 250, 0.16)'
              : 'rgba(245, 190, 88, 0.2)',
        }}
      />

      <div
        className="absolute right-[10%] top-14 w-24 h-24 rounded-full transition-all duration-1000 opacity-55"
        style={{
          background: isWolfPhase
            ? 'radial-gradient(circle at 35% 35%, #fda4af, #9f1239 70%, transparent)'
            : isNight
              ? 'radial-gradient(circle at 35% 35%, #f8fafc, #94a3b8 65%, transparent)'
              : 'radial-gradient(circle at 35% 35%, #fef08a, #d97706 70%, transparent)',
          boxShadow: isWolfPhase
            ? '0 0 50px rgba(225, 29, 72, 0.45)'
            : isNight
              ? '0 0 42px rgba(203, 213, 225, 0.28)'
              : '0 0 55px rgba(245, 158, 11, 0.35)',
        }}
      />

      {/* Drifting Mist Layer */}
      <div
        className="absolute -inset-x-20 bottom-0 h-72 opacity-30 animate-mist-drift"
        style={{
          background:
            'radial-gradient(ellipse at 30% 80%, rgba(91, 68, 158, 0.28), transparent 60%), radial-gradient(ellipse at 70% 85%, rgba(158, 27, 50, 0.18), transparent 60%)',
        }}
      />

      {/* Gothic Forest Silhouette */}
      <svg
        viewBox="0 0 1440 220"
        preserveAspectRatio="none"
        className="absolute bottom-0 left-0 w-full h-36 opacity-50"
      >
        <path
          d="M0,220 L0,170 L35,140 L55,168 L90,115 L125,165 L155,145 L190,180 L235,125 L265,172 L310,148 L345,180 L395,120 L435,175 L485,150 L535,185 L590,130 L630,175 L690,152 L740,185 L795,118 L835,172 L890,142 L940,178 L995,128 L1040,170 L1100,145 L1155,182 L1210,122 L1260,175 L1320,140 L1375,176 L1440,145 L1440,220 Z"
          fill="#06050a"
        />
      </svg>

      {/* Firefly / Ember Particles */}
      {fireflies.map((f) => (
        <span
          key={f.id}
          className="absolute rounded-full animate-pulse"
          style={{
            left: f.left,
            top: f.top,
            width: f.size,
            height: f.size,
            backgroundColor: isWolfPhase ? '#fb7185' : isNight ? '#d4af37' : '#fde68a',
            boxShadow: `0 0 10px ${isWolfPhase ? '#e11d48' : '#d4af37'}`,
            animationDelay: f.delay,
            animationDuration: f.duration,
            opacity: 0.45,
          }}
        />
      ))}
    </div>
  );
};
