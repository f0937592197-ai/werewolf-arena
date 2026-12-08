import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeft,
  PlusCircle,
  RefreshCw,
  Lock,
  Globe,
  Bot,
  Users,
  LogIn,
  Loader2,
} from 'lucide-react';
import { BOARD_LIST, getBoardConfig } from '@shared/boards';
import type { AISpeed, BoardId, RoomSummary, RuleModules } from '@shared/types';
import { fetchPublicRooms } from '@/services/socketClient';
import { AI_SPEED_LABELS } from '@/utils/gameLabels';
import { soundEngine } from '@/audio/soundEngine';

interface MultiplayerLobbyProps {
  playerName: string;
  initialBoardId?: BoardId;
  initialRules?: RuleModules;
  defaultAISpeed: AISpeed;
  onBack: () => void;
  onCreateRoom: (params: {
    roomName: string;
    isPublic: boolean;
    boardId: BoardId;
    rules?: Partial<RuleModules>;
    aiFillEnabled: boolean;
    aiSpeed: AISpeed;
  }) => Promise<void>;
  onJoinRoom: (roomCode: string) => Promise<void>;
}

export const MultiplayerLobby: React.FC<MultiplayerLobbyProps> = ({
  playerName,
  initialBoardId = 'yule_thief_sheriff',
  initialRules,
  defaultAISpeed,
  onBack,
  onCreateRoom,
  onJoinRoom,
}) => {
  const [roomName, setRoomName] = useState(() => `${playerName || '月夜旅人'}的狼人殺房`);
  const [isPublic, setIsPublic] = useState(true);
  const [boardId, setBoardId] = useState<BoardId>(initialBoardId);
  const [aiFillEnabled, setAiFillEnabled] = useState(true);
  const [aiSpeed, setAiSpeed] = useState<AISpeed>(defaultAISpeed);
  const [isCreating, setIsCreating] = useState(false);

  const [joinCode, setJoinCode] = useState('');
  const [isJoining, setIsJoining] = useState(false);

  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    setLoadingRooms(true);
    setErrorMsg(null);
    try {
      const list = await fetchPublicRooms();
      setRooms(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '讀取房間列表失敗');
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    loadRooms();
    const timer = window.setInterval(loadRooms, 8000);
    return () => window.clearInterval(timer);
  }, [loadRooms]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    soundEngine.playClick();
    setErrorMsg(null);
    setIsCreating(true);
    try {
      await onCreateRoom({
        roomName: roomName.trim() || `${playerName || '玩家'}的對局`,
        isPublic,
        boardId,
        rules: boardId === initialBoardId ? initialRules : undefined,
        aiFillEnabled,
        aiSpeed,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '建立房間失敗');
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (cleaned.length !== 6) {
      setErrorMsg('請輸入完整的 6 位數房間代碼');
      return;
    }
    soundEngine.playClick();
    setErrorMsg(null);
    setIsJoining(true);
    try {
      await onJoinRoom(cleaned);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加入房間失敗');
    } finally {
      setIsJoining(false);
    }
  };

  const handleJoinFromList = async (code: string) => {
    soundEngine.playClick();
    setErrorMsg(null);
    setIsJoining(true);
    try {
      await onJoinRoom(code);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '加入房間失敗');
    } finally {
      setIsJoining(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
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
          <h1 className="text-2xl font-serif font-bold text-amber-200">線上多人連線大廳</h1>
          <p className="text-xs text-slate-400">
            建立專屬戰局或輸入 6 位房間代碼與好友同桌，支援真人與 AI 混編 10 人滿席
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-500/50 text-xs sm:text-sm text-rose-200">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Create Room */}
        <form
          onSubmit={handleCreate}
          className="lg:col-span-5 gothic-panel shimmer-gold-border rounded-3xl p-6 space-y-5 h-fit"
        >
          <div className="flex items-center gap-2.5 border-b border-white/10 pb-3">
            <PlusCircle className="w-5 h-5 text-amber-300" />
            <h2 className="text-lg font-serif font-bold text-slate-100">建立新房間</h2>
          </div>

          <div className="space-y-4">
            {/* Room Name */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">房間名稱</label>
              <input
                type="text"
                maxLength={24}
                value={roomName}
                onChange={(e) => setRoomName(e.target.value)}
                placeholder="輸入房間名稱"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#110d20] border border-white/15 text-sm text-slate-100 focus:outline-none focus:border-amber-400"
              />
            </div>

            {/* Public / Private Switch */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="flex items-center gap-2.5">
                {isPublic ? (
                  <Globe className="w-4 h-4 text-emerald-400" />
                ) : (
                  <Lock className="w-4 h-4 text-amber-400" />
                )}
                <div>
                  <div className="text-sm font-medium text-slate-100">
                    {isPublic ? '公開房間' : '私人房間'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {isPublic ? '顯示於公開大廳供玩家加入' : '僅限透過 6 位房間代碼進入'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setIsPublic((v) => !v);
                }}
                className={`w-12 h-6 rounded-full p-0.5 transition-colors ${
                  isPublic ? 'bg-emerald-500' : 'bg-slate-700'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                    isPublic ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* Board Selector */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">選擇 10 人板子</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {BOARD_LIST.map((b) => {
                  const active = boardId === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => {
                        soundEngine.playClick();
                        setBoardId(b.id);
                      }}
                      className={`p-3 rounded-xl border text-left transition-all ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                          : 'bg-white/[0.03] border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-xs font-bold">{b.name}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{b.difficulty}</div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-400 pt-0.5">
                {getBoardConfig(boardId).tagline}
              </p>
            </div>

            {/* AI Auto-Fill Toggle */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-white/[0.03] border border-white/10">
              <div className="flex items-center gap-2.5">
                <Bot className="w-4 h-4 text-sky-400" />
                <div>
                  <div className="text-sm font-medium text-slate-100">AI 自動補滿 10 席</div>
                  <div className="text-[11px] text-slate-400">
                    真人未滿 10 人時，自動派駐自主推理 AI 補齊空位
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setAiFillEnabled((v) => !v);
                }}
                className={`w-12 h-6 rounded-full p-0.5 transition-colors ${
                  aiFillEnabled ? 'bg-amber-500' : 'bg-slate-700'
                }`}
              >
                <div
                  className={`w-5 h-5 rounded-full bg-[#08070d] transition-transform ${
                    aiFillEnabled ? 'translate-x-6' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            {/* AI Speed */}
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">AI 行動與發言節奏</label>
              <div className="grid grid-cols-3 gap-2">
                {(['fast', 'normal', 'slow'] as AISpeed[]).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setAiSpeed(spd);
                    }}
                    className={`py-2 px-3 rounded-xl text-xs font-medium border transition-all ${
                      aiSpeed === spd
                        ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                        : 'bg-white/[0.03] border-white/10 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {AI_SPEED_LABELS[spd].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={isCreating}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#d4af37] to-[#b7891d] hover:from-[#f3d87a] hover:to-[#d4af37] disabled:opacity-50 text-[#08070d] font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-all"
          >
            {isCreating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                正在開啟神殿房間...
              </>
            ) : (
              <>
                <PlusCircle className="w-4 h-4" />
                建立房間並進入等待席
              </>
            )}
          </button>
        </form>

        {/* Right Column: Join by Code + Public Room List */}
        <div className="lg:col-span-7 space-y-5">
          {/* Join by 6-char Code */}
          <form
            onSubmit={handleJoinCodeSubmit}
            className="gothic-card rounded-3xl p-5 space-y-3"
          >
            <h2 className="text-base font-serif font-bold text-slate-100">輸入 6 位房間代碼加入</h2>
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                placeholder="例如：WOLF88"
                className="flex-1 px-4 py-2.5 rounded-xl bg-[#110d20] border border-white/15 text-base tracking-[0.25em] font-mono uppercase text-amber-200 placeholder:tracking-normal placeholder:font-sans placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={isJoining || joinCode.trim().length !== 6}
                className="px-6 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-600 disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
              >
                <LogIn className="w-4 h-4" />
                立即加入
              </button>
            </div>
          </form>

          {/* Public Rooms */}
          <div className="gothic-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-300" />
                <h2 className="text-base font-serif font-bold text-slate-100">公開對局房間列表</h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  loadRooms();
                }}
                disabled={loadingRooms}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-300 hover:border-amber-400/40 hover:text-amber-200 transition-colors"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingRooms ? 'animate-spin' : ''}`} />
                重新整理
              </button>
            </div>

            <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
              {rooms.length === 0 ? (
                <div className="py-12 text-center rounded-2xl bg-black/25 border border-white/5 space-y-2">
                  <p className="text-sm text-slate-400">目前大廳尚無公開等待中的房間</p>
                  <p className="text-xs text-slate-500">你可以立即在左側建立新房間並邀請好友！</p>
                </div>
              ) : (
                rooms.map((room) => {
                  const totalCount = room.humanCount + room.aiCount;
                  const canJoin = room.status === 'waiting' && room.humanCount < room.maxPlayers;
                  return (
                    <div
                      key={room.roomCode}
                      className="p-4 rounded-2xl bg-white/[0.03] border border-white/10 hover:border-amber-400/40 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs px-2 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300">
                            {room.roomCode}
                          </span>
                          <span className="font-serif font-bold text-sm text-slate-100">
                            {room.name}
                          </span>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full ${
                              room.status === 'waiting'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                            }`}
                          >
                            {room.status === 'waiting' ? '招募中' : '對局進行中'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span>板子：{room.boardName}</span>
                          <span>房主：{room.hostName}</span>
                          <span>
                            席位：真人 {room.humanCount} / AI {room.aiCount}（共 {totalCount}/10）
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!canJoin || isJoining}
                        onClick={() => handleJoinFromList(room.roomCode)}
                        className="shrink-0 px-4 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/45 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-amber-200 transition-colors"
                      >
                        {room.status === 'waiting' ? '加入房間' : '已開局'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
