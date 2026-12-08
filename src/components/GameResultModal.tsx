import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Trophy, Skull, RotateCcw, Home, Crown, Sparkles } from 'lucide-react';
import type { Camp, GameOverSummary } from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { DEATH_CAUSE_LABELS } from '@/utils/gameLabels';
import { PlayerAvatar, RoleEmblem } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface GameResultModalProps {
  summary: GameOverSummary;
  myCamp?: Camp | null;
  isHost: boolean;
  onPlayAgain: () => Promise<void>;
  onReturnLobby: () => void;
}

export const GameResultModal: React.FC<GameResultModalProps> = ({
  summary,
  myCamp,
  isHost,
  onPlayAgain,
  onReturnLobby,
}) => {
  const [activeTab, setActiveTab] = useState<'identities' | 'timeline'>('identities');
  const [restarting, setRestarting] = useState(false);

  const isVictory = myCamp ? summary.winner === myCamp : summary.winner === 'good';
  const sortedPlayers = [...summary.players].sort((a, b) => a.seat - b.seat);
  const topMvp = [...summary.players].sort((a, b) => b.stats.mvpScore - a.stats.mvpScore)[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-3 sm:p-6 overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        className="gothic-panel shimmer-gold-border rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden my-auto"
      >
        {/* Victory / Defeat Header */}
        <div
          className={`p-6 text-center border-b border-white/10 ${
            summary.winner === 'good'
              ? 'bg-gradient-to-b from-amber-500/20 to-transparent'
              : 'bg-gradient-to-b from-rose-800/30 to-transparent'
          }`}
        >
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-black/40 border border-amber-400/40 text-xs text-amber-200 mb-2">
            {summary.boardName} · 共歷經 {summary.totalDays} 天
          </div>

          <div className="flex items-center justify-center gap-3">
            {isVictory ? (
              <Trophy className="w-8 h-8 text-amber-300" />
            ) : (
              <Skull className="w-8 h-8 text-rose-400" />
            )}
            <h2
              className={`text-2xl sm:text-3xl font-serif font-extrabold ${
                summary.winner === 'good' ? 'text-amber-200' : 'text-rose-200'
              }`}
            >
              {summary.winner === 'good' ? '好人陣營勝利' : '狼人陣營勝利'}
              {myCamp && (
                <span className="ml-2 text-base font-normal opacity-90">
                  （{isVictory ? '你獲勝了！' : '惜敗'}）
                </span>
              )}
            </h2>
          </div>

          <p className="text-sm text-slate-300 mt-2">{summary.winReason}</p>

          {/* Thief Buried Card Reveal (if Board B) */}
          {summary.thiefReveal && (
            <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-2 px-4 py-2 rounded-2xl bg-violet-950/60 border border-violet-400/40 text-xs text-violet-100">
              <Sparkles className="w-4 h-4 text-violet-300" />
              <span>
                盜賊真相：{summary.thiefReveal.originalSeat} 號玩家從「
                {summary.thiefReveal.options.map((r) => getRoleDef(r).name).join(' / ')}
                」中選擇了{' '}
                <strong className="text-amber-300">
                  {getRoleDef(summary.thiefReveal.chosenRole).name}
                </strong>
                ，埋入牌底的是{' '}
                <strong className="text-rose-300">
                  {getRoleDef(summary.thiefReveal.buriedRole).name}
                </strong>
              </span>
            </div>
          )}
        </div>

        {/* Sub-Tabs */}
        <div className="px-6 pt-3 flex items-center gap-2 border-b border-white/10 bg-black/25">
          <button
            type="button"
            onClick={() => setActiveTab('identities')}
            className={`px-4 py-2 text-xs sm:text-sm font-bold border-b-2 transition-colors ${
              activeTab === 'identities'
                ? 'border-amber-400 text-amber-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            10 席完整身分與 MVP 結算
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('timeline')}
            className={`px-4 py-2 text-xs sm:text-sm font-bold border-b-2 transition-colors ${
              activeTab === 'timeline'
                ? 'border-amber-400 text-amber-200'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            警徽・投票・逐日復盤時間軸
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {activeTab === 'identities' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400 text-[11px]">
                    <th className="py-2 px-2">座位</th>
                    <th className="py-2 px-2">玩家</th>
                    <th className="py-2 px-2">底牌</th>
                    <th className="py-2 px-2">陣營</th>
                    <th className="py-2 px-2">存活／死因</th>
                    <th className="py-2 px-2 text-right">MVP 分數</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {sortedPlayers.map((p) => {
                    const roleDef = getRoleDef(p.role);
                    const isMvp = topMvp?.seat === p.seat;
                    const deathLabel = p.deathCause ? DEATH_CAUSE_LABELS[p.deathCause] : null;
                    return (
                      <tr key={p.seat} className="hover:bg-white/[0.03]">
                        <td className="py-2.5 px-2 font-bold text-amber-300">{p.seat} 號</td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2">
                            <PlayerAvatar avatarId={p.avatarId} size={28} isDead={!p.isAlive} />
                            <span className="text-slate-100 font-medium">{p.name}</span>
                            {p.wasSheriff && (
                              <span title="曾任警長">
                                <Crown className="w-3.5 h-3.5 text-amber-400" />
                              </span>
                            )}
                            {isMvp && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500 text-[#08070d] font-extrabold">
                                MVP
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-1.5">
                            <RoleEmblem roleId={p.role} size={22} />
                            <span className="font-medium text-slate-100">{roleDef.name}</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`text-xs px-2 py-0.5 rounded-full ${
                              p.camp === 'wolf'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-sky-500/20 text-sky-300'
                            }`}
                          >
                            {p.camp === 'wolf' ? '狼隊' : '好人'}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-xs">
                          {p.isAlive ? (
                            <span className="text-emerald-400 font-medium">存活至終局</span>
                          ) : (
                            <span className="text-rose-300">
                              D{p.deathDay ?? '?'} {deathLabel?.short ?? '出局'}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono font-bold text-amber-300">
                          {p.stats.mvpScore}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              {/* Sheriff History */}
              {summary.sheriffHistory.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="font-bold text-amber-300">警徽流向紀錄</h3>
                  <div className="space-y-1">
                    {summary.sheriffHistory.map((sh, i) => (
                      <div
                        key={i}
                        className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-400/25 text-amber-100"
                      >
                        [第 {sh.day} 天] {sh.note}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Vote History */}
              {summary.voteHistory.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="font-bold text-sky-300">投票紀錄總覽</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {summary.voteHistory.map((vr, i) => (
                      <div
                        key={i}
                        className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1"
                      >
                        <div className="font-bold text-slate-200">
                          第 {vr.day} 天 ·{' '}
                          {vr.phase.includes('SHERIFF') ? '警長投票' : '放逐投票'}
                        </div>
                        <div className="text-amber-300">
                          結果：
                          {vr.isTie
                            ? `平票 (${vr.tiedSeats?.join('、')}號)`
                            : vr.resultSeat
                              ? `${vr.resultSeat} 號最高票`
                              : '無人當選／出局'}
                        </div>
                        <div className="text-slate-400 text-[11px]">
                          {Object.entries(vr.votes)
                            .map(([v, t]) => `${v}→${t ?? '棄'}`)
                            .join(' ｜ ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Chronological Events */}
              <div className="space-y-1.5">
                <h3 className="font-bold text-slate-300">逐日對局大事記</h3>
                <div className="space-y-1">
                  {summary.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2 rounded-lg bg-black/30 border border-white/5 text-slate-300"
                    >
                      <span className="text-amber-300/80 mr-1.5">[D{ev.day}]</span>
                      {ev.text}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 sm:p-5 border-t border-white/10 bg-black/35 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onReturnLobby();
            }}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-medium text-slate-200"
          >
            <Home className="w-4 h-4" />
            返回大廳
          </button>

          {isHost && (
            <button
              type="button"
              disabled={restarting}
              onClick={async () => {
                soundEngine.playClick();
                setRestarting(true);
                try {
                  await onPlayAgain();
                } finally {
                  setRestarting(false);
                }
              }}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b7891d] hover:from-[#f3d87a] hover:to-[#d4af37] disabled:opacity-50 text-[#08070d] text-sm font-bold shadow-lg"
            >
              <RotateCcw className="w-4 h-4" />
              {restarting ? '重置對局中...' : '再來一局'}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
