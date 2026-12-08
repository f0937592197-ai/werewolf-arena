import React, { useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Shield, Skull, Users, Sparkles, ArrowLeft, Search } from 'lucide-react';
import { ROLE_LIST } from '@shared/roles';
import type { RoleCategory, RoleDefinition, RoleId } from '@shared/types';
import { RoleEmblem } from './RoleArtwork';
import { soundEngine } from '@/audio/soundEngine';

interface RoleCodexProps {
  initialRoleId?: RoleId | null;
  highlightRoles?: RoleId[];
  onBack: () => void;
}

type FilterTab = 'all' | 'wolf' | 'god' | 'villager_special';

export const RoleCodex: React.FC<RoleCodexProps> = ({
  initialRoleId,
  highlightRoles,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedRole, setSelectedRole] = useState<RoleDefinition>(
    () => ROLE_LIST.find((r) => r.id === initialRoleId) ?? ROLE_LIST[0]
  );

  const filteredRoles = useMemo(() => {
    return ROLE_LIST.filter((role) => {
      if (activeTab === 'wolf' && role.category !== 'wolf') return false;
      if (activeTab === 'god' && role.category !== 'god') return false;
      if (
        activeTab === 'villager_special' &&
        role.category !== 'villager' &&
        role.category !== 'special'
      ) {
        return false;
      }
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        return (
          role.name.toLowerCase().includes(q) ||
          role.englishName.toLowerCase().includes(q) ||
          role.shortDesc.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeTab, searchTerm]);

  const categoryBadge = (cat: RoleCategory) => {
    switch (cat) {
      case 'wolf':
        return '狼人陣營';
      case 'god':
        return '神職陣營';
      case 'villager':
        return '平民陣營';
      case 'special':
        return '特殊機制';
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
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
            <h1 className="text-2xl font-serif font-bold text-amber-200">角色圖鑑・奧秘典籍</h1>
            <p className="text-xs text-slate-400">
              收錄全部 12 張塔羅身份牌、技能判定與實戰對局心法
            </p>
          </div>
        </div>

        {/* Search Input */}
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="搜尋角色名稱或關鍵字..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#120e21] border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
          />
        </div>
      </div>

      {/* Camp Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'all' as const, label: '全部角色 (12)', icon: Sparkles },
          { id: 'wolf' as const, label: '狼人陣營 (4)', icon: Skull },
          { id: 'god' as const, label: '神職陣營 (6)', icon: Shield },
          { id: 'villager_special' as const, label: '平民與特殊 (2)', icon: Users },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                soundEngine.playClick();
                setActiveTab(tab.id);
              }}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-medium border transition-all ${
                active
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200 shadow-[0_0_15px_rgba(212,175,55,0.2)]'
                  : 'bg-white/5 border-white/10 text-slate-300 hover:border-amber-400/30'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Role Grid */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3.5 content-start">
          {filteredRoles.map((role) => {
            const isSelected = selectedRole.id === role.id;
            const isHighlighted = highlightRoles?.includes(role.id);
            return (
              <motion.button
                key={role.id}
                type="button"
                whileHover={{ y: -2 }}
                onClick={() => {
                  soundEngine.playCardFlip();
                  setSelectedRole(role);
                }}
                className={`gothic-card rounded-2xl p-4 text-left flex items-start gap-3.5 transition-all ${
                  isSelected
                    ? 'ring-2 ring-amber-400 border-amber-400/70'
                    : isHighlighted
                      ? 'border-amber-500/40'
                      : 'hover:border-white/25'
                }`}
              >
                <RoleEmblem roleId={role.id} size={58} className="shrink-0" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-serif font-bold text-slate-100 truncate">
                      {role.name}
                    </span>
                    <span
                      className="text-[10px] px-2 py-0.5 rounded-full border shrink-0"
                      style={{
                        color: role.color,
                        borderColor: `${role.color}55`,
                        backgroundColor: `${role.color}15`,
                      }}
                    >
                      {role.badgeText}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">{role.englishName}</div>
                  <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                    {role.shortDesc}
                  </p>
                </div>
              </motion.button>
            );
          })}

          {filteredRoles.length === 0 && (
            <div className="sm:col-span-2 gothic-card rounded-2xl p-10 text-center text-sm text-slate-400">
              沒有符合搜尋條件的角色牌。
            </div>
          )}
        </div>

        {/* Role Detail Inspector */}
        <div className="lg:col-span-5">
          <div className="gothic-panel shimmer-gold-border rounded-3xl p-6 sticky top-24 space-y-5">
            <div className="flex items-center gap-4">
              <RoleEmblem roleId={selectedRole.id} size={86} className="shrink-0" />
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="text-xs font-semibold px-2.5 py-0.5 rounded-full border"
                    style={{
                      color: selectedRole.camp === 'wolf' ? '#fb7185' : '#38bdf8',
                      borderColor:
                        selectedRole.camp === 'wolf'
                          ? 'rgba(251,113,133,0.4)'
                          : 'rgba(56,189,248,0.4)',
                      backgroundColor:
                        selectedRole.camp === 'wolf'
                          ? 'rgba(225,29,72,0.15)'
                          : 'rgba(14,165,233,0.15)',
                    }}
                  >
                    {categoryBadge(selectedRole.category)}
                  </span>
                  <span className="text-xs text-slate-400">
                    {selectedRole.isUnique ? '全場唯一神／狼王牌' : '可複數登場'}
                  </span>
                </div>
                <h2 className="text-2xl font-serif font-bold text-amber-200">
                  {selectedRole.name}
                </h2>
                <div className="text-xs font-display tracking-wider text-slate-400 uppercase">
                  {selectedRole.englishName}
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-white/10">
              <div>
                <h3 className="text-xs font-semibold text-amber-300 mb-1">核心定位</h3>
                <p className="text-sm text-slate-200 leading-relaxed">{selectedRole.shortDesc}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-black/30 border border-white/10">
                <h3 className="text-xs font-semibold text-sky-300 mb-1">能力與規則判定</h3>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                  {selectedRole.abilityDesc}
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25">
                <h3 className="text-xs font-semibold text-amber-300 mb-1">凹嗚實戰策略心法</h3>
                <p className="text-xs sm:text-sm text-amber-100/90 leading-relaxed">
                  {selectedRole.tips}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
