import React, { useState } from 'react';
import { Volume2, VolumeX, Settings, Home, BookOpen, History } from 'lucide-react';
import { WolfLogo } from './RoleArtwork';
import type { ConnectionStatus } from '@/services/socketClient';
import { soundEngine } from '@/audio/soundEngine';

interface NavbarProps {
  connectionStatus: ConnectionStatus;
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenSettings: () => void;
  onNavigateHome: () => void;
  onOpenCodex: () => void;
  onOpenHistory: () => void;
  inActiveGame: boolean;
  currentView: string;
}

export const Navbar: React.FC<NavbarProps> = ({
  connectionStatus,
  isMuted,
  onToggleMute,
  onOpenSettings,
  onNavigateHome,
  onOpenCodex,
  onOpenHistory,
  inActiveGame,
  currentView,
}) => {
  const [confirmExit, setConfirmExit] = useState(false);

  const handleHomeClick = () => {
    soundEngine.playClick();
    if (inActiveGame) {
      setConfirmExit(true);
    } else {
      onNavigateHome();
    }
  };

  const statusMeta = {
    connected: { text: '伺服器已連線', dot: 'bg-emerald-400 shadow-[0_0_8px_#34d399]' },
    connecting: { text: '連線中...', dot: 'bg-amber-400 animate-pulse' },
    disconnected: { text: '連線中斷', dot: 'bg-rose-500 shadow-[0_0_8px_#f43f5e]' },
  }[connectionStatus];

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-amber-500/20 bg-[#08070d]/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-3">
          {/* Brand */}
          <button
            type="button"
            onClick={handleHomeClick}
            className="flex items-center gap-2.5 group text-left focus:outline-none"
          >
            <WolfLogo
              size={38}
              className="transition-transform duration-300 group-hover:scale-105 drop-shadow-[0_0_12px_rgba(212,175,55,0.4)]"
            />
            <div>
              <div className="font-display font-bold tracking-wider text-sm sm:text-base text-transparent bg-clip-text bg-gradient-to-r from-[#f3d87a] via-[#d4af37] to-[#c8d0e0]">
                WEREWOLF ARENA
              </div>
              <div className="text-[11px] text-slate-400 tracking-wide hidden sm:block">
                10人凹嗚狼人殺・暗黑月夜神殿
              </div>
            </div>
          </button>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* Connection Indicator */}
            <div
              className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs text-slate-300"
              title={statusMeta.text}
            >
              <span className={`w-2 h-2 rounded-full ${statusMeta.dot}`} />
              <span>{statusMeta.text}</span>
            </div>

            {!inActiveGame && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onOpenCodex();
                  }}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm border transition-all ${
                    currentView === 'codex'
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:border-amber-400/35 hover:text-amber-200'
                  }`}
                >
                  <BookOpen className="w-4 h-4" />
                  <span className="hidden sm:inline">角色圖鑑</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    onOpenHistory();
                  }}
                  className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm border transition-all ${
                    currentView === 'history'
                      ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                      : 'bg-white/5 border-white/10 text-slate-300 hover:border-amber-400/35 hover:text-amber-200'
                  }`}
                >
                  <History className="w-4 h-4" />
                  <span className="hidden sm:inline">歷史戰績</span>
                </button>
              </>
            )}

            {/* Sound Toggle */}
            <button
              type="button"
              onClick={onToggleMute}
              title={isMuted ? '開啟音效' : '靜音'}
              className="p-2 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:border-amber-400/40 hover:text-amber-200 transition-colors"
            >
              {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
            </button>

            {/* Settings */}
            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onOpenSettings();
              }}
              title="系統設定"
              className="p-2 rounded-lg bg-white/5 border border-white/10 text-slate-300 hover:border-amber-400/40 hover:text-amber-200 transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>

            {/* Return Home */}
            {currentView !== 'home' && (
              <button
                type="button"
                onClick={handleHomeClick}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs sm:text-sm bg-rose-950/50 border border-rose-500/30 text-rose-200 hover:bg-rose-900/60 transition-colors"
              >
                <Home className="w-4 h-4" />
                <span className="hidden sm:inline">{inActiveGame ? '離開對局' : '主畫面'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Confirm Exit Modal if in active game */}
      {confirmExit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
          <div className="gothic-panel rounded-2xl max-w-sm w-full p-6 space-y-4">
            <h3 className="text-lg font-serif font-bold text-amber-300">確定要離開目前對局？</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              若目前為進行中的對局，離開房間將會中斷你的遊戲參與並清除斷線重連憑證。
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="px-4 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-slate-300 hover:bg-white/10"
              >
                繼續對局
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmExit(false);
                  onNavigateHome();
                }}
                className="px-4 py-2 rounded-lg bg-rose-700 hover:bg-rose-600 text-sm font-medium text-white"
              >
                確認離開
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
