import { useEffect, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Gift,
  HelpCircle,
  MapPin,
  Sparkles,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import type { OrderView } from '../../shared/types.ts';
import { GiftBoxVisual } from './GiftBoxVisual.tsx';

export type DeliveryPopupKind =
  | 'wrapped_eta'        // Order Placed -> Wrapped: fun Expected Delivery Date card
  | 'sleigh_expectation' // Wrapped -> On the Sleigh: What gift are you expecting?
  | 'delivered_guess'    // On the Sleigh -> Delivered: Guess who is your Santa!
  | 'received_verdict';  // Delivered -> Received: Correct or NOT ONLY (never reveals Santa!)

const GIFT_VIBE_OPTIONS = [
  { id: 'cozy', label: 'Cozy & warm', emoji: '🧣' },
  { id: 'scented', label: 'Candle / scent', emoji: '🕯️' },
  { id: 'treat', label: 'Sweet treat', emoji: '🍫' },
  { id: 'book', label: 'A great read', emoji: '📚' },
  { id: 'mug', label: 'Mug / kitchen', emoji: '☕' },
  { id: 'music', label: 'Music / vinyl', emoji: '🎧' },
  { id: 'wild', label: 'Wild surprise', emoji: '✨' },
];

const FUN_ELF_NOTES = [
  'Double-knotted satin bow — zero peeking sensors passed.',
  'Sprinkled with pine scent and packed by the midnight shift.',
  'Quality-checked by two very picky elves and one sleepy reindeer.',
  'Stamped with priority Starlight Postage for smooth rooftop arrival.',
];

function getFunNote(orderId: string): string {
  let hash = 0;
  for (let i = 0; i < orderId.length; i += 1) {
    hash = (hash * 31 + orderId.charCodeAt(i)) >>> 0;
  }
  return FUN_ELF_NOTES[hash % FUN_ELF_NOTES.length];
}

export function formatDeliveryDate(iso?: string): {
  weekday: string;
  dayMonth: string;
  shortLabel: string;
  countdownLabel: string;
} {
  const parsed = iso ? new Date(iso) : new Date(Date.now() + 3 * 86400_000);
  const date = Number.isNaN(parsed.getTime()) ? new Date(Date.now() + 3 * 86400_000) : parsed;

  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const dayMonth = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const shortLabel = date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const diffDays = Math.round((date.getTime() - Date.now()) / 86400_000);
  let countdownLabel = 'Arriving very soon';
  if (diffDays > 1) countdownLabel = `About ${diffDays} snowy sleeps away`;
  else if (diffDays === 1) countdownLabel = 'Arriving tomorrow!';
  else if (diffDays === 0) countdownLabel = 'Scheduled for today!';
  else countdownLabel = 'Right on winter schedule';

  return { weekday, dayMonth, shortLabel, countdownLabel };
}

interface DeliveryStagePopupProps {
  order: OrderView | null;
  kind: DeliveryPopupKind | null;
  boxOpened: boolean;
  reducedMotion: boolean;
  onClose: () => void;
  onSaveExpectation: (orderId: string, category: string, note: string) => Promise<void>;
  onSaveSantaGuess: (orderId: string, alias: string) => Promise<void>;
  onNavigateFinale: (groupId: string) => void;
}

export function DeliveryStagePopup({
  order,
  kind,
  boxOpened,
  reducedMotion,
  onClose,
  onSaveExpectation,
  onSaveSantaGuess,
  onNavigateFinale,
}: DeliveryStagePopupProps) {
  const [selectedCategory, setSelectedCategory] = useState('');
  const [expectationNote, setExpectationNote] = useState('');
  const [selectedAlias, setSelectedAlias] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!order || !kind) return;
    setSelectedCategory(order.expectedGiftCategory ?? '');
    setExpectationNote(order.expectedGiftGuess ?? '');
    setSelectedAlias(order.santaGuessAlias ?? '');
    setSaving(false);
    setSavedNotice(null);
    setFormError(null);
  }, [order?.id, kind]);

  const isReceiving = order?.direction === 'receiving';
  const eta = formatDeliveryDate(order?.expectedDeliveryDate);

  const handleExpectationSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (!selectedCategory && !expectationNote.trim()) {
      setFormError('Pick a gift vibe or type what you think is inside!');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveExpectation(order.id, selectedCategory || 'Wild surprise', expectationNote.trim());
      setSavedNotice('Prediction tucked under the sleigh!');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save your prediction.');
    } finally {
      setSaving(false);
    }
  };

  const handleGuessSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!order) return;
    if (!selectedAlias) {
      setFormError('Pick one winter alias to lock in your guess!');
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      await onSaveSantaGuess(order.id, selectedAlias);
      setSavedNotice(
        order.stage === 'received'
          ? 'Verdict unlocked below!'
          : `Guess locked for ${selectedAlias}! Verdict unlocks when you receive it.`,
      );
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save your guess.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {order && kind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.button
            type="button"
            aria-label="Close delivery card"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-[#03080e]/82 backdrop-blur-sm"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.9, y: 22 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
            className="relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-[#e8be6b]/35 bg-gradient-to-b from-[#112438] via-[#0c1a29] to-[#08131f] shadow-[0_32px_90px_rgba(2,7,14,0.85)]"
          >
            {/* Top celebratory accent bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-[#e8be6b]/20 via-[#f4d38c] to-[#e8be6b]/20" />

            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="absolute right-4 top-4 z-20 inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#e8be6b]/15 bg-[#08131f]/70 text-[#b7c2cc] transition-colors hover:border-[#e8be6b]/45 hover:text-[#f4efe6]"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="max-h-[85vh] overflow-y-auto p-6 sm:p-8">
              {/* 1. ORDER PLACED -> WRAPPED: Expected Delivery Date Card */}
              {kind === 'wrapped_eta' && (
                <div className="text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/35 bg-[#e8be6b]/12 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#f4d38c] uppercase">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Order Placed → Wrapped
                  </span>

                  <div className="mt-4 flex justify-center">
                    <motion.div
                      animate={reducedMotion ? {} : { y: [0, -5, 0], rotate: [0, -2, 2, 0] }}
                      transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                    >
                      <GiftBoxVisual
                        boxStyle={order.boxStyle}
                        ribbonStyle={order.ribbonStyle}
                        size="md"
                        state="wrapped"
                      />
                    </motion.div>
                  </div>

                  <h2 className="mt-2 font-display text-3xl font-medium text-[#f4efe6]">
                    Freshly Wrapped &amp; Ready!
                  </h2>
                  <p className="mt-1 text-sm text-[#b7c2cc]">
                    {order.groupName} · <span className="font-mono text-[#d8dfe6]">{order.parcelCode}</span>
                  </p>

                  {/* Ticket-style Expected Delivery Date panel */}
                  <div className="mt-6 overflow-hidden rounded-2xl border border-[#e8be6b]/30 bg-[#08131f]/90 text-left">
                    <div className="flex items-center justify-between border-b border-dashed border-[#e8be6b]/25 px-5 py-3">
                      <span className="text-[11px] font-semibold tracking-wider text-[#9fb0c0] uppercase">
                        Expected Delivery Date
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#7ae0a4]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#7ae0a4] animate-pulse" />
                        On Time
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 px-5 py-5">
                      <div>
                        <p className="text-xs font-medium text-[#e8be6b]">{eta.weekday}</p>
                        <p className="mt-0.5 font-display text-4xl font-semibold text-[#f4efe6]">
                          {eta.dayMonth}
                        </p>
                        <p className="mt-1.5 text-xs text-[#9fb0c0]">{eta.countdownLabel}</p>
                      </div>
                      <div className="flex h-16 w-16 shrink-0 flex-col items-center justify-center rounded-2xl border border-[#e8be6b]/25 bg-[#12263b] text-[#f4d38c]">
                        <Truck className="h-6 w-6" />
                        <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">
                          Express
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 border-t border-[#e8be6b]/12 bg-[#0d1d2e]/70 px-5 py-3 text-xs text-[#c9d3dc]">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[#e8be6b]" />
                      <span className="truncate">North Pole Wrapping Bench</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-[#6f8294]" />
                      <span className="truncate font-medium text-[#f4efe6]">Your Doorstep</span>
                    </div>
                  </div>

                  <p className="mt-4 rounded-xl border border-[#e8be6b]/15 bg-[#0f2236]/60 px-4 py-3 text-xs italic text-[#e5dcc8]">
                    &ldquo;{getFunNote(order.id)}&rdquo;
                  </p>

                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c]"
                  >
                    <Sparkles className="h-4 w-4" />
                    <span>Awesome, keep tracking!</span>
                  </button>
                </div>
              )}

              {/* 2. WRAPPED -> ON THE SLEIGH: What gift are you expecting? */}
              {kind === 'sleigh_expectation' && (
                <div>
                  <div className="text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7ec8ff]/35 bg-[#7ec8ff]/12 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#9fd7ff] uppercase">
                      <Gift className="h-3.5 w-3.5" />
                      Wrapped → On the Sleigh
                    </span>
                    <h2 className="mt-3 font-display text-3xl font-medium text-[#f4efe6]">
                      {isReceiving ? 'What Gift Are You Expecting?' : 'Off Into the Night Sky!'}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#b7c2cc]">
                      {isReceiving
                        ? 'Your mystery parcel just boarded the sleigh! Make a fun prediction before it lands.'
                        : 'Your wrapped gift for your Secret Recipient is now gliding across the winter sky.'}
                    </p>
                  </div>

                  {isReceiving ? (
                    <form onSubmit={handleExpectationSubmit} className="mt-6 space-y-5">
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                        {GIFT_VIBE_OPTIONS.map((opt) => {
                          const active = selectedCategory === opt.label;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setSelectedCategory(opt.label);
                                setSavedNotice(null);
                              }}
                              className={`flex flex-col items-center gap-1 rounded-xl border px-3 py-3 text-center transition-all ${
                                active
                                  ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c] shadow-[0_0_20px_rgba(232,190,107,0.18)]'
                                  : 'border-[#e8be6b]/15 bg-[#08131f]/75 text-[#c7d1da] hover:border-[#e8be6b]/40 hover:bg-[#112436]'
                              }`}
                            >
                              <span className="text-xl leading-none">{opt.emoji}</span>
                              <span className="text-xs font-medium">{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div>
                        <label
                          htmlFor="expectation-note"
                          className="block text-xs font-medium text-[#d8dfe6]"
                        >
                          Specific wish or wild guess (optional)
                        </label>
                        <input
                          id="expectation-note"
                          type="text"
                          maxLength={180}
                          value={expectationNote}
                          onChange={(e) => {
                            setExpectationNote(e.target.value);
                            setSavedNotice(null);
                          }}
                          placeholder="e.g., That warm merino scarf or a cozy candle..."
                          className="mt-2 h-11 w-full rounded-xl border border-[#e8be6b]/25 bg-[#08131f] px-4 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
                        />
                      </div>

                      {formError && (
                        <p role="alert" className="text-xs text-[#f29aa3]">
                          {formError}
                        </p>
                      )}
                      {savedNotice && (
                        <p className="flex items-center gap-1.5 rounded-xl border border-[#7ae0a4]/30 bg-[#7ae0a4]/10 px-3.5 py-2.5 text-xs font-medium text-[#9ff0be]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>{savedNotice}</span>
                        </p>
                      )}

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="submit"
                          disabled={saving}
                          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                        >
                          <Sparkles className="h-4 w-4" />
                          <span>{saving ? 'Saving…' : 'Save my expectation'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onClose}
                          className="h-11 rounded-xl border border-[#e8be6b]/25 px-5 text-xs font-medium text-[#d8dfe6] hover:border-[#e8be6b]/55"
                        >
                          {savedNotice ? 'Done' : 'Skip for now'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="mt-6 space-y-5 text-center">
                      <div className="rounded-2xl border border-[#e8be6b]/20 bg-[#08131f]/80 p-5">
                        <p className="text-xs text-[#9fb0c0]">Estimated arrival for recipient</p>
                        <p className="mt-1 font-display text-2xl text-[#f4d38c]">{eta.shortLabel}</p>
                        <p className="mt-2 text-xs text-[#c6d0d9]">
                          Tracking ID <span className="font-mono text-[#f4efe6]">{order.parcelCode}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={onClose}
                        className="h-11 w-full rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
                      >
                        Back to deliveries
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 3. ON THE SLEIGH -> DELIVERED: Guess Who Is Your Santa! */}
              {kind === 'delivered_guess' && (
                <div>
                  <div className="text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/40 bg-[#e8be6b]/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#f4d38c] uppercase">
                      <HelpCircle className="h-3.5 w-3.5" />
                      On the Sleigh → Delivered
                    </span>
                    <h2 className="mt-3 font-display text-3xl font-medium text-[#f4efe6]">
                      {isReceiving ? 'Guess Who Is Your Santa!' : 'Touchdown on the Doorstep!'}
                    </h2>
                    <p className="mt-1.5 text-sm text-[#b7c2cc]">
                      {isReceiving
                        ? 'Your parcel just landed! Lock in your detective guess before you unwrap it.'
                        : 'Your gift for your Secret Recipient has been delivered. The mystery stays intact!'}
                    </p>
                  </div>

                  {isReceiving ? (
                    <form onSubmit={handleGuessSubmit} className="mt-6 space-y-5">
                      {(order.candidateAliases?.length ?? 0) === 0 ? (
                        <p className="rounded-xl border border-[#e8be6b]/15 bg-[#08131f] p-4 text-center text-xs text-[#b7c2cc]">
                          No winter aliases found for this group yet.
                        </p>
                      ) : (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                          {(order.candidateAliases ?? []).map((alias) => {
                            const active = selectedAlias === alias;
                            return (
                              <button
                                key={alias}
                                type="button"
                                onClick={() => {
                                  setSelectedAlias(alias);
                                  setSavedNotice(null);
                                }}
                                className={`group flex flex-col items-center gap-1 rounded-2xl border px-3 py-4 transition-all ${
                                  active
                                    ? 'border-[#e8be6b] bg-[#e8be6b]/20 text-[#f4d38c] shadow-[0_0_24px_rgba(232,190,107,0.22)]'
                                    : 'border-[#e8be6b]/18 bg-[#08131f]/80 text-[#d8dfe6] hover:border-[#e8be6b]/50 hover:bg-[#112436]'
                                }`}
                              >
                                <span className="text-[10px] uppercase tracking-wider text-[#9fb0c0]">
                                  Winter Alias
                                </span>
                                <span className="font-mono text-lg font-bold tracking-wider">
                                  {alias}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <p className="rounded-xl border border-[#e8be6b]/15 bg-[#08131f]/75 px-4 py-3 text-center text-xs text-[#b7c2cc]">
                        Once your gift arrives, we&apos;ll reveal whether your hunch hit the mark.
                      </p>

                      {formError && (
                        <p role="alert" className="text-xs text-[#f29aa3]">
                          {formError}
                        </p>
                      )}
                      {savedNotice && (
                        <p className="flex items-center gap-1.5 rounded-xl border border-[#7ae0a4]/30 bg-[#7ae0a4]/10 px-3.5 py-2.5 text-xs font-medium text-[#9ff0be]">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>{savedNotice}</span>
                        </p>
                      )}

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="submit"
                          disabled={saving || (order.candidateAliases?.length ?? 0) === 0}
                          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-60"
                        >
                          <span>{saving ? 'Locking in…' : 'Lock my Santa guess'}</span>
                          <ArrowRight className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={onClose}
                          className="h-11 rounded-xl border border-[#e8be6b]/25 px-5 text-xs font-medium text-[#d8dfe6] hover:border-[#e8be6b]/55"
                        >
                          {savedNotice ? 'Done' : 'Decide later'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="mt-6 text-center">
                      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-[#7ae0a4]/40 bg-[#7ae0a4]/12 text-[#7ae0a4]">
                        <CheckCircle2 className="h-8 w-8" />
                      </div>
                      <p className="mt-4 text-sm text-[#d8dfe6]">
                        Sealed tight under North Pole confidentiality.
                      </p>
                      <button
                        type="button"
                        onClick={onClose}
                        className="mt-6 h-11 w-full rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
                      >
                        Nice! Close
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 4. DELIVERED -> RECEIVED: Reveal Correct or Not ONLY! */}
              {kind === 'received_verdict' && (
                <div className="text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7ae0a4]/35 bg-[#7ae0a4]/12 px-3 py-1 text-[11px] font-semibold tracking-wide text-[#9ff0be] uppercase">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Delivered → Received
                  </span>

                  <div className="my-3 flex justify-center">
                    <GiftBoxVisual
                      boxStyle={order.boxStyle}
                      ribbonStyle={order.ribbonStyle}
                      size="lg"
                      state={boxOpened ? 'open' : 'wrapped'}
                    />
                  </div>

                  {boxOpened && (
                    <motion.div
                      initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.35 }}
                      className="space-y-4"
                    >
                      {/* STRICT VERDICT-ONLY BANNER (never reveals actual Santa name/alias!) */}
                      {order.santaGuessAlias && order.santaGuessCorrect !== null ? (
                        <div
                          className={`rounded-2xl border p-5 ${
                            order.santaGuessCorrect
                              ? 'border-[#7ae0a4]/45 bg-gradient-to-br from-[#123326] to-[#0a1e18]'
                              : 'border-[#f29aa3]/40 bg-gradient-to-br from-[#351822] to-[#1e0e14]'
                          }`}
                        >
                          <div className="flex flex-col items-center gap-2">
                            {order.santaGuessCorrect ? (
                              <CheckCircle2 className="h-10 w-10 text-[#7ae0a4]" />
                            ) : (
                              <XCircle className="h-10 w-10 text-[#f29aa3]" />
                            )}
                            <p className="text-[11px] font-semibold tracking-widest uppercase text-[#d8dfe6]">
                              Your guess: <span className="font-mono text-[#f4d38c]">{order.santaGuessAlias}</span>
                            </p>
                            <h3
                              className={`font-display text-3xl font-semibold ${
                                order.santaGuessCorrect ? 'text-[#9ff0be]' : 'text-[#ffb8c0]'
                              }`}
                            >
                              {order.santaGuessCorrect
                                ? 'Your Guess Is CORRECT!'
                                : 'Not Correct!'}
                            </h3>
                            <p className="text-xs text-[#d8dfe6]/85">
                              {order.santaGuessCorrect
                                ? 'Brilliant detective work! You spotted the right clue.'
                                : 'Close call! Good thing the fun is all in the surprise.'}
                            </p>
                          </div>
                        </div>
                      ) : (
                        <form
                          onSubmit={handleGuessSubmit}
                          className="rounded-2xl border border-[#e8be6b]/28 bg-[#08131f]/85 p-5 text-left"
                        >
                          <p className="text-center text-sm font-semibold text-[#f4efe6]">
                            Make a quick guess to check if you&apos;re right!
                          </p>
                          <p className="mt-1 text-center text-xs text-[#9fb0c0]">
                            Pick a winter alias to see if your hunch is right.
                          </p>
                          <div className="mt-4 grid grid-cols-3 gap-2">
                            {(order.candidateAliases ?? []).map((alias) => {
                              const active = selectedAlias === alias;
                              return (
                                <button
                                  key={alias}
                                  type="button"
                                  onClick={() => setSelectedAlias(alias)}
                                  className={`rounded-xl border py-2.5 font-mono text-sm font-semibold transition-all ${
                                    active
                                      ? 'border-[#e8be6b] bg-[#e8be6b]/20 text-[#f4d38c]'
                                      : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#d8dfe6] hover:border-[#e8be6b]/45'
                                  }`}
                                >
                                  {alias}
                                </button>
                              );
                            })}
                          </div>
                          {formError && (
                            <p role="alert" className="mt-2 text-center text-xs text-[#f29aa3]">
                              {formError}
                            </p>
                          )}
                          <button
                            type="submit"
                            disabled={saving || !selectedAlias}
                            className="mt-4 h-10 w-full rounded-xl bg-[#e8be6b] text-xs font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-50"
                          >
                            {saving ? 'Checking…' : 'Check if my guess is right'}
                          </button>
                        </form>
                      )}

                      {/* Unwrapped Gift Info */}
                      <div className="rounded-2xl border border-[#e8be6b]/18 bg-[#08131f]/75 p-4">
                        <p className="text-[11px] uppercase tracking-wider text-[#9fb0c0]">
                          Inside your parcel
                        </p>
                        <p className="mt-1 font-display text-2xl text-[#f4efe6]">{order.giftName}</p>
                        {order.note && (
                          <p className="mt-2 text-sm italic leading-relaxed text-[#e6dfd1]">
                            &ldquo;{order.note}&rdquo;
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                        <button
                          type="button"
                          onClick={() => {
                            const gid = order.groupId;
                            onClose();
                            onNavigateFinale(gid);
                          }}
                          className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[#e8be6b]/35 bg-[#102336] px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b]"
                        >
                          <span>Go to Finale</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={onClose}
                          className="h-11 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
                        >
                          Done
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
