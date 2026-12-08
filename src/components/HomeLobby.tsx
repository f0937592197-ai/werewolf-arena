import React from 'react';
import { motion } from 'framer-motion';
import {
  Bot,
  Users,
  Layers,
  BookOpen,
  History,
  Settings,
  Star,
  Sparkles,
  ChevronRight,
  UserCheck,
} from 'lucide-react';
import { BOARD_LIST } from '@shared/boards';
import type { BoardConfig, BoardId } from '@shared/types';
import { WolfLogo } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface HomeLobbyProps {
  playerName: string;
  onChangePlayerName: (name: string) => void;
  onStartSoloQuick: (boardId: BoardId) => void;
  onGoMultiplayer: () => void;
  onGoBoardLobby: () => void;
  onGoCodex: () => void;
  onGoHistory: () => void;
  onOpenSettings: () => void;
  onSelectBoardPreview: (board: BoardConfig) => void;
}

export const HomeLobby: React.FC<HomeLobbyProps> = ({
  playerName,
  onChangePlayerName,
  onStartSoloQuick,
  onGoMultiplayer,
  onGoBoardLobby,
  onGoCodex,
  onGoHistory,
  onOpenSettings,
  onSelectBoardPreview,
}) => {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-10">
      {/* Hero Section */}
      <motion.section
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45 }}
        className="gothic-panel shimmer-gold-border rounded-3xl p-6 sm:p-10 relative overflow-hidden"
      >
        <div className="absolute -right-12 -top-12 w-72 h-72 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
        <div className="absolute -left-16 -bottom-16 w-72 h-72 rounded-full bg-rose-700/15 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row items-center justify-between gap-8">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 text-center sm:text-left">
            <motion.div
              animate={{ y: [0, -6, 0] }}
              transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
              className="shrink-0"
            >
              <WolfLogo
                size={112}
                className="drop-shadow-[0_0_24px_rgba(212,175,55,0.45)]"
              />
            </motion.div>

            <div className="space-y-3 max-w-2xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-200 text-xs font-medium">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                經典《娛樂百分百》節奏 × 暗黑月夜神殿美學
              </div>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-wide text-transparent bg-clip-text bg-gradient-to-r from-[#fff3c4] via-[#d4af37] to-[#e2e8f0]">
                WEREWOLF ARENA
                <span className="block text-xl sm:text-2xl font-serif font-bold text-amber-200/90 mt-1">
                  10人凹嗚狼人殺
                </span>
              </h1>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
                支援「1人＋9位自主推理 AI」單機推演，或即時「多人連線＋AI 補位」開房同樂。
                涵蓋經典預女獵守、警長盜賊局、白狼王爆裂局與騎士魅影進階板子。
              </p>
            </div>
          </div>

          {/* Nickname Card */}
          <div className="w-full lg:w-80 shrink-0 rounded-2xl bg-[#0b0915]/85 border border-amber-500/25 p-5 space-y-3">
            <label className="flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-300 uppercase">
              <UserCheck className="w-4 h-4" />
              玩家暱稱設定
            </label>
            <input
              type="text"
              maxLength={14}
              value={playerName}
              onChange={(e) => onChangePlayerName(e.target.value)}
              placeholder="輸入你的稱號（最多14字）"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#151126] border border-white/15 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400 transition-colors"
            />
            <p className="text-[11px] text-slate-400">
              暱稱將自動儲存於本機，用於單人開局與多人大廳顯示。
            </p>
          </div>
        </div>

        {/* Primary CTAs */}
        <div className="relative z-10 grid grid-cols-1 md:grid-cols-3 gap-4 mt-8">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onStartSoloQuick('yule_thief_sheriff');
            }}
            className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-amber-500/25 via-amber-600/15 to-[#171229] border border-amber-400/50 hover:border-amber-300 transition-all shadow-lg hover:shadow-amber-500/15"
          >
            <div className="flex items-center justify-between">
              <span className="p-2.5 rounded-xl bg-amber-500/20 text-amber-300">
                <Bot className="w-6 h-6" />
              </span>
              <ChevronRight className="w-5 h-5 text-amber-300 transition-transform group-hover:translate-x-1" />
            </div>
            <h2 className="mt-4 text-lg font-serif font-bold text-amber-200">AI 單人對戰</h2>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              一鍵開啟「凹嗚警長盜賊局」，與 9 位自主邏輯推理 AI 展開即刻交鋒。
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onGoMultiplayer();
            }}
            className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-rose-700/25 via-rose-900/15 to-[#171229] border border-rose-400/40 hover:border-rose-300 transition-all shadow-lg hover:shadow-rose-500/15"
          >
            <div className="flex items-center justify-between">
              <span className="p-2.5 rounded-xl bg-rose-500/20 text-rose-300">
                <Users className="w-6 h-6" />
              </span>
              <ChevronRight className="w-5 h-5 text-rose-300 transition-transform group-hover:translate-x-1" />
            </div>
            <h2 className="mt-4 text-lg font-serif font-bold text-rose-200">線上多人連線</h2>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              建立公開或私人房號，邀請好友同桌對戰，不足 10 人可自由勾選 AI 補位。
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onGoBoardLobby();
            }}
            className="group relative overflow-hidden rounded-2xl p-5 text-left bg-gradient-to-br from-violet-700/25 via-indigo-950/20 to-[#171229] border border-violet-400/40 hover:border-violet-300 transition-all shadow-lg hover:shadow-violet-500/15"
          >
            <div className="flex items-center justify-between">
              <span className="p-2.5 rounded-xl bg-violet-500/20 text-violet-300">
                <Layers className="w-6 h-6" />
              </span>
              <ChevronRight className="w-5 h-5 text-violet-300 transition-transform group-hover:translate-x-1" />
            </div>
            <h2 className="mt-4 text-lg font-serif font-bold text-violet-200">板子選擇大廳</h2>
            <p className="mt-1 text-xs text-slate-300 leading-relaxed">
              自由挑選 4 大 10 人板子，檢視職能配置並自訂警長、女巫自救、自爆等細部規則。
            </p>
          </button>
        </div>
      </motion.section>

      {/* Secondary Navigation Cards */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onGoCodex();
          }}
          className="gothic-card rounded-2xl p-4 flex items-center gap-4 text-left hover:border-amber-400/50 transition-all group"
        >
          <div className="p-3 rounded-xl bg-sky-500/15 text-sky-300 group-hover:scale-105 transition-transform">
            <BookOpen className="w-5 h-5" />
          </div>
          <div>
            <div className="font-serif font-bold text-slate-100">角色圖鑑</div>
            <div className="text-xs text-slate-400">查閱 12 位角色技能與實戰攻略</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onGoHistory();
          }}
          className="gothic-card rounded-2xl p-4 flex items-center gap-4 text-left hover:border-amber-400/50 transition-all group"
        >
          <div className="p-3 rounded-xl bg-emerald-500/15 text-emerald-300 group-hover:scale-105 transition-transform">
            <History className="w-5 h-5" />
          </div>
          <div>
            <div className="font-serif font-bold text-slate-100">歷史戰績</div>
            <div className="text-xs text-slate-400">復盤過往勝敗、底牌與投票紀錄</div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onOpenSettings();
          }}
          className="gothic-card rounded-2xl p-4 flex items-center gap-4 text-left hover:border-amber-400/50 transition-all group"
        >
          <div className="p-3 rounded-xl bg-amber-500/15 text-amber-300 group-hover:scale-105 transition-transform">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <div className="font-serif font-bold text-slate-100">遊戲設定</div>
            <div className="text-xs text-slate-400">調整音效音量、暱稱與 AI 預設節奏</div>
          </div>
        </button>
      </section>

      {/* Quick Preview of 4 Boards */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-serif font-bold text-amber-200">四大 10 人殿堂板子</h2>
            <p className="text-xs text-slate-400 mt-0.5">點擊卡片立即進入板子大廳調整規則或開局</p>
          </div>
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onGoBoardLobby();
            }}
            className="text-xs text-amber-300 hover:text-amber-200 flex items-center gap-1"
          >
            檢視完整板子與自訂規則 <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {BOARD_LIST.map((board) => (
            <button
              key={board.id}
              type="button"
              onClick={() => {
                soundEngine.playClick();
                onSelectBoardPreview(board);
              }}
              className="gothic-card rounded-2xl p-5 text-left flex flex-col justify-between hover:-translate-y-1 hover:border-amber-400/55 transition-all"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border"
                    style={{
                      color: board.accentColor,
                      borderColor: `${board.accentColor}55`,
                      backgroundColor: `${board.accentColor}15`,
                    }}
                  >
                    {board.difficulty}
                  </span>
                  <span className="flex items-center gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3 h-3 ${
                          i < board.difficultyStars
                            ? 'text-amber-400 fill-amber-400'
                            : 'text-slate-700'
                        }`}
                      />
                    ))}
                  </span>
                </div>
                <h3 className="text-base font-serif font-bold text-slate-100">{board.name}</h3>
                <p className="text-[11px] text-amber-300/80">{board.subtitle}</p>
                <p className="text-xs text-slate-400 line-clamp-3 leading-relaxed">
                  {board.tagline}
                </p>
              </div>
              <div className="mt-4 pt-3 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-300">
                <span>{board.defaultRules.hasSheriff ? '含警長競選' : '無警長'}</span>
                <span className="text-amber-300">進入選擇 →</span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
