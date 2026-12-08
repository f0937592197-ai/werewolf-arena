import React, { useEffect, useState, useCallback } from 'react';
import { ArrowLeft, RefreshCw, Trophy, Skull, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import type { GameOverSummary } from '@shared/types';
import { getRoleDef } from '@shared/roles';
import { fetchMatchHistory } from '@/services/socketClient';
import { DEATH_CAUSE_LABELS } from '@/utils/gameLabels';
import { RoleEmblem } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface MatchHistoryViewProps {
  onBack: () => void;
}

export const MatchHistoryView: React.FC<MatchHistoryViewProps> = ({ onBack }) => {
  const [history, setHistory] = useState<GameOverSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await fetchMatchHistory();
      setHistory(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '無法讀取歷史戰績');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const formatTime = (ts: number) => {
    try {
      return new Date(ts).toLocaleString('zh-TW', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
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
            <h1 className="text-2xl font-serif font-bold text-amber-200">歷史戰績・神殿戰報</h1>
            <p className="text-xs text-slate-400">查閱過往對局勝敗、10 席完整底牌與 MVP 數據</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            loadHistory();
          }}
          disabled={loading}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:border-amber-400/40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          重新整理
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      {history.length === 0 && !loading ? (
        <div className="gothic-card rounded-3xl p-12 text-center space-y-2">
          <p className="text-base font-serif text-slate-300">目前尚無完成的歷史戰績</p>
          <p className="text-xs text-slate-500">完成一場 AI 對戰或多人連線對局後，詳細戰報將自動保存於此。</p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {history.map((item) => {
            const expanded = expandedId === item.gameId;
            return (
              <div
                key={item.gameId}
                className="gothic-card rounded-2xl overflow-hidden transition-all"
              >
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    setExpandedId(expanded ? null : item.gameId);
                  }}
                  className="w-full p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left hover:bg-white/[0.02]"
                >
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`p-2.5 rounded-xl border ${
                        item.winner === 'good'
                          ? 'bg-amber-500/15 border-amber-400/40 text-amber-300'
                          : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                      }`}
                    >
                      {item.winner === 'good' ? (
                        <Trophy className="w-5 h-5" />
                      ) : (
                        <Skull className="w-5 h-5" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span
                          className={`text-sm font-serif font-bold ${
                            item.winner === 'good' ? 'text-amber-200' : 'text-rose-200'
                          }`}
                        >
                          {item.winner === 'good' ? '好人陣營勝' : '狼人陣營勝'}
                        </span>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-white/5 border border-white/10 text-slate-300">
                          {item.boardName}
                        </span>
                        <span className="text-xs text-slate-400">歷時 {item.totalDays} 天</span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">{item.winReason}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    <span className="text-xs text-slate-500">{formatTime(item.endedAt)}</span>
                    {expanded ? (
                      <ChevronUp className="w-4 h-4 text-amber-300" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {expanded && (
                  <div className="px-4 sm:px-5 pb-5 pt-2 border-t border-white/10 space-y-4 bg-black/25">
                    {item.thiefReveal && (
                      <div className="p-3 rounded-xl bg-violet-950/50 border border-violet-400/30 text-xs text-violet-200 flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
                        <span>
                          盜賊（{item.thiefReveal.originalSeat} 號）從「
                          {item.thiefReveal.options.map((r) => getRoleDef(r).name).join(' / ')}
                          」選擇了 {getRoleDef(item.thiefReveal.chosenRole).name}，埋牌：
                          {getRoleDef(item.thiefReveal.buriedRole).name}
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      {[...item.players]
                        .sort((a, b) => a.seat - b.seat)
                        .map((p) => {
                          const r = getRoleDef(p.role);
                          const dc = p.deathCause ? DEATH_CAUSE_LABELS[p.deathCause] : null;
                          return (
                            <div
                              key={p.seat}
                              className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="font-bold text-amber-300">{p.seat} 號</span>
                                <span
                                  className={
                                    p.camp === 'wolf' ? 'text-rose-400' : 'text-sky-400'
                                  }
                                >
                                  {p.camp === 'wolf' ? '狼隊' : '好人'}
                                </span>
                              </div>
                              <div className="text-xs font-medium text-slate-100 truncate">
                                {p.name}
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-slate-200">
                                <RoleEmblem roleId={p.role} size={20} />
                                <span>{r.name}</span>
                              </div>
                              <div className="flex items-center justify-between text-[10px] pt-1 border-t border-white/5">
                                <span className={p.isAlive ? 'text-emerald-400' : 'text-rose-300'}>
                                  {p.isAlive ? '存活' : `D${p.deathDay ?? '?'} ${dc?.short ?? '出局'}`}
                                </span>
                                <span className="text-amber-300 font-mono">
                                  MVP {p.stats.mvpScore}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
