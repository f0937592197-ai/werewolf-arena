import React, { useState } from 'react';
import {
  Copy,
  Check,
  Crown,
  Bot,
  UserPlus,
  UserMinus,
  Play,
  LogOut,
  Trash2,
  SlidersHorizontal,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { BOARD_LIST, getBoardConfig } from '@shared/boards';
import type { AISpeed, BoardId, RoomState, RuleModules } from '@shared/types';
import { AI_VOICE_PROFILES } from '@shared/voices';
import { AI_SPEED_LABELS, RULE_MODULE_META } from '@/utils/gameLabels';
import { PlayerAvatar } from './RoleArtwork';
import { BoardDetailModal } from './BoardDetailModal';
import { soundEngine } from '@/audio/soundEngine';

interface RoomWaitingProps {
  room: RoomState;
  myPlayerId: string;
  mySeat: number;
  onUpdateSettings: (payload: {
    boardId?: BoardId;
    rules?: Partial<RuleModules>;
    aiFillEnabled?: boolean;
    aiSpeed?: AISpeed;
  }) => Promise<void>;
  onToggleAISeat: (seat: number, addAI: boolean) => Promise<void>;
  onToggleReady: (isReady: boolean) => Promise<void>;
  onStartGame: () => Promise<void>;
  onLeaveRoom: () => Promise<void>;
  onDissolveRoom: () => Promise<void>;
}

export const RoomWaiting: React.FC<RoomWaitingProps> = ({
  room,
  myPlayerId,
  mySeat,
  onUpdateSettings,
  onToggleAISeat,
  onToggleReady,
  onStartGame,
  onLeaveRoom,
  onDissolveRoom,
}) => {
  const [copied, setCopied] = useState(false);
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isHost = room.hostPlayerId === myPlayerId;
  const mySeatObj = room.seats.find((s) => s.seat === mySeat);
  const board = getBoardConfig(room.boardId);

  const filledSeats = room.seats.filter((s) => s.playerId !== null || s.isAI).length;
  const nonHostHumansReady = room.seats
    .filter((s) => s.playerId !== null && !s.isAI && !s.isHost)
    .every((s) => s.isReady);
  const canStart = isHost && nonHostHumansReady && (room.aiFillEnabled || filledSeats === 10);

  const handleCopyCode = async () => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback
    }
  };

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作失敗');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top Room Banner */}
      <div className="gothic-panel shimmer-gold-border rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/35 text-emerald-300">
              等待開局
            </span>
            <h1 className="text-xl sm:text-2xl font-serif font-bold text-slate-100">{room.name}</h1>
          </div>
          <p className="text-xs text-slate-400">
            板子：<span className="text-amber-300 font-medium">{board.name}</span> · AI 節奏：
            {AI_SPEED_LABELS[room.aiSpeed].label} ·{' '}
            {room.rules.hasSheriff ? '含警長競選' : '無警長'} · 投票公開：
            <span className="text-amber-300 font-medium">
              {room.rules.voteDisclosureMode === 'live_public'
                ? '即時公開票數'
                : room.rules.voteDisclosureMode === 'voters_only'
                  ? '僅顯示已投狀態'
                  : '全員投完統一揭曉'}
            </span>
          </p>
        </div>

        {/* Copyable 6-char Room Code */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleCopyCode}
            className="flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#110c20] border border-amber-400/45 hover:border-amber-300 transition-colors group"
          >
            <div className="text-left">
              <div className="text-[10px] text-slate-400">點擊複製代碼</div>
              <div className="font-mono text-lg font-bold tracking-[0.22em] text-amber-300">
                {room.roomCode}
              </div>
            </div>
            {copied ? (
              <Check className="w-5 h-5 text-emerald-400" />
            ) : (
              <Copy className="w-5 h-5 text-slate-400 group-hover:text-amber-300" />
            )}
          </button>

          {isHost ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                soundEngine.playClick();
                runAction(onDissolveRoom);
              }}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-xs font-medium text-rose-200"
            >
              <Trash2 className="w-4 h-4" />
              解散房間
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                soundEngine.playClick();
                runAction(onLeaveRoom);
              }}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-200"
            >
              <LogOut className="w-4 h-4" />
              離開房間
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-950/70 border border-rose-500/50 text-xs text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 10 Seats Grid */}
        <div className="lg:col-span-8 gothic-card rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-serif font-bold text-amber-200">
              圓桌席次一覽（已入座 {filledSeats}/10 席）
            </h2>
            {isHost && (
              <span className="text-[11px] text-slate-400">點擊空位或 AI 席可增減機器人</span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {room.seats.map((seat) => {
              const isEmpty = !seat.playerId && !seat.isAI;
              const isMe = seat.seat === mySeat;
              const voiceProfile =
                seat.isAI && seat.voiceId ? AI_VOICE_PROFILES[seat.voiceId] : null;

              return (
                <div
                  key={seat.seat}
                  className={`rounded-2xl p-3 border flex flex-col items-center text-center gap-2 relative transition-all ${
                    isMe
                      ? 'bg-amber-500/15 border-amber-400/70 shadow-[0_0_16px_rgba(212,175,55,0.2)]'
                      : isEmpty
                        ? 'bg-black/25 border-dashed border-white/15'
                        : 'bg-white/[0.04] border-white/15'
                  }`}
                >
                  {/* Seat Number */}
                  <div className="w-full flex items-center justify-between text-[11px]">
                    <span className="px-2 py-0.5 rounded-full bg-black/50 text-amber-300 font-bold">
                      {seat.seat} 號
                    </span>
                    {seat.isHost && (
                      <span className="flex items-center gap-0.5 text-amber-300" title="房主">
                        <Crown className="w-3.5 h-3.5 fill-amber-400/40" />
                      </span>
                    )}
                    {!isEmpty && !seat.isHost && (
                      <span>
                        {seat.isReady || seat.isAI ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Clock className="w-4 h-4 text-slate-500" />
                        )}
                      </span>
                    )}
                  </div>

                  {/* Avatar */}
                  {isEmpty ? (
                    <div className="w-12 h-12 rounded-full border border-dashed border-slate-600 flex items-center justify-center text-slate-600">
                      <UserPlus className="w-5 h-5" />
                    </div>
                  ) : (
                    <PlayerAvatar avatarId={seat.avatarId} size={48} />
                  )}

                  {/* Name & Badge */}
                  <div className="w-full min-h-[36px] flex flex-col items-center justify-center">
                    <div className="text-xs font-semibold text-slate-100 truncate max-w-full">
                      {isEmpty ? '空位等待中' : seat.name}
                    </div>
                    {seat.isAI ? (
                      <span
                        className="mt-1 inline-flex items-center gap-1 max-w-full text-[10px] px-2 py-0.5 rounded-full border border-sky-400/30 bg-sky-500/10 text-sky-200 truncate"
                        title={voiceProfile ? voiceProfile.description : 'AI 玩家'}
                      >
                        <Bot className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">
                          {voiceProfile ? voiceProfile.label : 'AI 玩家'}
                        </span>
                      </span>
                    ) : !isEmpty ? (
                      <span className="mt-1 text-[10px] text-slate-400">
                        {isMe ? '你（真人）' : seat.isReady ? '已準備' : '準備中'}
                      </span>
                    ) : null}
                  </div>

                  {/* Host Toggle AI Button */}
                  {isHost && (isEmpty || seat.isAI) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        soundEngine.playClick();
                        runAction(() => onToggleAISeat(seat.seat, isEmpty));
                      }}
                      className={`w-full py-1 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
                        isEmpty
                          ? 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25 border border-sky-400/30'
                          : 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 border border-rose-400/30'
                      }`}
                    >
                      {isEmpty ? (
                        <>
                          <UserPlus className="w-3 h-3" /> 加入 AI
                        </>
                      ) : (
                        <>
                          <UserMinus className="w-3 h-3" /> 移除 AI
                        </>
                      )}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Controls Panel */}
        <div className="lg:col-span-4 space-y-4">
          <div className="gothic-panel rounded-3xl p-5 space-y-4">
            <h2 className="text-base font-serif font-bold text-amber-200">房間配置與控制</h2>

            {/* Board Selector (Host editable / guest readonly) */}
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400">目前板子</label>
              {isHost ? (
                <select
                  value={room.boardId}
                  onChange={(e) => {
                    const nextId = e.target.value as BoardId;
                    soundEngine.playClick();
                    runAction(() =>
                      onUpdateSettings({
                        boardId: nextId,
                        rules: getBoardConfig(nextId).defaultRules,
                      })
                    );
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#110d20] border border-white/15 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {BOARD_LIST.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}（{b.difficulty}）
                    </option>
                  ))}
                </select>
              ) : (
                <div className="px-3 py-2.5 rounded-xl bg-black/30 border border-white/10 text-sm text-amber-200">
                  {board.name}
                </div>
              )}
            </div>

            {/* AI Fill & Speed */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/10">
              <div>
                <div className="text-xs font-medium text-slate-200">開局自動 AI 補滿 10 席</div>
                <div className="text-[11px] text-slate-400">
                  {room.aiFillEnabled ? '已啟用' : '已關閉（需手動湊滿 10 席）'}
                </div>
              </div>
              {isHost ? (
                <button
                  type="button"
                  onClick={() => {
                    soundEngine.playClick();
                    runAction(() => onUpdateSettings({ aiFillEnabled: !room.aiFillEnabled }));
                  }}
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                    room.aiFillEnabled ? 'bg-amber-500' : 'bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                      room.aiFillEnabled ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              ) : null}
            </div>

            {isHost && (
              <div className="space-y-1.5">
                <label className="text-xs text-slate-400">AI 思考速度</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['fast', 'normal', 'slow'] as AISpeed[]).map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        runAction(() => onUpdateSettings({ aiSpeed: spd }));
                      }}
                      className={`py-2 rounded-xl text-xs font-medium border ${
                        room.aiSpeed === spd
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-white/5 border-white/10 text-slate-400'
                      }`}
                    >
                      {AI_SPEED_LABELS[spd].label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setShowRuleModal(true);
              }}
              className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-medium text-slate-200 flex items-center justify-center gap-2"
            >
              <SlidersHorizontal className="w-4 h-4 text-amber-300" />
              {isHost ? '檢視與自訂板子規則' : '檢視本局規則細節'}
            </button>

            {/* Start / Ready Action */}
            <div className="pt-2 border-t border-white/10">
              {isHost ? (
                <button
                  type="button"
                  disabled={!canStart || busy}
                  onClick={() => {
                    soundEngine.playClick();
                    runAction(onStartGame);
                  }}
                  className="w-full py-3.5 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b7891d] hover:from-[#f3d87a] hover:to-[#d4af37] disabled:opacity-40 disabled:cursor-not-allowed text-[#08070d] font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all"
                >
                  <Play className="w-4 h-4 fill-current" />
                  {canStart
                    ? '立即開始遊戲'
                    : !nonHostHumansReady
                      ? '等待其他真人玩家準備...'
                      : '需湊滿 10 席或開啟 AI 補位'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    soundEngine.playClick();
                    runAction(() => onToggleReady(!(mySeatObj?.isReady ?? false)));
                  }}
                  className={`w-full py-3.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition-all ${
                    mySeatObj?.isReady
                      ? 'bg-slate-700 hover:bg-slate-600 text-slate-200'
                      : 'bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-400 hover:to-teal-500 text-[#08070d]'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {mySeatObj?.isReady ? '取消準備' : '準備就緒'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Board & Rule Modules Modal */}
      <BoardDetailModal
        isOpen={showRuleModal}
        board={board}
        rules={room.rules}
        isHost={isHost}
        onClose={() => setShowRuleModal(false)}
        onUpdateRule={(key, value) => {
          runAction(() => onUpdateSettings({ rules: { [key]: value } }));
        }}
        onResetRules={() => {
          runAction(() => onUpdateSettings({ rules: board.defaultRules }));
        }}
      />
    </div>
  );
};
