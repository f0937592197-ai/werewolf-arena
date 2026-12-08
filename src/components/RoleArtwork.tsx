import React from 'react';
import type { RoleId } from '@shared/types';
import { getRoleDef } from '@shared/roles';

interface WolfLogoProps {
  size?: number;
  className?: string;
}

export const WolfLogo: React.FC<WolfLogoProps> = ({ size = 44, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="wolfGold" x1="15" y1="10" x2="85" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#f3d87a" />
          <stop offset="50%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#9e6d1b" />
        </linearGradient>
        <linearGradient id="wolfCrimson" x1="50" y1="20" x2="50" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#e11d48" />
          <stop offset="100%" stopColor="#6d0e22" />
        </linearGradient>
        <radialGradient id="moonAura" cx="50%" cy="45%" r="45%">
          <stop offset="0%" stopColor="rgba(212,175,55,0.28)" />
          <stop offset="100%" stopColor="rgba(212,175,55,0)" />
        </radialGradient>
      </defs>

      <circle cx="50" cy="50" r="46" fill="url(#moonAura)" />
      {/* Outer Tarot Ring */}
      <circle cx="50" cy="50" r="44" stroke="url(#wolfGold)" strokeWidth="1.8" strokeOpacity="0.85" />
      <circle
        cx="50"
        cy="50"
        r="39"
        stroke="url(#wolfGold)"
        strokeWidth="0.9"
        strokeDasharray="3 3"
        strokeOpacity="0.45"
      />
      {/* Crescent Moon behind Wolf */}
      <path
        d="M66 20C55 21 46 31 46 43C46 57 57 67 71 67C65 73 56 77 47 77C31 77 18 64 18 48C18 32 31 19 47 19C54 19 61 21 66 20Z"
        fill="url(#wolfGold)"
        fillOpacity="0.22"
        stroke="url(#wolfGold)"
        strokeWidth="1.2"
      />
      {/* Ornate Howling Wolf Head */}
      <path
        d="M32 68L27 48L35 28L44 38L50 34L56 38L65 28L73 48L68 68L57 82L50 86L43 82L32 68Z"
        fill="#120e21"
        stroke="url(#wolfGold)"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Inner Geometric Facets */}
      <path
        d="M35 28L43 49L50 62L57 49L65 28"
        stroke="url(#wolfGold)"
        strokeWidth="1.3"
        strokeOpacity="0.7"
        strokeLinejoin="round"
      />
      <path
        d="M27 48L40 54L50 74L60 54L73 48"
        stroke="url(#wolfGold)"
        strokeWidth="1.2"
        strokeOpacity="0.5"
      />
      {/* Piercing Crimson Eyes */}
      <polygon points="37,49 45,52 40,55" fill="url(#wolfCrimson)" />
      <polygon points="63,49 55,52 60,55" fill="url(#wolfCrimson)" />
      {/* Nose & Fangs */}
      <polygon points="46,66 54,66 50,71" fill="url(#wolfGold)" />
      <path d="M43 75L46 80L48 75M52 75L54 80L57 75" stroke="#f3d87a" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
};

interface SheriffCrestProps {
  size?: number;
  className?: string;
}

export const SheriffCrest: React.FC<SheriffCrestProps> = ({ size = 24, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <defs>
        <linearGradient id="sheriffGold" x1="10" y1="8" x2="54" y2="56" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff1b8" />
          <stop offset="45%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#8c6214" />
        </linearGradient>
      </defs>
      {/* Shield + 6-point Sheriff Star */}
      <circle cx="32" cy="32" r="27" fill="#171229" stroke="url(#sheriffGold)" strokeWidth="2.5" />
      <path
        d="M32 9L37.5 22.5L52 21L43 32L52 43L37.5 41.5L32 55L26.5 41.5L12 43L21 32L12 21L26.5 22.5L32 9Z"
        fill="url(#sheriffGold)"
        stroke="#08070d"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="6.5" fill="#171229" stroke="#fff1b8" strokeWidth="1.5" />
      <circle cx="32" cy="32" r="2.5" fill="#f3d87a" />
    </svg>
  );
};

interface RoleEmblemProps {
  roleId: RoleId;
  size?: number;
  className?: string;
}

export const RoleEmblem: React.FC<RoleEmblemProps> = ({ roleId, size = 56, className = '' }) => {
  const def = getRoleDef(roleId);
  const accent = def.color;

  const renderGlyph = () => {
    switch (roleId) {
      case 'werewolf':
        return (
          <>
            {/* Blood moon + Fangs */}
            <circle cx="50" cy="34" r="16" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.8" />
            <path
              d="M30 58L38 42L45 50L50 40L55 50L62 42L70 58L58 76L50 81L42 76L30 58Z"
              fill="#170d16"
              stroke="#f3d87a"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <polygon points="39,55 46,57 42,60" fill="#fb7185" />
            <polygon points="61,55 54,57 58,60" fill="#fb7185" />
            <path d="M41 69L44 77L47 69M53 69L56 77L59 69" stroke="#f8fafc" strokeWidth="1.8" strokeLinecap="round" />
          </>
        );
      case 'black_wolf_king':
        return (
          <>
            {/* Obsidian Crown + Crossed Fang Blades */}
            <path
              d="M28 38L34 23L44 33L50 20L56 33L66 23L72 38H28Z"
              fill="#d4af37"
              stroke="#fff3c4"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M31 44H69L64 70L50 81L36 70L31 44Z"
              fill="#160a14"
              stroke={accent}
              strokeWidth="2.2"
            />
            <polygon points="39,54 46,56 42,60" fill="#f43f5e" />
            <polygon points="61,54 54,56 58,60" fill="#f43f5e" />
            <path d="M35 76L65 48M65 76L35 48" stroke="#d4af37" strokeWidth="1.5" strokeOpacity="0.5" />
            <path d="M43 68L46 75L49 68M51 68L54 75L57 68" stroke="#f8fafc" strokeWidth="1.8" />
          </>
        );
      case 'white_wolf_king':
        return (
          <>
            {/* Frost Starburst + Silver-Crimson Crown */}
            <polygon
              points="50,16 56,34 74,34 59,45 65,63 50,52 35,63 41,45 26,34 44,34"
              fill="#f1f5f9"
              fillOpacity="0.16"
              stroke="#e2e8f0"
              strokeWidth="1.6"
            />
            <path
              d="M31 46L39 30L50 38L61 30L69 46L61 73L50 82L39 73L31 46Z"
              fill="#1b1424"
              stroke="#f8fafc"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <polygon points="39,53 46,56 41,59" fill="#fb7185" />
            <polygon points="61,53 54,56 59,59" fill="#fb7185" />
            <path d="M42 68L45 76L48 68M52 68L55 76L58 68" stroke="#fda4af" strokeWidth="2" strokeLinecap="round" />
            <circle cx="50" cy="24" r="3.5" fill="#fb7185" />
          </>
        );
      case 'wolf_beauty':
        return (
          <>
            {/* Gothic Rose + Enchanted Mirror */}
            <ellipse cx="50" cy="48" rx="19" ry="25" fill="#1d0e22" stroke="#d4af37" strokeWidth="2.2" />
            <ellipse cx="50" cy="48" rx="14" ry="20" fill="#be185d" fillOpacity="0.22" stroke="#f472b6" strokeWidth="1.2" />
            {/* Rose petals */}
            <path
              d="M50 34C56 34 60 39 58 45C56 51 50 54 50 54C50 54 44 51 42 45C40 39 44 34 50 34Z"
              fill="#e11d48"
              stroke="#fbcfe8"
              strokeWidth="1.4"
            />
            <path d="M50 54V72M44 62L50 58L56 62" stroke="#d4af37" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M44 77H56" stroke="#d4af37" strokeWidth="2.2" strokeLinecap="round" />
          </>
        );
      case 'seer':
        return (
          <>
            {/* All-Seeing Astral Eye + Crystal Orb */}
            <path
              d="M18 48C28 32 39 27 50 27C61 27 72 32 82 48C72 64 61 69 50 69C39 69 28 64 18 48Z"
              fill="#0c1d33"
              stroke="#38bdf8"
              strokeWidth="2.2"
            />
            <circle cx="50" cy="48" r="13" fill="#0ea5e9" fillOpacity="0.28" stroke="#bae6fd" strokeWidth="1.6" />
            <circle cx="50" cy="48" r="6" fill="#e0f2fe" />
            <circle cx="53" cy="45" r="2" fill="#082f49" />
            {/* Astral Rays */}
            <path d="M50 16V22M50 74V80M24 25L29 30M76 25L71 30M24 71L29 66M76 71L71 66" stroke="#d4af37" strokeWidth="1.8" strokeLinecap="round" />
          </>
        );
      case 'witch':
        return (
          <>
            {/* Twin Arcane Potions + Crescent */}
            <path
              d="M32 30H44M36 30V40L26 57C24 61 27 66 32 66H44C49 66 52 61 50 57L40 40V30"
              fill="#581c87"
              fillOpacity="0.55"
              stroke="#c084fc"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <path
              d="M58 34H70M62 34V43L53 59C51 63 54 68 59 68H69C74 68 77 63 75 59L66 43V34"
              fill="#065f46"
              fillOpacity="0.55"
              stroke="#34d399"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="38" cy="57" r="3" fill="#e879f9" />
            <circle cx="64" cy="59" r="3" fill="#6ee7b7" />
            <path d="M46 21C49 17 55 17 58 21" stroke="#d4af37" strokeWidth="2" strokeLinecap="round" />
          </>
        );
      case 'hunter':
        return (
          <>
            {/* Crosshair Sight + Flintlock Barrel */}
            <circle cx="50" cy="48" r="24" stroke="#f59e0b" strokeWidth="2" fill="#1c140d" fillOpacity="0.65" />
            <circle cx="50" cy="48" r="14" stroke="#fcd34d" strokeWidth="1.4" strokeDasharray="3 2" />
            <path d="M50 18V34M50 62V78M20 48H36M64 48H80" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" />
            <path d="M36 62L66 32" stroke="#e2e8f0" strokeWidth="3" strokeLinecap="round" />
            <circle cx="50" cy="48" r="4" fill="#ef4444" />
          </>
        );
      case 'guard':
        return (
          <>
            {/* Bastion Tower Shield */}
            <path
              d="M25 24L50 17L75 24V48C75 65 63 76 50 82C37 76 25 65 25 48V24Z"
              fill="#0a2620"
              stroke="#10b981"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
            <path
              d="M32 29L50 24L68 29V47C68 60 59 69 50 74C41 69 32 60 32 47V29Z"
              fill="#065f46"
              fillOpacity="0.4"
              stroke="#d4af37"
              strokeWidth="1.3"
            />
            <path d="M50 30V68M37 45H63" stroke="#6ee7b7" strokeWidth="2.6" strokeLinecap="round" />
          </>
        );
      case 'idiot':
        return (
          <>
            {/* Three-pointed Jester Crown with Bells */}
            <path
              d="M22 60L28 34L42 46L50 24L58 46L72 34L78 60H22Z"
              fill="#115e59"
              fillOpacity="0.6"
              stroke="#2dd4bf"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <rect x="22" y="60" width="56" height="11" rx="4" fill="#d4af37" stroke="#fef3c7" strokeWidth="1.4" />
            <circle cx="28" cy="31" r="4.5" fill="#f59e0b" />
            <circle cx="50" cy="21" r="5" fill="#fb7185" />
            <circle cx="72" cy="31" r="4.5" fill="#f59e0b" />
          </>
        );
      case 'knight':
        return (
          <>
            {/* Sacred Great-Sword & Crest */}
            <path d="M50 15L55 28V60H45V28L50 15Z" fill="#f8fafc" stroke="#eab308" strokeWidth="1.6" />
            <path d="M31 58H69L65 64H35L31 58Z" fill="#d4af37" stroke="#fef08a" strokeWidth="1.2" />
            <rect x="47" y="64" width="6" height="12" fill="#b45309" />
            <circle cx="50" cy="79" r="4.5" fill="#facc15" />
            <path d="M27 36C31 44 36 48 42 50M73 36C69 44 64 48 58 50" stroke="#eab308" strokeWidth="2" strokeLinecap="round" />
          </>
        );
      case 'villager':
        return (
          <>
            {/* Warm Village Lantern */}
            <path d="M42 22H58L55 30H45L42 22Z" fill="#d4af37" />
            <path
              d="M36 30H64L68 62H32L36 30Z"
              fill="#1e293b"
              stroke="#94a3b8"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <ellipse cx="50" cy="48" rx="9" ry="12" fill="#f59e0b" fillOpacity="0.45" />
            <path d="M50 38C53 43 54 48 50 54C46 48 47 43 50 38Z" fill="#fde68a" />
            <rect x="29" y="62" width="42" height="8" rx="3" fill="#475569" stroke="#cbd5e1" strokeWidth="1.4" />
            <path d="M50 16V22" stroke="#d4af37" strokeWidth="2.2" strokeLinecap="round" />
          </>
        );
      case 'thief':
        return (
          <>
            {/* Phantom Mask + Twin Daggers */}
            <path d="M30 70L68 26M70 70L32 26" stroke="#cbd5e1" strokeWidth="2.6" strokeLinecap="round" />
            <path
              d="M24 44C33 38 44 40 50 45C56 40 67 38 76 44C74 56 64 60 55 56L50 52L45 56C36 60 26 56 24 44Z"
              fill="#2e1065"
              stroke="#a78bfa"
              strokeWidth="2"
            />
            <ellipse cx="38" cy="48" rx="4.5" ry="2.5" fill="#f3d87a" />
            <ellipse cx="62" cy="48" rx="4.5" ry="2.5" fill="#f3d87a" />
          </>
        );
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
    >
      <rect x="8" y="6" width="84" height="88" rx="14" fill="#0d0a1a" stroke="#d4af37" strokeOpacity="0.45" strokeWidth="1.6" />
      <rect x="13" y="11" width="74" height="78" rx="10" stroke={accent} strokeOpacity="0.35" strokeWidth="1" strokeDasharray="3 3" />
      {renderGlyph()}
    </svg>
  );
};

interface PlayerAvatarProps {
  avatarId: number;
  size?: number;
  isDead?: boolean;
  className?: string;
}

const AVATAR_PALETTES = [
  { bg: '#1e1b4b', cloak: '#4338ca', accent: '#818cf8', hair: '#e2e8f0' }, // 1: Silver Mage
  { bg: '#3b0764', cloak: '#7e22ce', accent: '#e879f9', hair: '#1e1b4b' }, // 2: Amethyst Mystic
  { bg: '#450a0a', cloak: '#991b1b', accent: '#f87171', hair: '#0f172a' }, // 3: Crimson Noble
  { bg: '#064e3b', cloak: '#047857', accent: '#34d399', hair: '#fde68a' }, // 4: Emerald Ranger
  { bg: '#422006', cloak: '#b45309', accent: '#fbbf24', hair: '#27272a' }, // 5: Gilded Paladin
  { bg: '#0c4a6e', cloak: '#0369a1', accent: '#38bdf8', hair: '#cbd5e1' }, // 6: Astral Seeker
  { bg: '#3f1d38', cloak: '#9d174d', accent: '#f472b6', hair: '#18181b' }, // 7: Velvet Countess
  { bg: '#1f2937', cloak: '#374151', accent: '#9ca3af', hair: '#f3f4f6' }, // 8: Iron Watchman
  { bg: '#2e1065', cloak: '#5b21b6', accent: '#a78bfa', hair: '#fbbf24' }, // 9: Twilight Rogue
  { bg: '#134e4a', cloak: '#0f766e', accent: '#2dd4bf', hair: '#f8fafc' }, // 10: Jade Oracle
];

export const PlayerAvatar: React.FC<PlayerAvatarProps> = ({
  avatarId,
  size = 48,
  isDead = false,
  className = '',
}) => {
  const idx = Math.max(0, Math.min(9, (avatarId - 1) % 10));
  const p = AVATAR_PALETTES[idx];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${isDead ? 'grayscale opacity-55' : ''} ${className}`}
    >
      <circle cx="40" cy="40" r="38" fill={p.bg} stroke={p.accent} strokeWidth="2" strokeOpacity="0.65" />
      {/* Subtle Moonlit Rim */}
      <circle cx="40" cy="40" r="33" stroke="#d4af37" strokeWidth="0.7" strokeOpacity="0.3" />

      {/* Hood / Cloak Shoulders */}
      <path d="M13 70C17 54 27 49 40 49C53 49 63 54 67 70" fill={p.cloak} />
      <path d="M24 52L40 62L56 52" stroke="#d4af37" strokeWidth="1.5" strokeOpacity="0.7" />

      {/* Head & Face */}
      <circle cx="40" cy="34" r="14" fill="#f1dcc8" />

      {/* Distinct Hair / Headwear per Avatar 1..10 */}
      {idx % 3 === 0 && (
        <path d="M25 32C25 20 33 16 40 16C47 16 55 20 55 32C51 25 45 24 40 24C35 24 29 25 25 32Z" fill={p.hair} />
      )}
      {idx % 3 === 1 && (
        <path
          d="M23 42C22 23 30 15 40 15C50 15 58 23 57 42C53 30 48 25 40 25C32 25 27 30 23 42Z"
          fill={p.hair}
        />
      )}
      {idx % 3 === 2 && (
        <>
          <path d="M26 30C27 19 34 16 40 16C46 16 53 19 54 30Z" fill={p.hair} />
          <path d="M27 24L40 13L53 24" stroke={p.accent} strokeWidth="2.2" fill="none" />
        </>
      )}

      {/* Eyes */}
      {isDead ? (
        <>
          <path d="M32 33L36 37M36 33L32 37" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
          <path d="M44 33L48 37M48 33L44 37" stroke="#334155" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="34.5" cy="35" r="2.1" fill="#1e293b" />
          <circle cx="45.5" cy="35" r="2.1" fill="#1e293b" />
          <circle cx="35.1" cy="34.3" r="0.7" fill="#ffffff" />
          <circle cx="46.1" cy="34.3" r="0.7" fill="#ffffff" />
        </>
      )}

      {/* Unique Emblem on Cloak */}
      <circle cx="40" cy="61" r="3" fill={p.accent} />
    </svg>
  );
};
