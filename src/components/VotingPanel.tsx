import React from 'react';
import {
  Vote,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Users,
  Crown,
  Skull,
  AlertTriangle,
  Award,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { PublicPlayerView, VoteDisclosureMode, VotingStateView } from '@shared/types';
import { PHASE_LABELS } from '@/utils/gameLabels';

interface VotingPanelProps {
  votingState?: VotingStateView | null;
  players: PublicPlayerView[];
  mySeat?: number;
}

const DISCLOSURE_MODE_CONFIG: Record<
  VoteDisclosureMode,
  { label: string; desc: string; icon: React.ComponentType<{ className?: string }> }
> = {
  live_public: {
    label: '即時公開票數',
    desc: '票數與投票對象即時公開，透明對決',
    icon: Eye,
  },
  voters_only: {
    label: '僅顯示已投票狀態',
    desc: '僅顯示各座位是否已完成投票，結算前隱藏票數與對象',
    icon: Users,
  },
  hidden_until_end: {
    label: '全員投完統一揭曉',
    desc: '隱密盲投進行中，全員投票完成後統一公佈票型',
    icon: EyeOff,
  },
};

const VOTING_PHASE_TITLES: Record<string, string> = {
  SHERIFF_VOTE: '警長競選投票',
  SHERIFF_PK_VOTE: '警長平票決選投票',
  DAY_VOTE: '白天放逐投票',
  DAY_PK_VOTE: '平票決選放逐投票',
};

export const VotingPanel: React.FC<VotingPanelProps> = ({ votingState, players, mySeat }) => {
  const [showResultDetail, setShowResultDetail] = React.useState(true);

  if (!votingState) return null;

  const isVoting = Boolean(votingState.isVotingPhase);
  const lastResult = votingState.lastResult;
  const hasRecentResult = Boolean(lastResult && lastResult.day === votingState.day);

  if (!isVoting && !hasRecentResult) {
    return null;
  }

  const modeInfo = DISCLOSURE_MODE_CONFIG[votingState.disclosureMode] || DISCLOSURE_MODE_CONFIG.live_public;
  const ModeIcon = modeInfo.icon;
  const phaseTitle = votingState.phase
    ? VOTING_PHASE_TITLES[votingState.phase] ?? PHASE_LABELS[votingState.phase]?.label ?? '投票進行中'
    : '投票進行中';

  const progressPercent =
    votingState.totalEligible > 0
      ? Math.min(100, Math.round((votingState.votedCount / votingState.totalEligible) * 100))
      : 0;

  const getPlayerName = (seat: number) => {
    const p = players.find((pl) => pl.seat === seat);
    return p ? `${seat}號 ${p.name}` : `${seat}號`;
  };

  return (
    <div className="gothic-panel shimmer-gold-border rounded-2xl p-4 sm:p-5 space-y-4 shadow-xl">
      {/* 1. Header: Phase Title, Mode Badge, and Overall Progress */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
            <Vote className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-serif font-bold text-amber-200">
                {isVoting ? phaseTitle : `第 ${lastResult?.day ?? votingState.day} 天 · 投票結果結算`}
              </h2>
              <span
                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 border border-white/15 text-slate-200"
                title={modeInfo.desc}
              >
                <ModeIcon className="w-3 h-3 text-amber-300" />
                {modeInfo.label}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {isVoting
                ? modeInfo.desc
                : `${PHASE_LABELS[lastResult?.phase ?? 'DAY_VOTE']?.label ?? '投票'}結算明細`}
            </p>
          </div>
        </div>

        {/* Voter Progress Summary */}
        {isVoting && (
          <div className="flex items-center gap-3 self-end sm:self-center">
            <div className="text-right">
              <div className="text-[11px] text-slate-400">已投票進度</div>
              <div className="text-sm font-bold text-amber-300">
                {votingState.votedCount} / {votingState.totalEligible}{' '}
                <span className="text-xs font-normal text-slate-400">({progressPercent}%)</span>
              </div>
            </div>
            <div className="w-20 sm:w-28 h-2 rounded-full bg-black/60 border border-white/10 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-amber-300 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. My Vote Status Chip */}
      {isVoting && mySeat && (
        <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-white/[0.03] border border-white/10 text-xs">
          <span className="text-slate-300">
            我的座位：<span className="font-bold text-amber-300">{mySeat}號</span>
          </span>
          {votingState.myVoteTarget !== undefined ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {votingState.myVoteTarget === null
                ? '已提交：選擇棄票'
                : `已提交：投給 ${getPlayerName(votingState.myVoteTarget)}`}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-medium text-amber-300 animate-pulse">
              <Clock className="w-3.5 h-3.5" />
              尚未投票，請在下方點選目標進行投票
            </span>
          )}
        </div>
      )}

      {/* 3. Voting In Progress Display (Strictly conforming to disclosureMode) */}
      {isVoting && (
        <div className="space-y-3">
          {/* Mode: live_public */}
          {votingState.disclosureMode === 'live_public' && (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-amber-300 flex items-center justify-between">
                <span>即時得票排行</span>
                <span className="text-[11px] font-normal text-slate-400">
                  （警長票權重 1.5 票）
                </span>
              </div>

              {votingState.liveTally && Object.keys(votingState.liveTally).length > 0 ? (
                <div className="space-y-2">
                  {Object.entries(votingState.liveTally)
                    .sort((a, b) => b[1] - a[1])
                    .map(([seatStr, weight]) => {
                      const targetSeat = Number(seatStr);
                      const targetPlayer = players.find((p) => p.seat === targetSeat);
                      const isSheriff = votingState.sheriffSeat === targetSeat;

                      // Find who voted for this target
                      const votersForThisTarget = Object.entries(votingState.liveVotes || {})
                        .filter(([_, t]) => t === targetSeat)
                        .map(([voterSeatStr]) => Number(voterSeatStr));

                      return (
                        <div
                          key={targetSeat}
                          className="p-2.5 rounded-xl bg-black/40 border border-white/10 space-y-1.5"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-slate-100">
                                {targetSeat}號 {targetPlayer?.name ?? ''}
                              </span>
                              {isSheriff && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[10px]">
                                  <Crown className="w-3 h-3" /> 警長
                                </span>
                              )}
                            </div>
                            <span className="font-bold text-amber-300 text-sm">{weight} 票</span>
                          </div>

                          {/* Voters Tags */}
                          {votersForThisTarget.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1 text-[11px]">
                              <span className="text-slate-400">投給此人的座位：</span>
                              {votersForThisTarget.map((vSeat) => {
                                const voterIsSheriff = votingState.sheriffSeat === vSeat;
                                return (
                                  <span
                                    key={vSeat}
                                    className={`px-1.5 py-0.5 rounded text-[10px] border ${
                                      voterIsSheriff
                                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200 font-bold'
                                        : 'bg-white/5 border-white/10 text-slate-300'
                                    }`}
                                  >
                                    {vSeat}號{voterIsSheriff ? ' ★(1.5票)' : ''}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                  {/* Abstain tally if any */}
                  {(() => {
                    const abstainVoters = Object.entries(votingState.liveVotes || {})
                      .filter(([_, t]) => t === null)
                      .map(([voterSeatStr]) => Number(voterSeatStr));
                    if (abstainVoters.length === 0) return null;
                    return (
                      <div className="p-2 rounded-xl bg-black/20 border border-white/5 flex items-center justify-between text-xs text-slate-400">
                        <span>棄票玩家：</span>
                        <div className="flex flex-wrap gap-1">
                          {abstainVoters.map((s) => (
                            <span key={s} className="px-1.5 py-0.5 rounded bg-white/5 text-[10px]">
                              {s}號
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : (
                <div className="text-center py-4 text-xs text-slate-400">
                  尚未有玩家投出票數，等待第一張選票...
                </div>
              )}
            </div>
          )}

          {/* Mode: voters_only */}
          {votingState.disclosureMode === 'voters_only' && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-300">
                座位投票狀態一覽（不公開投票對象與票數）：
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {votingState.eligibleVoters.map((seat) => {
                  const hasVoted = votingState.votedSeats.includes(seat);
                  const p = players.find((pl) => pl.seat === seat);
                  return (
                    <div
                      key={seat}
                      className={`p-2 rounded-xl border flex items-center justify-between text-xs transition-all ${
                        hasVoted
                          ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-200'
                          : 'bg-black/30 border-white/10 text-slate-400'
                      }`}
                    >
                      <span className="font-medium truncate">
                        {seat}號 {p?.name ?? ''}
                      </span>
                      {hasVoted ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-300">
                          <CheckCircle2 className="w-3 h-3" /> 已投
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-400/80">
                          <Clock className="w-3 h-3 animate-spin" /> 等待中
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mode: hidden_until_end */}
          {votingState.disclosureMode === 'hidden_until_end' && (
            <div className="p-4 rounded-xl bg-purple-950/30 border border-purple-500/30 text-center space-y-2">
              <div className="w-10 h-10 mx-auto rounded-full bg-purple-500/20 border border-purple-400/40 flex items-center justify-center text-purple-300">
                <EyeOff className="w-5 h-5" />
              </div>
              <div className="text-xs font-bold text-purple-200">隱密盲投進行中</div>
              <p className="text-[11px] text-slate-300 max-w-md mx-auto leading-relaxed">
                本局設定為隱密投票。目前已有{' '}
                <span className="font-bold text-amber-300">{votingState.votedCount}</span> 位玩家完成投票（共{' '}
                {votingState.totalEligible} 位有投票權）。全員投票完成後，系統將統一公佈完整票型與結果！
              </p>
            </div>
          )}
        </div>
      )}

      {/* 4. Settlement Result Display (lastResult) */}
      {lastResult && (!isVoting || !votingState.isVotingPhase) && (
        <div className="space-y-3 pt-2">
          {/* Result Banner */}
          <div
            className={`p-3.5 rounded-xl border flex items-center gap-3 ${
              lastResult.isTie
                ? 'bg-amber-950/60 border-amber-400/60 text-amber-100'
                : lastResult.resultSeat !== null
                  ? 'bg-emerald-950/60 border-emerald-400/60 text-emerald-100'
                  : 'bg-black/40 border-white/20 text-slate-200'
            }`}
          >
            <div className="w-9 h-9 rounded-xl bg-black/40 flex items-center justify-center shrink-0">
              {lastResult.isTie ? (
                <AlertTriangle className="w-5 h-5 text-amber-300" />
              ) : lastResult.resultSeat !== null ? (
                lastResult.phase.includes('SHERIFF') ? (
                  <Crown className="w-5 h-5 text-amber-300" />
                ) : (
                  <Skull className="w-5 h-5 text-rose-300" />
                )
              ) : (
                <Award className="w-5 h-5 text-slate-400" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold uppercase tracking-wider opacity-80">
                {lastResult.isTie ? '平票決選' : '結算裁決'}
              </div>
              <div className="text-sm font-serif font-bold mt-0.5">
                {lastResult.isTie
                  ? `本輪出現平票！平票座位：${lastResult.tiedSeats?.map((s) => `${s}號`).join('、')}，進入平票發言與決選！`
                  : lastResult.resultSeat !== null
                    ? lastResult.phase.includes('SHERIFF')
                      ? `恭喜 ${lastResult.resultSeat} 號玩家獲最高票當選警長！`
                      : `${lastResult.resultSeat} 號玩家獲得最高票，放逐出局！`
                    : '全員棄票或無有效票，本輪無人出局／當選。'}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowResultDetail((prev) => !prev)}
              className="p-1.5 rounded-lg bg-black/30 hover:bg-black/50 text-slate-300"
              title="展開/收合票型明細"
            >
              {showResultDetail ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>
          </div>

          {/* Collapsible Result Details: Tally & Individual Breakdown */}
          {showResultDetail && (
            <div className="p-3.5 rounded-xl bg-black/40 border border-white/10 space-y-3">
              {/* Tally Breakdown Bars */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-300">得票統計總覽</div>
                {Object.entries(lastResult.tally)
                  .sort((a, b) => b[1] - a[1])
                  .map(([targetSeatStr, weight]) => {
                    const targetSeat = Number(targetSeatStr);
                    const isWinner = lastResult.resultSeat === targetSeat;
                    const isTied = lastResult.tiedSeats?.includes(targetSeat);
                    const maxWeight = Math.max(...Object.values(lastResult.tally), 1);
                    const percent = Math.round((weight / maxWeight) * 100);

                    return (
                      <div key={targetSeat} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span
                            className={`font-semibold ${
                              isWinner
                                ? 'text-amber-300 font-bold'
                                : isTied
                                  ? 'text-orange-300'
                                  : 'text-slate-200'
                            }`}
                          >
                            {getPlayerName(targetSeat)}
                            {isWinner && ' (最高票)'}
                            {isTied && ' (平票)'}
                          </span>
                          <span className="font-bold text-amber-300">{weight} 票</span>
                        </div>
                        <div className="h-2 rounded-full bg-black/60 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isWinner
                                ? 'bg-gradient-to-r from-amber-500 to-amber-300'
                                : isTied
                                  ? 'bg-gradient-to-r from-orange-500 to-amber-400'
                                  : 'bg-slate-500'
                            }`}
                            style={{ width: `${percent}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>

              {/* Individual Voter Breakdown Table/Chips */}
              <div className="pt-2 border-t border-white/10 space-y-1.5">
                <div className="text-xs font-bold text-slate-300">每位玩家投票明細</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                  {Object.entries(lastResult.votes).map(([voterStr, target]) => {
                    const voter = Number(voterStr);
                    const isSheriff = votingState.sheriffSeat === voter;
                    return (
                      <div
                        key={voter}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.03] border border-white/5 flex items-center justify-between"
                      >
                        <span className="text-slate-300 font-medium">
                          {voter}號{isSheriff ? ' (警長 1.5票)' : ''}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span
                          className={`font-semibold ${
                            target === null ? 'text-slate-500' : 'text-amber-300'
                          }`}
                        >
                          {target === null ? '棄票' : `${target}號`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
