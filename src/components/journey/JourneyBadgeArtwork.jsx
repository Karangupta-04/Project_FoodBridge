import { Lock } from 'lucide-react';

const SIZE_MAP = {
  sm: 36,
  md: 56,
  lg: 88,
};

const LEVEL_PALETTES = {
  seedling: {
    outer: '#43A875',
    inner: '#EEF7F3',
    accent: '#176B4D',
    gold: '#84CC16',
    pips: 1,
  },
  sprout: {
    outer: '#24855F',
    inner: '#D4ECE1',
    accent: '#12543C',
    gold: '#43A875',
    pips: 2,
  },
  harvester: {
    outer: '#D99126',
    inner: '#FEF7E0',
    accent: '#9A5B09',
    gold: '#E8A23A',
    pips: 3,
  },
  guardian: {
    outer: '#0F766E',
    inner: '#E6F4F1',
    accent: '#073B2A',
    gold: '#D99126',
    pips: 4,
  },
  community_pillar: {
    outer: '#B47B1E',
    inner: '#F4EFE4',
    accent: '#073B2A',
    gold: '#E8A23A',
    pips: 5,
  },
};

function renderCentralArt(level, palette, earned) {
  const stroke = earned ? palette.accent : '#64748B';
  const fillPrimary = earned ? palette.outer : '#94A3B8';
  const fillGold = earned ? palette.gold : '#CBD5E1';

  switch (level) {
    case 'seedling':
      return (
        <g>
          {/* Soil mound */}
          <path
            d="M28 66 Q48 58 68 66 L68 70 Q48 64 28 70 Z"
            fill={stroke}
            opacity="0.75"
          />
          {/* Stem */}
          <path
            d="M48 63 C48 52 48 44 48 36"
            stroke={stroke}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          {/* Emerging cotyledon leaves */}
          <path
            d="M48 42 C41 33 31 35 33 43 C35 49 44 47 48 42 Z"
            fill={fillPrimary}
          />
          <path
            d="M48 39 C55 29 65 32 62 40 C60 46 52 45 48 39 Z"
            fill={fillGold}
          />
        </g>
      );

    case 'sprout':
      return (
        <g>
          {/* Ground arc */}
          <path
            d="M30 68 Q48 62 66 68"
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
            opacity="0.7"
          />
          {/* Central stem */}
          <path
            d="M48 66 C48 52 47 40 48 28"
            stroke={stroke}
            strokeWidth="3.2"
            strokeLinecap="round"
            fill="none"
          />
          {/* Lower leaves */}
          <path
            d="M48 53 C38 45 29 48 32 56 C35 61 44 58 48 53 Z"
            fill={fillPrimary}
          />
          <path
            d="M48 50 C58 42 67 45 64 53 C61 58 52 55 48 50 Z"
            fill={fillPrimary}
          />
          {/* Upper crown leaf */}
          <path
            d="M48 26 C42 33 43 41 48 43 C53 41 54 33 48 26 Z"
            fill={fillGold}
          />
        </g>
      );

    case 'harvester':
      return (
        <g>
          {/* Grain sheaf bundle */}
          <path
            d="M39 67 L45 30 M48 68 L48 26 M57 67 L51 30"
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
          {/* Grain heads */}
          <ellipse cx="44" cy="30" rx="3.2" ry="5.5" transform="rotate(-14 44 30)" fill={fillGold} />
          <ellipse cx="48" cy="26" rx="3.4" ry="6" fill={fillPrimary} />
          <ellipse cx="52" cy="30" rx="3.2" ry="5.5" transform="rotate(14 52 30)" fill={fillGold} />
          <ellipse cx="40" cy="38" rx="2.8" ry="4.8" transform="rotate(-22 40 38)" fill={fillPrimary} />
          <ellipse cx="56" cy="38" rx="2.8" ry="4.8" transform="rotate(22 56 38)" fill={fillPrimary} />
          {/* Tie ribbon */}
          <rect x="40" y="50" width="16" height="4.5" rx="2.2" fill={stroke} />
        </g>
      );

    case 'guardian':
      return (
        <g>
          {/* Shield silhouette */}
          <path
            d="M48 23 L66 30 V46 C66 58 57 66 48 70 C39 66 30 58 30 46 V30 L48 23 Z"
            fill={fillPrimary}
            stroke={stroke}
            strokeWidth="2.5"
          />
          {/* Inner shield trim */}
          <path
            d="M48 27 L62 32.5 V45.5 C62 55 55 61.5 48 65 C41 61.5 34 55 34 45.5 V32.5 L48 27 Z"
            fill="none"
            stroke={fillGold}
            strokeWidth="1.6"
            opacity="0.9"
          />
          {/* Leaf inside shield */}
          <path
            d="M48 34 C56 39 56 50 48 56 C40 50 40 39 48 34 Z"
            fill="#FFFFFF"
            opacity="0.92"
          />
          <path
            d="M48 36 L48 54"
            stroke={stroke}
            strokeWidth="2"
            strokeLinecap="round"
          />
        </g>
      );

    case 'community_pillar':
    default:
      return (
        <g>
          {/* Laurel arcs */}
          <path
            d="M27 54 C24 42 29 31 38 26"
            stroke={fillGold}
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M69 54 C72 42 67 31 58 26"
            stroke={fillGold}
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
          {/* Tree canopy */}
          <circle cx="48" cy="37" r="11" fill={stroke} />
          <circle cx="40" cy="42" r="8" fill={fillPrimary} />
          <circle cx="56" cy="42" r="8" fill={fillPrimary} />
          {/* Trunk & pillar base */}
          <path d="M46 47 L45 62 L51 62 L50 47 Z" fill={stroke} />
          <rect x="36" y="62" width="24" height="4.5" rx="2" fill={fillGold} />
        </g>
      );
  }
}

export function JourneyBadgeArtwork({
  level = 'seedling',
  size = 'md',
  earned = true,
  ariaLabel,
  className = '',
}) {
  const px = SIZE_MAP[size] || SIZE_MAP.md;
  const palette = LEVEL_PALETTES[level] || LEVEL_PALETTES.seedling;

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center motion-safe:transition-transform motion-safe:duration-200 ${
        earned ? '' : 'opacity-60 grayscale'
      } ${className}`}
      style={{ width: px, height: px }}
      role="img"
      aria-label={ariaLabel || `${level} badge`}
    >
      <svg
        viewBox="0 0 96 96"
        width={px}
        height={px}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        {/* Outer medallion ring */}
        <circle
          cx="48"
          cy="48"
          r="43"
          fill={earned ? palette.inner : '#F1F5F9'}
          stroke={earned ? palette.outer : '#94A3B8'}
          strokeWidth="4"
        />
        {/* Inner dashed/solid frame */}
        <circle
          cx="48"
          cy="48"
          r="37"
          stroke={earned ? palette.gold : '#CBD5E1'}
          strokeWidth="1.6"
          strokeDasharray={earned ? 'none' : '4 3'}
        />

        {renderCentralArt(level, palette, earned)}

        {/* Non-color tier pips along bottom rim */}
        {Array.from({ length: palette.pips }).map((_, idx) => {
          const spread = 9;
          const startX = 48 - ((palette.pips - 1) * spread) / 2;
          return (
            <circle
              key={idx}
              cx={startX + idx * spread}
              cy="80"
              r="2.4"
              fill={earned ? palette.accent : '#64748B'}
            />
          );
        })}
      </svg>

      {!earned && (
        <span
          className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 shadow-sm dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300"
          aria-hidden="true"
        >
          <Lock className="h-2.5 w-2.5" />
        </span>
      )}
    </div>
  );
}
