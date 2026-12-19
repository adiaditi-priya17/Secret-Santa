import { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import type { WishlistItem } from '../../shared/types.ts';
import { atmosphereAudio } from '../lib/atmosphere.ts';
import { GiftArtwork } from './GiftArtwork.tsx';

interface ConfettiPiece {
  id: number;
  dx: number;
  dy: number;
  rotate: number;
  color: string;
  w: number;
  h: number;
  delay: number;
}

const CONFETTI_COLORS = ['#f4d38c', '#e8be6b', '#c83e4d', '#f4efe6', '#6fb38f', '#e07a5f'];

function createConfetti(): ConfettiPiece[] {
  return Array.from({ length: 58 }, (_, i) => {
    const angle = (Math.PI * 2 * i) / 58 + ((i * 37) % 10) * 0.04;
    const dist = 120 + ((i * 53) % 210);
    return {
      id: i,
      dx: Math.cos(angle) * dist,
      dy: Math.sin(angle) * dist - 50,
      rotate: ((i * 79) % 540) - 270,
      color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
      w: i % 3 === 0 ? 11 : 7,
      h: i % 3 === 0 ? 6 : 12,
      delay: (i % 7) * 0.018,
    };
  });
}

interface ChristmasCrackerProps {
  groupName: string;
  budget: number;
  currency: string;
  alreadyRevealed: boolean;
  recipientAlias: string | null;
  recipientParcelCode: string | null;
  recipientWishlist: WishlistItem[];
  repairedQuietly?: boolean;
  reducedMotion: boolean;
  busy: boolean;
  onPull: () => Promise<void>;
  onContinueToWorkshop: () => void;
  onReplayDone?: () => void;
}

export function ChristmasCracker({
  groupName,
  budget,
  currency,
  alreadyRevealed,
  recipientAlias,
  recipientParcelCode,
  recipientWishlist,
  repairedQuietly = false,
  reducedMotion,
  busy,
  onPull,
  onContinueToWorkshop,
}: ChristmasCrackerProps) {
  const [phase, setPhase] = useState<'idle' | 'pulling' | 'burst'>(
    alreadyRevealed ? 'burst' : 'idle',
  );
  const confetti = useMemo(() => createConfetti(), []);

  const triggerPull = async () => {
    if (busy || phase === 'pulling') return;
    if (alreadyRevealed) {
      setPhase('pulling');
      window.setTimeout(() => {
        atmosphereAudio.playCrackerBurst();
        setPhase('burst');
      }, reducedMotion ? 10 : 320);
      return;
    }
    setPhase('pulling');
    try {
      await onPull();
      window.setTimeout(() => setPhase('burst'), reducedMotion ? 10 : 380);
    } catch {
      setPhase('idle');
    }
  };

  const replay = () => {
    setPhase('idle');
  };

  const showResult = phase === 'burst' && recipientAlias;

  return (
    <div className="relative mx-auto max-w-4xl overflow-hidden rounded-2xl border border-[#e8be6b]/20 bg-[#0c1a29]/90 px-6 py-12 text-center sm:px-12 sm:py-16">
      {/* Subtle warm radial stage light */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 transition-opacity duration-700 ${
          showResult ? 'opacity-100' : 'opacity-55'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 34%, rgba(232, 190, 107, 0.22) 0%, rgba(200, 62, 77, 0.08) 32%, transparent 66%)',
        }}
      />

      <div className="relative z-10">
        <p className="text-xs text-[#e8be6b]">
          {groupName} · Budget {currency}
          <span className="tabular-nums">{budget}</span>
        </p>

        {!showResult ? (
          <>
            <h2 className="mt-3 font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
              {repairedQuietly ? 'Your group updated quietly' : 'Your Secret Santa match is sealed'}
            </h2>
            <p className="mx-auto mt-3 max-w-lg text-sm leading-relaxed text-[#b7c2cc]">
              {repairedQuietly
                ? 'A small change happened in the group. Pull the fresh cracker below to meet your recipient.'
                : 'Grab both ends of the cracker to reveal the winter alias and wishlist of the friend you are gifting this year.'}
            </p>
          </>
        ) : (
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="mt-3 text-sm text-[#b7c2cc]">This winter, you are secretly gifting</p>
            <h2 className="mt-2 font-mono text-5xl font-medium tracking-wider text-[#f4d38c] sm:text-6xl">
              {recipientAlias}
            </h2>
            <p className="mt-3 text-xs text-[#b7c2cc]">
              Parcel code{' '}
              <span className="font-mono text-[#f4efe6]">{recipientParcelCode}</span>
              <span aria-hidden="true"> · </span>
              Keep their identity and yours safe until the finale
            </p>
          </motion.div>
        )}

        {/* Giant interactive Christmas cracker stage */}
        <div className="relative mx-auto my-8 flex h-44 max-w-2xl items-center justify-center sm:h-52">
          {/* Confetti explosion */}
          <AnimatePresence>
            {phase === 'burst' && !reducedMotion && (
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <motion.div
                  initial={{ scale: 0.2, opacity: 0.9 }}
                  animate={{ scale: 2.2, opacity: 0 }}
                  transition={{ duration: 0.7, ease: 'easeOut' }}
                  className="absolute h-28 w-28 rounded-full bg-[#f4d38c]/45 blur-xl"
                />
                {confetti.map((p) => (
                  <motion.span
                    key={p.id}
                    initial={{ x: 0, y: 0, scale: 0.4, rotate: 0, opacity: 1 }}
                    animate={{
                      x: p.dx,
                      y: p.dy,
                      scale: [0.8, 1.1, 0.9],
                      rotate: p.rotate,
                      opacity: [1, 1, 0],
                    }}
                    transition={{ duration: 1.35, delay: p.delay, ease: [0.16, 1, 0.3, 1] }}
                    style={{
                      backgroundColor: p.color,
                      width: `${p.w}px`,
                      height: `${p.h}px`,
                    }}
                    className="absolute rounded-[2px]"
                  />
                ))}
              </div>
            )}
          </AnimatePresence>

          <button
            type="button"
            onClick={triggerPull}
            disabled={busy || phase === 'pulling' || phase === 'burst'}
            aria-label="Pull the giant Christmas cracker to reveal your recipient"
            className={`group relative flex w-full max-w-[540px] items-center justify-center focus-visible:rounded-xl ${
              phase === 'idle' ? 'animate-cracker-float' : ''
            } ${phase === 'burst' ? 'pointer-events-none' : ''}`}
          >
            {/* Left half of cracker */}
            <motion.svg
              viewBox="0 0 260 150"
              className="h-auto w-1/2 overflow-visible"
              animate={
                phase === 'pulling'
                  ? { x: -18, rotate: -3 }
                  : phase === 'burst'
                    ? { x: -115, y: 18, rotate: -24, opacity: 0.25 }
                    : { x: 0, y: 0, rotate: 0, opacity: 1 }
              }
              transition={{ duration: reducedMotion ? 0.05 : 0.48, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* Flared left tail */}
              <polygon points="10,28 84,54 84,96 10,122 24,104 12,86 24,75 12,64 24,46" fill="#9c2b38" stroke="#e8be6b" strokeWidth="1.5" />
              <line x1="28" y1="42" x2="78" y2="58" stroke="#f4d38c" strokeWidth="1.2" opacity="0.6" />
              <line x1="28" y1="108" x2="78" y2="92" stroke="#f4d38c" strokeWidth="1.2" opacity="0.6" />
              {/* Pinched gold collar */}
              <rect x="78" y="48" width="12" height="54" rx="4" fill="#e8be6b" />
              {/* Ribbon tie tails */}
              <path d="M84 48 C 72 30, 62 34, 68 48" stroke="#f4d38c" strokeWidth="2.5" fill="none" />
              <path d="M84 102 C 74 118, 66 116, 72 104" stroke="#f4d38c" strokeWidth="2.5" fill="none" />
              {/* Left barrel */}
              <path d="M90,34 L260,34 L248,54 L260,75 L248,96 L260,116 L90,116 Z" fill="#b83241" stroke="#e8be6b" strokeWidth="1.5" />
              {/* Decorative gold foil stripes & diamond */}
              <rect x="114" y="34" width="12" height="82" fill="#e8be6b" opacity="0.88" />
              <polygon points="184,50 208,75 184,100 160,75" fill="#173a32" stroke="#f4d38c" strokeWidth="1.8" />
              <polygon points="184,60 198,75 184,90 170,75" fill="#e8be6b" />
              <line x1="92" y1="46" x2="250" y2="46" stroke="#f4d38c" strokeWidth="1" opacity="0.55" />
              <line x1="92" y1="104" x2="250" y2="104" stroke="#f4d38c" strokeWidth="1" opacity="0.55" />
            </motion.svg>

            {/* Right half of cracker */}
            <motion.svg
              viewBox="0 0 260 150"
              className="h-auto w-1/2 overflow-visible -ml-[2px]"
              animate={
                phase === 'pulling'
                  ? { x: 18, rotate: 3 }
                  : phase === 'burst'
                    ? { x: 115, y: 18, rotate: 24, opacity: 0.25 }
                    : { x: 0, y: 0, rotate: 0, opacity: 1 }
              }
              transition={{ duration: reducedMotion ? 0.05 : 0.48, ease: [0.16, 1, 0.3, 1] }}
            >
              {/* Right barrel */}
              <path d="M0,34 L170,34 L170,116 L0,116 L12,96 L0,75 L12,54 Z" fill="#b83241" stroke="#e8be6b" strokeWidth="1.5" />
              <rect x="134" y="34" width="12" height="82" fill="#e8be6b" opacity="0.88" />
              <polygon points="76,50 100,75 76,100 52,75" fill="#173a32" stroke="#f4d38c" strokeWidth="1.8" />
              <polygon points="76,60 90,75 76,90 62,75" fill="#e8be6b" />
              <line x1="10" y1="46" x2="168" y2="46" stroke="#f4d38c" strokeWidth="1" opacity="0.55" />
              <line x1="10" y1="104" x2="168" y2="104" stroke="#f4d38c" strokeWidth="1" opacity="0.55" />
              {/* Pinched gold collar */}
              <rect x="170" y="48" width="12" height="54" rx="4" fill="#e8be6b" />
              <path d="M176 48 C 188 30, 198 34, 192 48" stroke="#f4d38c" strokeWidth="2.5" fill="none" />
              <path d="M176 102 C 186 118, 194 116, 188 104" stroke="#f4d38c" strokeWidth="2.5" fill="none" />
              {/* Flared right tail */}
              <polygon points="250,28 176,54 176,96 250,122 236,104 248,86 236,75 248,64 236,46" fill="#9c2b38" stroke="#e8be6b" strokeWidth="1.5" />
              <line x1="232" y1="42" x2="182" y2="58" stroke="#f4d38c" strokeWidth="1.2" opacity="0.6" />
              <line x1="232" y1="108" x2="182" y2="92" stroke="#f4d38c" strokeWidth="1.2" opacity="0.6" />
            </motion.svg>

            {/* Center reveal crest when burst */}
            {showResult && (
              <motion.div
                initial={reducedMotion ? { opacity: 1 } : { scale: 0.5, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.45, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="absolute flex h-28 w-28 flex-col items-center justify-center rounded-full border border-[#e8be6b]/60 bg-[#0f2436] shadow-2xl"
              >
                <span className="text-[11px] text-[#e8be6b]">Matched</span>
                <span className="mt-0.5 font-mono text-xl font-semibold text-[#f4efe6]">
                  {recipientAlias}
                </span>
              </motion.div>
            )}
          </button>
        </div>

        {/* Actions */}
        {!showResult ? (
          <div className="mt-2">
            <button
              type="button"
              onClick={triggerPull}
              disabled={busy || phase === 'pulling'}
              className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-8 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
            >
              {busy || phase === 'pulling' ? 'Pulling the cracker…' : 'Pull the cracker'}
            </button>
          </div>
        ) : (
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.16, ease: [0.16, 1, 0.3, 1] }}
            className="mt-6"
          >
            {/* Recipient wishlist preview revealed alongside alias */}
            <div className="border-t border-[#e8be6b]/15 pt-8 text-left">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-display text-xl text-[#f4efe6]">
                  {recipientAlias}&apos;s wishlist
                </h3>
                <span className="text-xs text-[#9fb0c0]">
                  {recipientWishlist.length}{' '}
                  {recipientWishlist.length === 1 ? 'wish' : 'wishes'} shared
                </span>
              </div>

              {recipientWishlist.length === 0 ? (
                <p className="mt-4 text-sm text-[#b7c2cc]">
                  They haven&apos;t added any wishes yet. You can ask for gift ideas inside the workshop.
                </p>
              ) : (
                <div className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {recipientWishlist.map((item) => (
                    <div
                      key={item.id}
                      className="group overflow-hidden rounded-xl border border-[#e8be6b]/15 bg-[#102233]"
                    >
                      <GiftArtwork image={item.image} alt={item.name} className="aspect-[4/3] w-full" />
                      <div className="p-4">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-[#f4efe6] truncate">{item.name}</p>
                          <span className="text-sm font-medium tabular-nums text-[#e8be6b] shrink-0">
                            {currency}
                            {item.price}
                          </span>
                        </div>
                        {item.note && (
                          <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#b7c2cc]">
                            {item.note}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={onContinueToWorkshop}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#e8be6b] px-7 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] whitespace-nowrap"
              >
                <span>Open the gift workshop</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={replay}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[#e8be6b]/25 px-5 text-sm font-medium text-[#f4efe6] transition-colors hover:border-[#e8be6b]/55 hover:text-[#f4d38c] whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Pull again</span>
              </button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
