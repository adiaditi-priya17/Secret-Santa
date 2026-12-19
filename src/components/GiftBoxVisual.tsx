import { motion } from 'motion/react';
import type { BoxStyleId, RibbonStyleId } from '../../shared/types.ts';

export const BOX_STYLES: Record<
  BoxStyleId,
  { name: string; base: string; shade: string; lid: string; pattern: string }
> = {
  midnight_pine: {
    name: 'Midnight pine',
    base: '#193d35',
    shade: '#112a24',
    lid: '#204d43',
    pattern: 'rgba(232, 190, 107, 0.16)',
  },
  holly_crimson: {
    name: 'Holly crimson',
    base: '#9f2936',
    shade: '#751b25',
    lid: '#b93544',
    pattern: 'rgba(244, 211, 140, 0.18)',
  },
  candle_gold: {
    name: 'Candlelight gold',
    base: '#b6893a',
    shade: '#8c6626',
    lid: '#cb9c49',
    pattern: 'rgba(255, 248, 228, 0.22)',
  },
  frost_ivory: {
    name: 'Frost ivory',
    base: '#ded6c7',
    shade: '#bfb5a2',
    lid: '#ece6da',
    pattern: 'rgba(23, 48, 71, 0.12)',
  },
  deep_plum: {
    name: 'Winter plum',
    base: '#4d2747',
    shade: '#351930',
    lid: '#61335a',
    pattern: 'rgba(232, 190, 107, 0.18)',
  },
};

export const RIBBON_STYLES: Record<
  RibbonStyleId,
  { name: string; main: string; highlight: string; dark: string }
> = {
  satin_gold: {
    name: 'Satin gold',
    main: '#e8be6b',
    highlight: '#f7dfa6',
    dark: '#a98033',
  },
  velvet_ruby: {
    name: 'Velvet ruby',
    main: '#c83e4d',
    highlight: '#e46b78',
    dark: '#7c1c27',
  },
  pine_emerald: {
    name: 'Pine emerald',
    main: '#2e6f5e',
    highlight: '#539c88',
    dark: '#19453a',
  },
  champagne_cream: {
    name: 'Champagne cream',
    main: '#f2eadc',
    highlight: '#ffffff',
    dark: '#c2b69f',
  },
};

interface GiftBoxVisualProps {
  boxStyle: BoxStyleId;
  ribbonStyle: RibbonStyleId;
  state?: 'wrapped' | 'open';
  size?: 'sm' | 'md' | 'lg';
  tagText?: string;
}

export function GiftBoxVisual({
  boxStyle,
  ribbonStyle,
  state = 'wrapped',
  size = 'md',
  tagText,
}: GiftBoxVisualProps) {
  const box = BOX_STYLES[boxStyle] ?? BOX_STYLES.holly_crimson;
  const ribbon = RIBBON_STYLES[ribbonStyle] ?? RIBBON_STYLES.satin_gold;
  const isOpen = state === 'open';

  const dims =
    size === 'sm' ? 'h-20 w-20' : size === 'lg' ? 'h-56 w-56' : 'h-40 w-40';

  return (
    <div className={`relative mx-auto select-none ${dims}`} aria-hidden="true">
      <svg viewBox="0 0 220 220" className="h-full w-full overflow-visible">
        <defs>
          <pattern id={`dots-${boxStyle}-${size}`} width="16" height="16" patternUnits="userSpaceOnUse">
            <circle cx="8" cy="8" r="1.4" fill={box.pattern} />
          </pattern>
          <radialGradient id={`glow-${boxStyle}`} cx="50%" cy="60%" r="55%">
            <stop offset="0%" stopColor="#f4d38c" stopOpacity={isOpen ? '0.65' : '0.16'} />
            <stop offset="100%" stopColor="#f4d38c" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Warm ambient glow */}
        <circle cx="110" cy="115" r="95" fill={`url(#glow-${boxStyle})`} />

        {/* Ground shadow */}
        <ellipse cx="110" cy="196" rx="68" ry="11" fill="#03080e" opacity="0.65" />

        {/* Box body */}
        <motion.g
          key={`${boxStyle}-${ribbonStyle}`}
          initial={{ scale: 0.94 }}
          animate={{ scale: 1 }}
          transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        >
          <rect x="44" y="96" width="132" height="94" rx="8" fill={box.base} />
          <rect x="44" y="96" width="132" height="94" rx="8" fill={`url(#dots-${boxStyle}-${size})`} />
          <rect x="44" y="96" width="132" height="14" fill={box.shade} opacity="0.55" />

          {/* Vertical ribbon band */}
          <motion.rect
            x="98"
            y="96"
            width="24"
            height="94"
            fill={ribbon.main}
            initial={{ scaleY: 0.4, originY: '0%' }}
            animate={{ scaleY: 1 }}
            transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
          />
          <rect x="103" y="96" width="5" height="94" fill={ribbon.highlight} opacity="0.45" />

          {/* Horizontal ribbon band */}
          <rect x="44" y="136" width="132" height="18" fill={ribbon.main} />
          <rect x="44" y="140" width="132" height="4" fill={ribbon.highlight} opacity="0.4" />
        </motion.g>

        {/* Lid & bow (lifts off smoothly when unwrapped) */}
        <motion.g
          animate={
            isOpen
              ? { y: -46, x: 18, rotate: 16, opacity: 0.92 }
              : { y: 0, x: 0, rotate: 0, opacity: 1 }
          }
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          style={{ transformOrigin: '110px 88px' }}
        >
          <rect x="36" y="72" width="148" height="30" rx="7" fill={box.lid} />
          <rect x="36" y="72" width="148" height="30" rx="7" fill={`url(#dots-${boxStyle}-${size})`} />
          <rect x="98" y="72" width="24" height="30" fill={ribbon.main} />
          <rect x="103" y="72" width="5" height="30" fill={ribbon.highlight} opacity="0.45" />

          {/* Bow loops */}
          <path
            d="M110 72 C 92 42, 60 44, 66 64 C 70 76, 94 74, 110 72 Z"
            fill={ribbon.main}
            stroke={ribbon.dark}
            strokeWidth="1.5"
          />
          <path
            d="M110 72 C 128 42, 160 44, 154 64 C 150 76, 126 74, 110 72 Z"
            fill={ribbon.main}
            stroke={ribbon.dark}
            strokeWidth="1.5"
          />
          <circle cx="110" cy="70" r="10" fill={ribbon.highlight} stroke={ribbon.dark} strokeWidth="1.5" />
        </motion.g>

        {/* Optional paper gift tag */}
        {tagText && size !== 'sm' && (
          <g transform="translate(132, 112) rotate(8)">
            <rect width="38" height="20" rx="3" fill="#f4efe6" stroke="#c8b798" strokeWidth="1" />
            <circle cx="6" cy="10" r="2" fill={ribbon.dark} />
            <text
              x="21"
              y="13"
              textAnchor="middle"
              fontSize="7.5"
              fontFamily="JetBrains Mono, monospace"
              fill="#1b2632"
              fontWeight="600"
            >
              {tagText.slice(0, 6)}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}
