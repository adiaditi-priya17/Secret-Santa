import { useEffect, useState, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sparkles, ArrowRight, Check, ExternalLink, RotateCcw, Star } from 'lucide-react';
import {
  DELIVERY_STAGE_LABELS,
  type BoxStyleId,
  type GiftIdea,
  type MySantaAssignmentView,
  type RibbonStyleId,
} from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { atmosphereAudio } from '../lib/atmosphere.ts';
import { ChristmasCracker } from '../components/ChristmasCracker.tsx';
import { GiftArtwork } from '../components/GiftArtwork.tsx';
import { BOX_STYLES, GiftBoxVisual, RIBBON_STYLES } from '../components/GiftBoxVisual.tsx';
import {
  PaymentOptionsCard,
  type PaymentMethodId,
} from '../components/PaymentOptionsCard.tsx';
import { SleighSilhouette } from '../components/SleighSilhouette.tsx';
import type { AppPage } from '../components/AppShell.tsx';

interface MySantaPageProps {
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onNavigate: (page: AppPage) => void;
  onGroupsChanged: () => Promise<void>;
  reducedMotion: boolean;
}

export function MySantaPage({
  selectedGroupId,
  onSelectGroupId,
  onNavigate,
  onGroupsChanged,
  reducedMotion,
}: MySantaPageProps) {
  const [assignments, setAssignments] = useState<MySantaAssignmentView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revealBusy, setRevealBusy] = useState(false);
  const [showCrackerStage, setShowCrackerStage] = useState<boolean>(false);

  // Workshop state
  const [giftName, setGiftName] = useState('');
  const [giftPrice, setGiftPrice] = useState('');
  const [boxStyle, setBoxStyle] = useState<BoxStyleId>('holly_crimson');
  const [ribbonStyle, setRibbonStyle] = useState<RibbonStyleId>('satin_gold');
  const [note, setNote] = useState('');
  const [clues, setClues] = useState<[string, string, string]>(['', '', '']);
  const [paymentMethodId, setPaymentMethodId] = useState<PaymentMethodId>('upi');
  const [paymentMethodLabel, setPaymentMethodLabel] = useState('UPI (Google Pay)');

  const [genderBusy, setGenderBusy] = useState(false);
  const [extraVibe, setExtraVibe] = useState('');
  const [ideas, setIdeas] = useState<GiftIdea[]>([]);
  const [ideasLoading, setIdeasLoading] = useState(false);
  const [ideasError, setIdeasError] = useState<string | null>(null);

  const [launching, setLaunching] = useState(false);
  const [launchedFlash, setLaunchedFlash] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [cluesBusy, setCluesBusy] = useState(false);
  const [cluesSaved, setCluesSaved] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getSantaAssignments();
      setAssignments(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open the gift workshop.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const current =
    assignments.find((a) => a.groupId === selectedGroupId) ?? assignments[0] ?? null;

  useEffect(() => {
    if (!current) return;
    setGiftName('');
    setGiftPrice(String(Math.min(25, current.budget)));
    setNote('');
    setIdeas([]);
    setIdeasError(null);
    setExtraVibe('');
    setClues([
      current.clues[0] ?? '',
      current.clues[1] ?? '',
      current.clues[2] ?? '',
    ]);
    setCluesSaved(false);
    setShowCrackerStage(!current.revealed);
  }, [current?.groupId]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateCurrent = (updated: MySantaAssignmentView) => {
    setAssignments((prev) =>
      prev.map((a) => (a.groupId === updated.groupId ? updated : a)),
    );
  };

  const handlePullCracker = async () => {
    if (!current) return;
    setRevealBusy(true);
    setError(null);
    try {
      const updated = await api.revealRecipient(current.groupId);
      atmosphereAudio.playCrackerBurst();
      updateCurrent(updated);
      await onGroupsChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reveal your match.');
      throw err;
    } finally {
      setRevealBusy(false);
    }
  };

  const handleCheckGender = async () => {
    if (!current) return;
    setGenderBusy(true);
    try {
      const updated = await api.revealRecipientGender(current.groupId);
      updateCurrent(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not check that hint right now.');
    } finally {
      setGenderBusy(false);
    }
  };

  const handleSuggestIdeas = async (overrideVibe?: string) => {
    if (!current) return;
    const vibeToUse = overrideVibe !== undefined ? overrideVibe : extraVibe;
    if (overrideVibe !== undefined) setExtraVibe(overrideVibe);
    setIdeasLoading(true);
    setIdeasError(null);
    try {
      const res = await api.suggestGiftIdeas(current.groupId, vibeToUse);
      setIdeas(res.ideas);
      atmosphereAudio.playWrapChime();
    } catch (err) {
      setIdeasError(
        err instanceof ApiError
          ? err.message
          : 'Gift ideas are resting right now. Pick from their wishlist or write your own gift.',
      );
    } finally {
      setIdeasLoading(false);
    }
  };

  const handleLaunch = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setLaunchError(null);
    setError(null);
    if (!giftName.trim()) {
      setLaunchError('Pick a gift from the wishlist or type your own gift name.');
      document.getElementById('ws-gift')?.focus();
      return;
    }
    if (!note.trim()) {
      setLaunchError('Write a short warm card note before sending.');
      document.getElementById('ws-note')?.focus();
      return;
    }
    const parsedPrice = Number(giftPrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 1) {
      setLaunchError('Enter a valid gift price.');
      document.getElementById('ws-price')?.focus();
      return;
    }
    setLaunching(true);
    try {
      const updated = await api.placeOrder(current.groupId, {
        giftName: giftName.trim(),
        price: parsedPrice,
        boxStyle,
        ribbonStyle,
        note: note.trim(),
        clues: clues.map((c) => c.trim()).filter(Boolean),
        paymentMethod: paymentMethodLabel,
      });
      atmosphereAudio.playSleighLaunch();
      setLaunchedFlash(true);
      await onGroupsChanged();
      window.setTimeout(
        () => {
          updateCurrent(updated);
          setLaunchedFlash(false);
          setLaunching(false);
        },
        reducedMotion ? 120 : 1900,
      );
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Could not launch your parcel.';
      setLaunchError(msg);
      setError(msg);
      setLaunching(false);
    }
  };

  const handleSaveClues = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setCluesBusy(true);
    setCluesSaved(false);
    setError(null);
    try {
      const updated = await api.updateClues(
        current.groupId,
        clues.map((c) => c.trim()).filter(Boolean),
      );
      updateCurrent(updated);
      setCluesSaved(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save clues.');
    } finally {
      setCluesBusy(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
            My Santa: Gift Workshop
          </h1>
          <p className="mt-2 text-sm text-[#b7c2cc]">
            Reveal who you are gifting, choose something thoughtful, wrap it, and send it onto the sleigh.
          </p>
        </div>

        {current && current.revealed && !showCrackerStage && !current.order && (
          <button
            type="button"
            onClick={() => setShowCrackerStage(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e8be6b]/25 px-4 text-xs font-medium text-[#f4d38c] hover:border-[#e8be6b]/55 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Replay cracker reveal</span>
          </button>
        )}
      </div>

      {/* Group switcher */}
      {assignments.length > 1 && (
        <div className="flex flex-wrap gap-1 rounded-xl border border-[#e8be6b]/15 bg-[#0b1825] p-1 w-fit">
          {assignments.map((a) => {
            const active = a.groupId === current?.groupId;
            return (
              <button
                key={a.groupId}
                type="button"
                onClick={() => {
                  setError(null);
                  onSelectGroupId(a.groupId);
                }}
                className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                  active ? 'bg-[#173047] text-[#f4d38c]' : 'text-[#b7c2cc] hover:text-[#f4efe6]'
                }`}
              >
                {a.groupName}
              </button>
            );
          })}
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border border-[#c83e4d]/45 bg-[#c83e4d]/12 px-5 py-3.5 text-sm text-[#f7b5bc]">
          {error}
        </div>
      )}

      {/* Sleigh launch celebration overlay */}
      <AnimatePresence>
        {launchedFlash && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#060f19]/92 px-6 text-center backdrop-blur-md"
          >
            <motion.div
              initial={{ x: '-45vw', y: 30, opacity: 0.4 }}
              animate={{ x: '45vw', y: -40, opacity: 1 }}
              transition={{ duration: 1.75, ease: [0.22, 1, 0.36, 1] }}
            >
              <SleighSilhouette className="h-24 w-80" />
            </motion.div>
            <h2 className="mt-6 font-display text-3xl text-[#f4d38c]">Off into the night sky</h2>
            <p className="mt-2 text-sm text-[#d8dfe6]">
              Your wrapped gift is aboard the sleigh and heading for a snowy doorstep.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {loading ? (
        <div className="h-96 rounded-2xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse" />
      ) : !current ? (
        <div className="rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] px-6 py-16 text-center">
          <h2 className="font-display text-2xl text-[#f4efe6]">No draw to open yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
            Once one of your groups finishes voting and runs the draw, your giant Christmas cracker will be waiting right here.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('groups')}
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
          >
            Go to My Groups
          </button>
        </div>
      ) : !current.revealed || showCrackerStage ? (
        <ChristmasCracker
          key={current.groupId}
          groupName={current.groupName}
          budget={current.budget}
          currency={current.currency}
          alreadyRevealed={current.revealed}
          recipientAlias={current.recipientAlias}
          recipientParcelCode={current.recipientParcelCode}
          recipientWishlist={current.recipientWishlist}
          repairedQuietly={current.repairedQuietly}
          reducedMotion={reducedMotion}
          busy={revealBusy}
          onPull={handlePullCracker}
          onContinueToWorkshop={() => setShowCrackerStage(false)}
        />
      ) : current.order ? (
        /* Already launched view */
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="rounded-2xl border border-[#e8be6b]/18 bg-[#0c1a29] p-6 sm:p-8 lg:col-span-6">
            <p className="text-xs text-[#7bb896]">
              Sent · {DELIVERY_STAGE_LABELS[current.order.stage]}
            </p>
            <h2 className="mt-2 font-display text-2xl text-[#f4efe6]">
              Your gift for <span className="font-mono text-[#f4d38c]">{current.recipientAlias}</span>
            </h2>
            <div className="my-6">
              <GiftBoxVisual
                boxStyle={current.order.boxStyle}
                ribbonStyle={current.order.ribbonStyle}
                size="lg"
                tagText={current.recipientAlias ?? undefined}
              />
            </div>
            <dl className="divide-y divide-[#e8be6b]/12 border-y border-[#e8be6b]/12 text-sm">
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[#9fb0c0]">Gift</dt>
                <dd className="font-medium text-[#f4efe6]">{current.order.giftName}</dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[#9fb0c0]">Amount</dt>
                <dd className="tabular-nums text-[#f4d38c]">
                  {current.currency}
                  {current.order.price}
                </dd>
              </div>
              <div className="flex justify-between gap-4 py-3">
                <dt className="text-[#9fb0c0]">Parcel code</dt>
                <dd className="font-mono text-[#f4efe6]">{current.order.parcelCode}</dd>
              </div>
              {current.order.paymentMethod && (
                <div className="flex justify-between gap-4 py-3">
                  <dt className="text-[#9fb0c0]">Payment (demo)</dt>
                  <dd className="font-medium text-[#9ff0be]">{current.order.paymentMethod}</dd>
                </div>
              )}
              <div className="py-3">
                <dt className="text-[#9fb0c0]">Anonymous note</dt>
                <dd className="mt-1 italic text-[#d8dfe6]">&ldquo;{current.order.note}&rdquo;</dd>
              </div>
            </dl>
            <button
              type="button"
              onClick={() => onNavigate('deliveries')}
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
            >
              <span>Track in Deliveries</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>

          <div className="rounded-2xl border border-[#e8be6b]/18 bg-[#0c1a29] p-6 sm:p-8 lg:col-span-6">
            <h2 className="font-display text-2xl text-[#f4efe6]">Your 3 anonymous clues</h2>
            <p className="mt-2 text-sm text-[#b7c2cc]">
              Once {current.recipientAlias} unwraps their parcel, they can peek at up to three playful clues before guessing who you are.
            </p>
            <form onSubmit={handleSaveClues} className="mt-6 space-y-4">
              {[0, 1, 2].map((idx) => (
                <div key={idx}>
                  <label htmlFor={`edit-clue-${idx}`} className="block text-xs font-medium text-[#d8dfe6]">
                    Clue {idx + 1}
                  </label>
                  <input
                    id={`edit-clue-${idx}`}
                    type="text"
                    maxLength={160}
                    disabled={current.cluesLockedByReceiver}
                    value={clues[idx]}
                    onChange={(e) => {
                      const next: [string, string, string] = [...clues] as [string, string, string];
                      next[idx] = e.target.value;
                      setClues(next);
                      setCluesSaved(false);
                    }}
                    placeholder={
                      idx === 0
                        ? 'A tiny hint about your city or hobby'
                        : idx === 1
                          ? 'A shared memory without giving away your name'
                          : 'A playful final nudge'
                    }
                    className="mt-1.5 h-11 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-4 text-sm text-[#f4efe6] disabled:opacity-60 focus:border-[#e8be6b]"
                  />
                </div>
              ))}
              {current.cluesLockedByReceiver ? (
                <p className="text-xs text-[#9fb0c0]">
                  {current.recipientAlias} has already opened a clue, so these are now sealed.
                </p>
              ) : (
                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={cluesBusy}
                    className="h-11 rounded-xl border border-[#e8be6b]/35 px-5 text-sm font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 disabled:opacity-60"
                  >
                    {cluesBusy ? 'Saving…' : 'Save clues'}
                  </button>
                  {cluesSaved && <span className="text-xs text-[#7bb896]">Clues updated.</span>}
                </div>
              )}
            </form>
          </div>
        </div>
      ) : (
        /* Main Interactive Wrapping Workshop */
        <div className="grid items-start gap-8 lg:grid-cols-12">
          {/* Left: Recipient info, wishlist, AI ideas */}
          <div className="space-y-8 lg:col-span-7">
            <section className="rounded-2xl border border-[#e8be6b]/18 bg-[#0c1a29] p-6 sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs text-[#9fb0c0]">
                    You are gifting · {current.groupName}
                  </p>
                  <h2 className="mt-1 font-mono text-3xl font-medium tracking-wider text-[#f4d38c]">
                    {current.recipientAlias}
                  </h2>
                  <p className="mt-1.5 text-xs text-[#b7c2cc]">
                    Parcel code{' '}
                    <span className="font-mono text-[#f4efe6]">{current.recipientParcelCode}</span>
                    <span aria-hidden="true"> · </span>
                    Budget{' '}
                    <span className="tabular-nums text-[#f4efe6]">
                      {current.currency}
                      {current.budget}
                    </span>
                  </p>
                </div>

                <div>
                  {current.genderRevealed ? (
                    <div className="text-right">
                      <p className="text-xs text-[#9fb0c0]">Optional hint</p>
                      <p className="mt-1 text-sm font-medium text-[#f4efe6]">
                        {current.recipientGenderLabel}
                      </p>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={genderBusy}
                      onClick={handleCheckGender}
                      className="h-10 rounded-xl border border-[#e8be6b]/35 px-4 text-xs font-semibold text-[#f4d38c] transition-colors hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 whitespace-nowrap"
                    >
                      {genderBusy ? 'Checking…' : 'Male or female?'}
                    </button>
                  )}
                </div>
              </div>
            </section>

            {/* Wishlist */}
            <section>
              <h3 className="font-display text-xl text-[#f4efe6]">
                1. Pick from {current.recipientAlias}&apos;s wishlist
              </h3>
              {current.recipientWishlist.length === 0 ? (
                <p className="mt-3 text-sm text-[#b7c2cc]">
                  No wishes listed yet. Ask for fresh gift ideas below or type your own.
                </p>
              ) : (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {current.recipientWishlist.map((w) => {
                    const selected = giftName === w.name;
                    const overBudget = w.price > current.budget;
                    return (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setGiftName(w.name);
                          setGiftPrice(String(w.price));
                          atmosphereAudio.playWrapChime();
                        }}
                        className={`group flex flex-col overflow-hidden rounded-xl border text-left transition-colors ${
                          selected
                            ? 'border-[#e8be6b] bg-[#142b40]'
                            : 'border-[#e8be6b]/15 bg-[#0c1a29] hover:border-[#e8be6b]/40'
                        }`}
                      >
                        <GiftArtwork image={w.image} alt={w.name} className="aspect-[4/3] w-full" />
                        <div className="flex flex-1 flex-col justify-between p-4">
                          <div>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="text-sm font-semibold text-[#f4efe6] truncate">
                                {w.name}
                              </span>
                              <span className="text-sm font-medium tabular-nums text-[#e8be6b] shrink-0">
                                {current.currency}
                                {w.price}
                              </span>
                            </div>
                            {w.note && (
                              <p className="mt-1 line-clamp-2 text-xs text-[#b7c2cc]">{w.note}</p>
                            )}
                          </div>
                          <div className="mt-3 flex items-center justify-between text-xs">
                            <span className={overBudget ? 'text-[#f29aa3]' : 'text-[#7bb896]'}>
                              {overBudget ? 'Slightly over budget' : 'Within budget'}
                            </span>
                            {selected && (
                              <span className="inline-flex items-center gap-1 font-semibold text-[#f4d38c]">
                                <Check className="h-3.5 w-3.5" />
                                Selected
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Gift ideas within budget — Live External Sources + AI */}
            <section className="rounded-2xl border border-[#e8be6b]/25 bg-gradient-to-b from-[#0f2336] to-[#0a1826] p-6 shadow-[0_14px_38px_rgba(2,7,14,0.35)]">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-[#7ae0a4] animate-pulse" />
                  <h3 className="font-display text-xl text-[#f4efe6]">
                    2. Or discover live gift ideas
                  </h3>
                </div>
                <span className="rounded-full border border-[#e8be6b]/30 bg-[#e8be6b]/10 px-2.5 py-0.5 text-xs font-medium text-[#f4d38c] tabular-nums">
                  Up to {current.currency}
                  {current.budget}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[#b7c2cc]">
                Curated gifts and cozy reads within your exchange budget.
              </p>

              {/* Fun quick vibe chips */}
              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {['Cozy mug', 'Winter book', 'Perfume', 'Watch', 'Lamp', 'Kitchen'].map((vibe) => (
                  <button
                    key={vibe}
                    type="button"
                    disabled={ideasLoading}
                    onClick={() => handleSuggestIdeas(vibe)}
                    className="rounded-full border border-[#e8be6b]/20 bg-[#08131f]/80 px-3 py-1 text-[11px] font-medium text-[#d8dfe6] transition-colors hover:border-[#e8be6b]/60 hover:text-[#f4d38c] disabled:opacity-50"
                  >
                    ✨ {vibe}
                  </button>
                ))}
              </div>

              <div className="mt-3.5 flex flex-wrap gap-2.5">
                <input
                  type="text"
                  maxLength={200}
                  value={extraVibe}
                  onChange={(e) => setExtraVibe(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSuggestIdeas();
                    }
                  }}
                  placeholder="Optional clue, e.g. candle, watch, novel, mug…"
                  className="h-10 min-w-[220px] flex-1 rounded-xl border border-[#e8be6b]/22 bg-[#08131f] px-3.5 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={ideasLoading}
                  onClick={() => handleSuggestIdeas()}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#e8be6b] px-4 text-xs font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{ideasLoading ? 'Finding gifts…' : 'Suggest gift ideas'}</span>
                </button>
              </div>

              {ideasError && (
                <p role="alert" className="mt-3 text-xs text-[#f29aa3]">
                  {ideasError}
                </p>
              )}

              {ideas.length > 0 && (
                <div className="mt-5 grid gap-3 border-t border-[#e8be6b]/15 pt-5 sm:grid-cols-2">
                  {ideas.map((idea) => {
                    const selected = giftName === idea.title;
                    const extLink =
                      idea.buyUrl ||
                      `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(idea.title)}`;
                    return (
                      <motion.div
                        key={idea.title}
                        initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`group flex flex-col overflow-hidden rounded-xl border transition-all ${
                          selected
                            ? 'border-[#e8be6b] bg-[#142b40] shadow-[0_0_20px_rgba(232,190,107,0.18)]'
                            : 'border-[#e8be6b]/18 bg-[#08131f]/80 hover:border-[#e8be6b]/45'
                        }`}
                      >
                        {idea.imageUrl && (
                          <div className="relative">
                            <GiftArtwork
                              image={idea.imageUrl}
                              alt={idea.title}
                              className="aspect-[16/10] w-full"
                            />
                            {idea.sourceLabel && (
                              <span className="absolute left-2 top-2 rounded-full border border-[#e8be6b]/25 bg-[#08131f]/88 px-2 py-0.5 text-[10px] font-semibold text-[#f4d38c]">
                                {idea.sourceLabel}
                              </span>
                            )}
                            {typeof idea.rating === 'number' && (
                              <span className="absolute right-2 top-2 inline-flex items-center gap-0.5 rounded-full bg-[#08131f]/88 px-2 py-0.5 text-[10px] font-semibold text-[#ffd28f]">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                {idea.rating}
                              </span>
                            )}
                          </div>
                        )}
                        <div className="flex flex-1 flex-col justify-between p-3.5">
                          <div>
                            <div className="flex items-baseline justify-between gap-2">
                              <p className="text-sm font-semibold text-[#f4efe6] line-clamp-1">
                                {idea.title}
                              </p>
                              <span className="text-xs font-semibold tabular-nums text-[#e8be6b] shrink-0">
                                ~{current.currency}
                                {idea.estimatedPrice}
                              </span>
                            </div>
                            <p className="mt-1 line-clamp-2 text-xs text-[#9fb0c0]">
                              {idea.reason}
                            </p>
                          </div>

                          <div className="mt-3 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setGiftName(idea.title);
                                setGiftPrice(String(idea.estimatedPrice));
                                atmosphereAudio.playWrapChime();
                              }}
                              className={`h-8 flex-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                                selected
                                  ? 'border border-[#e8be6b] bg-[#e8be6b]/20 text-[#f4d38c]'
                                  : 'bg-[#e8be6b] text-[#0a1520] hover:bg-[#f4d38c]'
                              }`}
                            >
                              {selected ? '✓ Selected' : 'Choose'}
                            </button>
                            <a
                              href={extLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#e8be6b]/25 px-2.5 text-[11px] font-medium text-[#d8dfe6] hover:border-[#e8be6b]/60 hover:text-[#f4d38c] whitespace-nowrap"
                            >
                              <span>View</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right: Sticky Wrapping Table */}
          <form
            onSubmit={handleLaunch}
            noValidate
            className="space-y-6 rounded-3xl border border-[#e8be6b]/25 bg-gradient-to-b from-[#102235] to-[#0a1724] p-6 shadow-[0_20px_56px_rgba(2,7,14,0.45)] sm:p-7 lg:sticky lg:top-24 lg:col-span-5"
          >
            <div>
              <h3 className="font-display text-xl text-[#f4efe6]">3. Wrap & send</h3>
              <p className="mt-1 text-xs text-[#9fb0c0]">
                Watch your parcel change as you choose paper and ribbon.
              </p>
            </div>

            <div className="flex justify-center py-2">
              <motion.div
                animate={reducedMotion ? {} : { y: [0, -4, 0] }}
                transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
              >
                <GiftBoxVisual
                  boxStyle={boxStyle}
                  ribbonStyle={ribbonStyle}
                  size="md"
                  tagText="SECRET"
                />
              </motion.div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <label htmlFor="ws-gift" className="block text-xs font-medium text-[#d8dfe6]">
                  Chosen gift
                </label>
                <input
                  id="ws-gift"
                  type="text"
                  required
                  maxLength={90}
                  value={giftName}
                  onChange={(e) => setGiftName(e.target.value)}
                  placeholder="Select above or type a gift"
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                />
              </div>
              <div>
                <label htmlFor="ws-price" className="block text-xs font-medium text-[#d8dfe6]">
                  Price ({current.currency})
                </label>
                <input
                  id="ws-price"
                  type="number"
                  min={1}
                  max={2000}
                  required
                  value={giftPrice}
                  onChange={(e) => setGiftPrice(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3 text-sm tabular-nums text-[#f4efe6] focus:border-[#e8be6b]"
                />
              </div>
            </div>

            {/* Paper swatches */}
            <div>
              <p className="text-xs font-medium text-[#d8dfe6]">
                Wrapping paper ·{' '}
                <span className="font-normal text-[#9fb0c0]">{BOX_STYLES[boxStyle].name}</span>
              </p>
              <div className="mt-2 flex items-center gap-2.5">
                {(Object.keys(BOX_STYLES) as BoxStyleId[]).map((id) => {
                  const active = boxStyle === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={BOX_STYLES[id].name}
                      aria-pressed={active}
                      onClick={() => {
                        setBoxStyle(id);
                        atmosphereAudio.playWrapChime();
                      }}
                      style={{ backgroundColor: BOX_STYLES[id].base }}
                      className={`h-9 w-9 rounded-full border-2 transition-transform ${
                        active ? 'scale-110 border-[#f4d38c]' : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Ribbon swatches */}
            <div>
              <p className="text-xs font-medium text-[#d8dfe6]">
                Ribbon ·{' '}
                <span className="font-normal text-[#9fb0c0]">{RIBBON_STYLES[ribbonStyle].name}</span>
              </p>
              <div className="mt-2 flex items-center gap-2.5">
                {(Object.keys(RIBBON_STYLES) as RibbonStyleId[]).map((id) => {
                  const active = ribbonStyle === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={RIBBON_STYLES[id].name}
                      aria-pressed={active}
                      onClick={() => {
                        setRibbonStyle(id);
                        atmosphereAudio.playWrapChime();
                      }}
                      style={{ backgroundColor: RIBBON_STYLES[id].main }}
                      className={`h-8 w-12 rounded-md border-2 transition-transform ${
                        active ? 'scale-105 border-[#f4d38c]' : 'border-transparent opacity-80 hover:opacity-100'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="ws-note" className="block text-xs font-medium text-[#d8dfe6]">
                Anonymous card note
              </label>
              <textarea
                id="ws-note"
                rows={3}
                required
                maxLength={360}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Write a warm note without signing your name…"
                className="mt-1.5 w-full rounded-xl border border-[#e8be6b]/20 bg-[#08131f] px-3.5 py-2.5 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
              />
            </div>

            <div className="space-y-2 border-t border-[#e8be6b]/12 pt-4">
              <p className="text-xs font-medium text-[#d8dfe6]">
                Optional clues for the guessing game (up to 3)
              </p>
              {[0, 1, 2].map((idx) => (
                <input
                  key={idx}
                  type="text"
                  maxLength={160}
                  value={clues[idx]}
                  onChange={(e) => {
                    const next: [string, string, string] = [...clues] as [string, string, string];
                    next[idx] = e.target.value;
                    setClues(next);
                  }}
                  placeholder={`Clue ${idx + 1} (optional)`}
                  className="h-9 w-full rounded-lg border border-[#e8be6b]/15 bg-[#08131f] px-3 text-xs text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
                />
              ))}
            </div>

            {/* Payment Options Card (theme-matched, all online methods, demo checkout) */}
            <PaymentOptionsCard
              currency={current.currency}
              amount={Number(giftPrice) || current.budget}
              selectedId={paymentMethodId}
              selectedLabel={paymentMethodLabel}
              reducedMotion={reducedMotion}
              onSelect={(id, label) => {
                setPaymentMethodId(id);
                setPaymentMethodLabel(label);
              }}
            />

            <div className="space-y-3 border-t border-[#e8be6b]/15 pt-4">
              {/* Visual readiness pills */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
                    giftName.trim()
                      ? 'border-[#7ae0a4]/35 bg-[#7ae0a4]/10 text-[#9ff0be]'
                      : 'border-[#e8be6b]/20 bg-[#08131f] text-[#9fb0c0]'
                  }`}
                >
                  {giftName.trim() ? '✓' : '○'} Gift
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#7ae0a4]/35 bg-[#7ae0a4]/10 px-2.5 py-0.5 text-[#9ff0be]">
                  ✓ Wrapping
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 ${
                    note.trim()
                      ? 'border-[#7ae0a4]/35 bg-[#7ae0a4]/10 text-[#9ff0be]'
                      : 'border-[#e8be6b]/20 bg-[#08131f] text-[#9fb0c0]'
                  }`}
                >
                  {note.trim() ? '✓' : '○'} Card note
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#7ae0a4]/35 bg-[#7ae0a4]/10 px-2.5 py-0.5 text-[#9ff0be]">
                  ✓ {paymentMethodLabel.split(' (')[0]}
                </span>
              </div>

              {launchError && (
                <p
                  role="alert"
                  className="rounded-xl border border-[#f29aa3]/35 bg-[#f29aa3]/10 px-3.5 py-2 text-xs text-[#ffb8c0]"
                >
                  {launchError}
                </p>
              )}

              <button
                type="submit"
                disabled={launching}
                className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] shadow-[0_8px_24px_rgba(232,190,107,0.25)] transition-all hover:bg-[#f4d38c] disabled:opacity-60"
              >
                {launching ? 'Loading the sleigh…' : 'Wrap & launch on the sleigh'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
