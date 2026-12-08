import React from 'react';
import {
  X,
  BookOpen,
  RotateCcw,
  Shield,
  Eye,
  Users,
  EyeOff,
  Sparkles,
  Check,
  Crown,
  Vote,
} from 'lucide-react';
import type { BoardConfig, RoleId, RuleModules, VoteDisclosureMode } from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { RULE_MODULE_META } from '@/utils/gameLabels';
import { soundEngine } from '@/audio/soundEngine';

export interface VoteDisclosureOption {
  value: VoteDisclosureMode;
  label: string;
  shortDesc: string;
  detailDesc: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const VOTE_DISCLOSURE_OPTIONS: VoteDisclosureOption[] = [
  {
    value: 'live_public',
    label: '即時公開票數',
    shortDesc: '即時掌握選票分佈與陣營支持動向',
    detailDesc:
      '每位玩家投出後立即公開票數與投票目標，全員可即時看到誰投了誰與警長1.5票加權，對決刺激緊張。',
    icon: Eye,
  },
  {
    value: 'voters_only',
    label: '僅顯示已投狀態',
    shortDesc: '僅知誰已投，防止盲目跟票',
    detailDesc:
      '僅顯示各座位是否已完成投票，結算前嚴格隱藏投票對象與票數，有效防止跟票與場外干擾。',
    icon: Users,
  },
  {
    value: 'hidden_until_end',
    label: '全員投完統一揭曉',
    shortDesc: '全程隱密盲投，全員完畢後公佈',
    detailDesc:
      '完全隱密盲投模式，投票期間僅顯示總已投人數，直到全員投票結束或時間截止後，才由系統統一公佈完整票型。',
    icon: EyeOff,
  },
];

export interface BoardDetailModalProps {
  isOpen: boolean;
  board: BoardConfig;
  rules: RuleModules;
  isHost?: boolean;
  onClose: () => void;
  onUpdateRule?: (key: keyof RuleModules, value: any) => void;
  onResetRules?: () => void;
}

export const BoardDetailModal: React.FC<BoardDetailModalProps> = ({
  isOpen,
  board,
  rules,
  isHost = false,
  onClose,
  onUpdateRule,
  onResetRules,
}) => {
  if (!isOpen) return null;

  const currentMode = rules.voteDisclosureMode ?? 'live_public';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="gothic-panel shimmer-gold-border rounded-3xl max-w-3xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-white/10 flex items-center justify-between bg-black/40">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/30">
                {board.difficulty}
              </span>
              <h2 className="text-base sm:text-lg font-serif font-bold text-amber-200">
                {board.name}・板子詳情與規則模組
              </h2>
            </div>
            <p className="text-xs text-slate-400">{board.subtitle}</p>
          </div>

          <div className="flex items-center gap-2">
            {isHost && onResetRules && (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  onResetRules();
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:text-amber-200 transition-colors"
                title="恢復預設規則"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                重置預設
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {/* Board Overview & Features */}
          <div className="space-y-2.5">
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{board.description}</p>
            {board.features && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {board.features.map((feat: string, idx: number) => (
                  <div
                    key={idx}
                    className="p-2.5 rounded-xl bg-white/[0.03] border border-white/5 text-xs text-slate-300 flex items-start gap-2"
                  >
                    <span className="text-amber-400 font-bold shrink-0">✦</span>
                    <span>{feat}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Role Composition */}
          <div className="space-y-2.5">
            <h3 className="text-xs font-bold tracking-wider text-amber-300 uppercase border-b border-amber-500/20 pb-1">
              角色身分陣容
            </h3>
            <div className="flex flex-wrap gap-2">
              {(board.thiefPool ? board.thiefPool.baseRoles : board.roles).map((entry: { roleId: RoleId; count: number }) => {
                const def = getRoleDef(entry.roleId);
                return (
                  <div
                    key={entry.roleId}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.04] border border-white/10 flex items-center gap-2 text-xs"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: def.color }}
                    />
                    <span className="font-semibold text-slate-200">{def.name}</span>
                    <span className="text-amber-300 font-bold">×{entry.count}</span>
                  </div>
                );
              })}
            </div>
            {board.thiefPool && (
              <div className="p-3 rounded-xl bg-violet-950/30 border border-violet-400/30 text-xs text-violet-200 leading-relaxed">
                <span className="font-bold text-violet-300">盜賊 12 牌池機制：</span>
                {board.thiefPool.description}
              </div>
            )}
          </div>

          {/* Key Rule Module: Vote Disclosure Mode */}
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-amber-500/20 pb-1">
              <div className="flex items-center gap-2">
                <Vote className="w-4 h-4 text-amber-400" />
                <h3 className="text-xs font-bold tracking-wider text-amber-300 uppercase">
                  投票資訊公開模式設定
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">
                {isHost ? '房主可點選切換' : '目前房間設定'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {VOTE_DISCLOSURE_OPTIONS.map((opt) => {
                const isSelected = currentMode === opt.value;
                const Icon = opt.icon;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={!isHost}
                    onClick={() => {
                      if (!isHost || !onUpdateRule) return;
                      soundEngine.playClick();
                      onUpdateRule('voteDisclosureMode', opt.value);
                    }}
                    className={`relative text-left p-3.5 rounded-2xl border transition-all ${
                      isSelected
                        ? 'bg-amber-500/20 border-amber-400 shadow-[0_0_16px_rgba(212,175,55,0.25)]'
                        : 'bg-white/[0.03] border-white/10 hover:border-white/20'
                    } ${!isHost ? 'cursor-default' : 'cursor-pointer'}`}
                  >
                    {isSelected && (
                      <div className="absolute top-2.5 right-2.5 w-4 h-4 rounded-full bg-amber-400 text-[#08070d] flex items-center justify-center">
                        <Check className="w-3 h-3 stroke-[3]" />
                      </div>
                    )}
                    <div className="flex items-center gap-2 mb-1.5">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                          isSelected
                            ? 'bg-amber-400 text-[#08070d]'
                            : 'bg-white/10 text-slate-300'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span
                        className={`text-xs font-bold ${
                          isSelected ? 'text-amber-200' : 'text-slate-200'
                        }`}
                      >
                        {opt.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">{opt.detailDesc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Standard Rule Modules */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold tracking-wider text-amber-300 uppercase border-b border-amber-500/20 pb-1">
              其他規則模組開關
            </h3>
            <div className="space-y-2">
              {RULE_MODULE_META.map((meta) => {
                const val = rules[meta.key];
                return (
                  <div
                    key={meta.key}
                    className="p-3 rounded-xl bg-white/[0.03] border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs sm:text-sm font-medium text-slate-100">
                        {meta.label}
                      </div>
                      <div className="text-[11px] text-slate-400 leading-relaxed">
                        {meta.desc}
                      </div>
                    </div>
                    {meta.type === 'boolean' ? (
                      <button
                        type="button"
                        disabled={!isHost}
                        onClick={() => {
                          if (!isHost || !onUpdateRule) return;
                          soundEngine.playClick();
                          onUpdateRule(meta.key, !val);
                        }}
                        className={`shrink-0 self-start sm:self-center w-11 h-6 rounded-full p-0.5 transition-colors ${
                          val ? 'bg-amber-500' : 'bg-slate-700'
                        } ${!isHost ? 'opacity-65 cursor-default' : 'cursor-pointer'}`}
                      >
                        <div
                          className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                            val ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    ) : (
                      <div className="shrink-0 flex flex-wrap gap-1.5">
                        {meta.options?.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!isHost}
                            onClick={() => {
                              if (!isHost || !onUpdateRule) return;
                              soundEngine.playClick();
                              onUpdateRule(meta.key, opt.value);
                            }}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                              val === opt.value
                                ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                                : 'bg-white/5 border-white/10 text-slate-400 hover:text-slate-200'
                            } ${!isHost ? 'cursor-default' : 'cursor-pointer'}`}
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
        </div>
      </div>
    </div>
  );
};
