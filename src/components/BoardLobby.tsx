import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Star,
  SlidersHorizontal,
  BookOpen,
  Bot,
  Users,
  X,
  RotateCcw,
  Check,
  Sparkles,
} from 'lucide-react';
import { BOARD_LIST } from '@shared/boards';
import { getRoleDef } from '@shared/roles';
import type { AISpeed, BoardConfig, BoardId, RoleId, RuleModules } from '@shared/types';
import { AI_SPEED_LABELS, RULE_MODULE_META } from '@/utils/gameLabels';
import { RoleEmblem } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface BoardLobbyProps {
  initialBoardId?: BoardId;
  defaultAISpeed: AISpeed;
  onBack: () => void;
  onStartAIGame: (boardId: BoardId, rules: RuleModules, aiSpeed: AISpeed) => void;
  onCreateMultiplayerWithBoard: (boardId: BoardId, rules: RuleModules) => void;
  onOpenCodexForBoard: (roles: RoleId[]) => void;
}

export const BoardLobby: React.FC<BoardLobbyProps> = ({
  initialBoardId = 'yule_thief_sheriff',
  defaultAISpeed,
  onBack,
  onStartAIGame,
  onCreateMultiplayerWithBoard,
  onOpenCodexForBoard,
}) => {
  const [selectedBoardId, setSelectedBoardId] = useState<BoardId>(initialBoardId);
  const [customRulesByBoard, setCustomRulesByBoard] = useState<Record<BoardId, RuleModules>>(() => {
    const map = {} as Record<BoardId, RuleModules>;
    BOARD_LIST.forEach((b) => {
      map[b.id] = { ...b.defaultRules };
    });
    return map;
  });
  const [aiSpeed, setAiSpeed] = useState<AISpeed>(defaultAISpeed);
  const [drawerBoard, setDrawerBoard] = useState<BoardConfig | null>(null);

  const selectedBoard = BOARD_LIST.find((b) => b.id === selectedBoardId) ?? BOARD_LIST[0];
  const currentRules = customRulesByBoard[selectedBoard.id];

  const updateRule = <K extends keyof RuleModules>(
    boardId: BoardId,
    key: K,
    value: RuleModules[K]
  ) => {
    soundEngine.playClick();
    setCustomRulesByBoard((prev) => ({
      ...prev,
      [boardId]: {
        ...prev[boardId],
        [key]: value,
      },
    }));
  };

  const resetBoardRules = (board: BoardConfig) => {
    soundEngine.playClick();
    setCustomRulesByBoard((prev) => ({
      ...prev,
      [board.id]: { ...board.defaultRules },
    }));
  };

  const getCampCounts = (board: BoardConfig) => {
    let wolf = 0;
    let god = 0;
    let villager = 0;
    let special = 0;
    board.roles.forEach((entry) => {
      const def = getRoleDef(entry.roleId);
      if (def.category === 'wolf') wolf += entry.count;
      else if (def.category === 'god') god += entry.count;
      else if (def.category === 'villager') villager += entry.count;
      else special += entry.count;
    });
    return { wolf, god, villager, special };
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onBack();
            }}
            className="p-2 rounded-xl bg-white/5 border border-white/10 text-slate-300 hover:border-amber-400/50 hover:text-amber-200 transition-colors"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-2xl font-serif font-bold text-amber-200">板子選擇大廳・10人編制</h1>
            <p className="text-xs text-slate-400">
              挑選對局板子、自訂細部規則模組，並即刻發起單人 AI 挑戰或建立多人戰局
            </p>
          </div>
        </div>

        {/* AI Speed Quick Selector */}
        <div className="flex items-center gap-2 bg-[#120e21] border border-white/10 rounded-xl p-1.5">
          <span className="text-xs text-slate-400 px-2">AI 思考速度：</span>
          {(['fast', 'normal', 'slow'] as AISpeed[]).map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setAiSpeed(spd);
              }}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
                aiSpeed === spd
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-400/40'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {AI_SPEED_LABELS[spd].label}
            </button>
          ))}
        </div>
      </div>

      {/* 4 Tarot Board Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {BOARD_LIST.map((board) => {
          const isSelected = selectedBoardId === board.id;
          const counts = getCampCounts(board);
          const rules = customRulesByBoard[board.id];
          const boardRoleIds = board.thiefPool
            ? board.thiefPool.baseRoles.map((r) => r.roleId)
            : board.roles.map((r) => r.roleId);

          return (
            <motion.div
              key={board.id}
              whileHover={{ y: -2 }}
              onClick={() => {
                if (!isSelected) {
                  soundEngine.playClick();
                  setSelectedBoardId(board.id);
                }
              }}
              className={`gothic-card rounded-3xl p-5 sm:p-6 cursor-pointer transition-all relative flex flex-col justify-between ${
                isSelected
                  ? 'ring-2 ring-amber-400 shadow-[0_0_30px_rgba(212,175,55,0.2)]'
                  : 'hover:border-white/25 opacity-90 hover:opacity-100'
              }`}
            >
              <div className="space-y-4">
                {/* Card Top Meta */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border"
                        style={{
                          color: board.accentColor,
                          borderColor: `${board.accentColor}66`,
                          backgroundColor: `${board.accentColor}1a`,
                        }}
                      >
                        {board.difficulty}
                      </span>
                      <span className="flex items-center gap-0.5">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < board.difficultyStars
                                ? 'text-amber-400 fill-amber-400'
                                : 'text-slate-700'
                            }`}
                          />
                        ))}
                      </span>
                      {rules.hasSheriff && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30">
                          警長局
                        </span>
                      )}
                      {rules.hasThief && (
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/30">
                          盜賊 12 抽 10
                        </span>
                      )}
                    </div>
                    <h2 className="text-xl font-serif font-bold text-slate-100 mt-2">
                      {board.name}
                    </h2>
                    <p className="text-xs text-amber-300/80">{board.subtitle}</p>
                  </div>

                  {isSelected && (
                    <span className="shrink-0 w-7 h-7 rounded-full bg-amber-400 text-[#08070d] flex items-center justify-center shadow-lg">
                      <Check className="w-4 h-4 stroke-[3]" />
                    </span>
                  )}
                </div>

                {/* Camp Breakdown */}
                <div className="grid grid-cols-4 gap-2 text-center bg-black/30 rounded-xl p-2.5 border border-white/5">
                  <div>
                    <div className="text-[11px] text-rose-400">狼人陣營</div>
                    <div className="text-sm font-bold text-slate-100">{counts.wolf} 席</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-sky-400">神職陣營</div>
                    <div className="text-sm font-bold text-slate-100">{counts.god} 席</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-400">平民陣營</div>
                    <div className="text-sm font-bold text-slate-100">{counts.villager} 席</div>
                  </div>
                  <div>
                    <div className="text-[11px] text-violet-400">特殊機制</div>
                    <div className="text-sm font-bold text-slate-100">
                      {board.thiefPool ? '盜賊' : `${counts.special}`}
                    </div>
                  </div>
                </div>

                {/* Description & Features */}
                <p className="text-xs text-slate-300 leading-relaxed">{board.description}</p>
                <ul className="space-y-1.5">
                  {board.features.map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-300">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>

                {/* 10-seat Role Mini Badges */}
                <div className="pt-2 border-t border-white/10">
                  <div className="text-[11px] text-slate-400 mb-2">
                    {board.thiefPool ? '12 張底牌池編制（進場嚴格 10 人）：' : '10 席身份配置：'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(board.thiefPool ? board.thiefPool.baseRoles : board.roles).map((entry) => {
                      const def = getRoleDef(entry.roleId);
                      return (
                        <span
                          key={entry.roleId}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] bg-white/5 border border-white/10 text-slate-200"
                        >
                          <RoleEmblem roleId={entry.roleId} size={18} />
                          <span>{def.name}</span>
                          <span className="text-amber-300 font-semibold">×{entry.count}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Card Action Strip */}
              <div
                className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setSelectedBoardId(board.id);
                      setDrawerBoard(board);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200 hover:bg-amber-500/25 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    詳細規則與自訂
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      onOpenCodexForBoard(boardRoleIds);
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:border-sky-400/40 hover:text-sky-200 transition-colors"
                  >
                    <BookOpen className="w-3.5 h-3.5" />
                    角色預覽
                  </button>
                </div>

                {!isSelected && (
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setSelectedBoardId(board.id);
                    }}
                    className="text-xs text-amber-300 hover:text-amber-200 font-medium"
                  >
                    選擇此板子 →
                  </button>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Bottom Launch Bar for Selected Board */}
      <div className="gothic-panel shimmer-gold-border rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center justify-between gap-4 sticky bottom-3 z-20">
        <div className="text-center sm:text-left">
          <div className="text-xs text-slate-400">已選板子</div>
          <div className="text-lg font-serif font-bold text-amber-200 flex items-center gap-2 justify-center sm:justify-start">
            <span>{selectedBoard.name}</span>
            <span className="text-xs font-normal px-2 py-0.5 rounded-full bg-white/10 text-slate-300">
              {currentRules.hasSheriff ? '含警長' : '無警長'} ·{' '}
              {currentRules.winCondition === 'side_kill' ? '屠邊制' : '屠城制'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onBack();
            }}
            className="px-4 py-2.5 rounded-xl bg-white/5 border border-white/10 text-sm text-slate-300 hover:bg-white/10 transition-colors"
          >
            返回主畫面
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onCreateMultiplayerWithBoard(selectedBoard.id, currentRules);
            }}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-800/70 hover:bg-rose-700 border border-rose-400/40 text-sm font-medium text-rose-100 transition-all"
          >
            <Users className="w-4 h-4" />
            以此板子建立多人房
          </button>

          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onStartAIGame(selectedBoard.id, currentRules, aiSpeed);
            }}
            className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b7891d] hover:from-[#f3d87a] hover:to-[#d4af37] text-[#08070d] text-sm font-bold shadow-[0_0_20px_rgba(212,175,55,0.4)] transition-all"
          >
            <Bot className="w-4 h-4" />
            以此板子開始 AI 局
          </button>
        </div>
      </div>

      {/* Rule Inspection & Configurable Rule Modules Drawer/Modal */}
      <AnimatePresence>
        {drawerBoard && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
            onClick={() => setDrawerBoard(null)}
          >
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 260 }}
              className="w-full max-w-xl h-full bg-[#0e0b1b] border-l border-amber-500/30 flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="p-5 border-b border-white/10 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-serif font-bold text-amber-200">
                    {drawerBoard.name}・規則細節與模組設定
                  </h2>
                  <p className="text-xs text-slate-400">{drawerBoard.subtitle}</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => resetBoardRules(drawerBoard)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-slate-300 hover:text-amber-200"
                    title="恢復預設規則"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    重置預設
                  </button>
                  <button
                    type="button"
                    onClick={() => setDrawerBoard(null)}
                    className="p-2 rounded-lg bg-white/5 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                {drawerBoard.thiefPool && (
                  <div className="p-4 rounded-2xl bg-violet-950/35 border border-violet-400/30 text-xs text-violet-100 leading-relaxed">
                    <div className="font-bold text-violet-300 mb-1">盜賊 12 牌池發牌說明</div>
                    {drawerBoard.thiefPool.description}
                  </div>
                )}

                {(['核心機制', '神職細節', '狼隊技能'] as const).map((cat) => (
                  <div key={cat} className="space-y-3">
                    <h3 className="text-xs font-bold tracking-wider text-amber-300 uppercase border-b border-amber-500/20 pb-1.5">
                      {cat}
                    </h3>
                    <div className="space-y-2.5">
                      {RULE_MODULE_META.filter((m) => m.category === cat).map((meta) => {
                        const val = customRulesByBoard[drawerBoard.id][meta.key];
                        return (
                          <div
                            key={meta.key}
                            className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between gap-4"
                          >
                            <div className="space-y-0.5">
                              <div className="text-sm font-medium text-slate-100">{meta.label}</div>
                              <div className="text-[11px] text-slate-400 leading-relaxed">
                                {meta.desc}
                              </div>
                            </div>

                            {meta.type === 'boolean' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRule(
                                    drawerBoard.id,
                                    meta.key,
                                    (!val) as RuleModules[typeof meta.key]
                                  )
                                }
                                className={`shrink-0 w-12 h-6 rounded-full p-0.5 transition-colors ${
                                  val ? 'bg-amber-500' : 'bg-slate-700'
                                }`}
                              >
                                <div
                                  className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                                    val ? 'translate-x-6' : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            ) : (
                              <div className="shrink-0 flex flex-col gap-1">
                                {meta.options?.map((opt) => (
                                  <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() =>
                                      updateRule(
                                        drawerBoard.id,
                                        meta.key,
                                        opt.value as RuleModules[typeof meta.key]
                                      )
                                    }
                                    className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                      val === opt.value
                                        ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                        : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Drawer Footer */}
              <div className="p-4 border-t border-white/10 bg-[#0b0916] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setDrawerBoard(null)}
                  className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#08070d] text-sm font-bold"
                >
                  完成並套用規則
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
