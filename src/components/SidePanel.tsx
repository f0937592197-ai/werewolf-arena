import React, { useEffect, useRef, useState } from 'react';
import {
  MessageSquare,
  Skull,
  ScrollText,
  Vote,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Crown,
  AlertTriangle,
} from 'lucide-react';
import type { ClientGameState } from '@shared/types';
import { getBoardConfig } from '@shared/boards';
import { getRoleDef } from '@shared/roles';
import { PHASE_LABELS, RULE_MODULE_META } from '@/utils/gameLabels';

interface SidePanelProps {
  gameState: ClientGameState;
}

type PanelTab = 'speeches' | 'wolfChat' | 'events' | 'votes' | 'rules';

export const SidePanel: React.FC<SidePanelProps> = ({ gameState }) => {
  const isWolf = gameState.privateInfo?.myCamp === 'wolf';
  const [activeTab, setActiveTab] = useState<PanelTab>('speeches');
  const [dayFilter, setDayFilter] = useState<number | 'all'>('all');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [gameState.speeches.length, gameState.wolfChat.length, gameState.events.length, activeTab]);

  useEffect(() => {
    if (!isWolf && activeTab === 'wolfChat') {
      setActiveTab('speeches');
    }
  }, [isWolf, activeTab]);

  const board = getBoardConfig(gameState.boardId);
  const days = Array.from({ length: Math.max(1, gameState.day) }, (_, i) => i + 1);

  const filteredSpeeches = gameState.speeches.filter(
    (s) => dayFilter === 'all' || s.day === dayFilter
  );
  const filteredEvents = gameState.events.filter(
    (e) => dayFilter === 'all' || e.day === dayFilter
  );

  const tabs: { id: PanelTab; label: string; icon: React.ComponentType<{ className?: string }>; hidden?: boolean }[] = [
    { id: 'speeches', label: '發言紀錄', icon: MessageSquare },
    { id: 'wolfChat', label: '狼人密談', icon: Skull, hidden: !isWolf },
    { id: 'events', label: '遊戲事件', icon: ScrollText },
    { id: 'votes', label: '投票紀錄', icon: Vote },
    { id: 'rules', label: '板子規則', icon: BookOpen },
  ];

  return (
    <div className="gothic-panel rounded-3xl flex flex-col h-[460px] lg:h-[680px] overflow-hidden">
      {/* Tabs */}
      <div className="p-2 border-b border-white/10 flex flex-wrap gap-1 bg-black/30">
        {tabs
          .filter((t) => !t.hidden)
          .map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium transition-all ${
                  active
                    ? t.id === 'wolfChat'
                      ? 'bg-rose-700/40 border border-rose-400/50 text-rose-200'
                      : 'bg-amber-500/20 border border-amber-400/45 text-amber-200'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-white/5 border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
      </div>

      {/* Day Filter (for speeches & events) */}
      {(activeTab === 'speeches' || activeTab === 'events') && days.length > 1 && (
        <div className="px-3 py-2 border-b border-white/5 flex items-center gap-1.5 overflow-x-auto bg-black/20">
          <button
            type="button"
            onClick={() => setDayFilter('all')}
            className={`px-2 py-0.5 rounded-md text-[11px] shrink-0 ${
              dayFilter === 'all' ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400'
            }`}
          >
            全部天數
          </button>
          {days.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDayFilter(d)}
              className={`px-2 py-0.5 rounded-md text-[11px] shrink-0 ${
                dayFilter === d ? 'bg-amber-500/25 text-amber-200' : 'text-slate-400'
              }`}
            >
              第 {d} 天
            </button>
          ))}
        </div>
      )}

      {/* Body */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {activeTab === 'speeches' && (
          <>
            {filteredSpeeches.length === 0 ? (
              <div className="text-center text-xs text-slate-500 py-10">
                尚無白天發言紀錄，待發言階段開始後顯示。
              </div>
            ) : (
              filteredSpeeches.map((msg) => (
                <div
                  key={msg.id}
                  className="p-3 rounded-2xl bg-white/[0.03] border border-white/10 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-amber-300">
                      {msg.seat} 號 · {msg.playerName}
                    </span>
                    <span className="text-slate-500">
                      D{msg.day} · {PHASE_LABELS[msg.phase]?.label ?? msg.phase}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </p>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'wolfChat' && isWolf && (
          <>
            <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/30 text-[11px] text-rose-200">
              僅狼人陣營可見的夜間密談頻道（好人與死者不可見）
            </div>
            {gameState.wolfChat.length === 0 ? (
              <div className="text-center text-xs text-slate-500 py-10">
                狼隊尚無夜間密談內容，可於下方行動列與隊友商議今晚行動策略。
              </div>
            ) : (
              gameState.wolfChat.map((msg) => (
                <div
                  key={msg.id}
                  className="p-3 rounded-2xl bg-rose-950/35 border border-rose-500/25 space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-rose-300">
                      🐺 {msg.seat} 號 · {msg.playerName}
                    </span>
                    <span className="text-rose-400/70">第 {msg.day} 夜</span>
                  </div>
                  <p className="text-xs sm:text-sm text-rose-100 leading-relaxed">{msg.content}</p>
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'events' && (
          <>
            {filteredEvents.length === 0 ? (
              <div className="text-center text-xs text-slate-500 py-10">尚無公開事件紀錄。</div>
            ) : (
              filteredEvents.map((ev) => (
                <div
                  key={ev.id}
                  className={`p-2.5 rounded-xl border text-xs leading-relaxed ${
                    ev.type === 'death'
                      ? 'bg-rose-950/40 border-rose-500/35 text-rose-200'
                      : ev.type === 'sheriff'
                        ? 'bg-amber-950/40 border-amber-500/35 text-amber-200'
                        : ev.type === 'peaceful_night'
                          ? 'bg-emerald-950/40 border-emerald-500/35 text-emerald-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-300'
                  }`}
                >
                  <span className="text-[10px] opacity-70 mr-1.5">[D{ev.day}]</span>
                  {ev.text}
                </div>
              ))
            )}
          </>
        )}

        {activeTab === 'votes' && (
          <div className="space-y-3">
            {/* Live Voting Progress Card (if voting phase is active) */}
            {gameState.votingState?.isVotingPhase && (
              <div className="p-3.5 rounded-2xl bg-amber-950/40 border border-amber-400/50 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-amber-200">
                    <Vote className="w-4 h-4 text-amber-400" />
                    <span>
                      【投票中】第 {gameState.votingState.day} 天 ·{' '}
                      {PHASE_LABELS[gameState.votingState.phase ?? 'DAY_VOTE']?.label ?? '投票階段'}
                    </span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                    {gameState.votingState.disclosureMode === 'live_public'
                      ? '即時公開票數'
                      : gameState.votingState.disclosureMode === 'voters_only'
                        ? '僅顯示進度'
                        : '全員投完揭曉'}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>投票完成率</span>
                    <span className="font-bold text-amber-300">
                      {gameState.votingState.votedCount} / {gameState.votingState.totalEligible} 票
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-black/60 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-300"
                      style={{
                        width: `${
                          gameState.votingState.totalEligible > 0
                            ? Math.min(
                                100,
                                Math.round(
                                  (gameState.votingState.votedCount /
                                    gameState.votingState.totalEligible) *
                                    100
                                )
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {/* Live Public Tallies Preview */}
                {gameState.votingState.disclosureMode === 'live_public' &&
                  gameState.votingState.liveTally && (
                    <div className="space-y-1 pt-1 border-t border-amber-500/20">
                      <div className="text-[10px] font-bold text-amber-300">即時票數預覽：</div>
                      {Object.entries(gameState.votingState.liveTally)
                        .sort((a, b) => b[1] - a[1])
                        .map(([seatStr, weight]) => (
                          <div
                            key={seatStr}
                            className="flex items-center justify-between text-[11px] text-slate-200"
                          >
                            <span>{seatStr} 號玩家</span>
                            <span className="font-bold text-amber-300">{weight} 票</span>
                          </div>
                        ))}
                    </div>
                  )}

                {/* Voters Only Chips Preview */}
                {gameState.votingState.disclosureMode === 'voters_only' && (
                  <div className="pt-1 border-t border-amber-500/20 space-y-1">
                    <div className="text-[10px] text-slate-300">各座位投票狀態：</div>
                    <div className="flex flex-wrap gap-1 text-[10px]">
                      {gameState.votingState.eligibleVoters.map((seat) => {
                        const hasVoted = gameState.votingState.votedSeats.includes(seat);
                        return (
                          <span
                            key={seat}
                            className={`px-1.5 py-0.5 rounded border ${
                              hasVoted
                                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                                : 'bg-black/30 border-white/10 text-slate-400'
                            }`}
                          >
                            {seat}號 {hasVoted ? '✓' : '…'}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Past Vote History Records */}
            {gameState.voteHistory.length === 0 && !gameState.votingState?.isVotingPhase ? (
              <div className="text-center text-xs text-slate-500 py-10">尚無投票結算紀錄。</div>
            ) : (
              gameState.voteHistory.map((round, idx) => {
                const maxWeight = Math.max(...Object.values(round.tally), 1);
                return (
                  <div
                    key={`${round.day}-${round.phase}-${idx}`}
                    className="p-3.5 rounded-2xl bg-white/[0.03] border border-white/10 space-y-2.5"
                  >
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span className="text-amber-300">
                        第 {round.day} 天 · {PHASE_LABELS[round.phase]?.label}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          round.isTie
                            ? 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                            : round.resultSeat !== null
                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                              : 'bg-white/5 border border-white/10 text-slate-400'
                        }`}
                      >
                        {round.isTie
                          ? `平票決選 (${round.tiedSeats?.map((s) => `${s}號`).join('、')})`
                          : round.resultSeat !== null
                            ? round.phase.includes('SHERIFF')
                              ? `當選警長：${round.resultSeat} 號`
                              : `放逐出局：${round.resultSeat} 號`
                            : '無人出局／當選'}
                      </span>
                    </div>

                    {/* Vote Tally Progress Bars */}
                    <div className="space-y-1.5">
                      {Object.entries(round.tally)
                        .sort((a, b) => b[1] - a[1])
                        .map(([targetSeat, weight]) => {
                          const percent = Math.round((weight / maxWeight) * 100);
                          const isWinner = round.resultSeat === Number(targetSeat);
                          return (
                            <div key={targetSeat} className="space-y-0.5">
                              <div className="text-[11px] flex items-center justify-between">
                                <span className="text-slate-200 font-medium">
                                  {targetSeat} 號 {isWinner ? '★' : ''}
                                </span>
                                <span className="text-amber-300 font-bold">{weight} 票</span>
                              </div>
                              <div className="h-1.5 rounded-full bg-black/60 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    isWinner
                                      ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                                      : 'bg-slate-500'
                                  }`}
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>

                    {/* Individual Voter Breakdown Chips */}
                    <div className="pt-2 border-t border-white/10 space-y-1">
                      <div className="text-[10px] font-semibold text-slate-400">投票明細：</div>
                      <div className="flex flex-wrap gap-1 text-[10px]">
                        {Object.entries(round.votes).map(([voter, target]) => {
                          const isSheriff = round.phase.includes('DAY')
                            ? gameState.sheriffSeat === Number(voter)
                            : false;
                          return (
                            <span
                              key={voter}
                              className="px-1.5 py-0.5 rounded bg-white/5 border border-white/5 text-slate-300"
                            >
                              {voter}號{isSheriff ? '(1.5票)' : ''} →{' '}
                              <span
                                className={target === null ? 'text-slate-500' : 'text-amber-300 font-bold'}
                              >
                                {target === null ? '棄票' : `${target}號`}
                              </span>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {activeTab === 'rules' && (
          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-400/30">
              <div className="font-bold text-amber-200">{board.name}</div>
              <div className="text-[11px] text-slate-300 mt-1">{board.tagline}</div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-slate-300">本局角色陣容</div>
              <div className="flex flex-wrap gap-1.5">
                {(board.thiefPool ? board.thiefPool.baseRoles : board.roles).map((entry) => (
                  <span
                    key={entry.roleId}
                    className="px-2 py-1 rounded-lg bg-white/5 border border-white/10 text-[11px] text-slate-200"
                  >
                    {getRoleDef(entry.roleId).name} ×{entry.count}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-bold text-slate-300">已套用規則模組</div>
              {RULE_MODULE_META.map((m) => {
                const val = gameState.rules[m.key];
                const display =
                  m.type === 'boolean'
                    ? val
                      ? '開啟'
                      : '關閉'
                    : m.options?.find((o) => o.value === val)?.label ?? String(val);
                return (
                  <div
                    key={m.key}
                    className="flex items-center justify-between py-1 border-b border-white/5 text-[11px]"
                  >
                    <span className="text-slate-400">{m.label}</span>
                    <span className="text-amber-200 font-medium">{display}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
