import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Gift,
  HelpCircle,
  PartyPopper,
  Sparkles,
  Trophy,
} from 'lucide-react';
import type { FinaleStateView } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { atmosphereAudio } from '../lib/atmosphere.ts';
import { FireworksCanvas, type FireworksHandle } from '../components/FireworksCanvas.tsx';
import type { AppPage } from '../components/AppShell.tsx';

const CHEER_EMOJIS = ['🎉', '🎅', '🔥', '❄️', '💖'];

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return 'On the way';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'On the way';
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function getGroupMood(correct: number, total: number): { emoji: string; label: string; cheer: string } {
  const ratio = total > 0 ? correct / total : 0;
  if (correct === 0) {
    return {
      emoji: '🤫🎄✨',
      label: 'Stealth Legends!',
      cheer: 'Everyone is in master disguise mode — the best plot twists of the season!',
    };
  }
  if (ratio >= 0.75) {
    return {
      emoji: '🏆🔥🎉',
      label: 'Detective Squad!',
      cheer: 'Whoa, this group has unreal intuition! So many sharp guesses!',
    };
  }
  if (ratio >= 0.4) {
    return {
      emoji: '✨🕵️🎁',
      label: 'Perfect Mix!',
      cheer: 'Half spotted, half fooled — pure Secret Santa drama and laughs!',
    };
  }
  return {
    emoji: '🤭🎅❄️',
    label: 'Sneaky Santas!',
    cheer: 'Clever disguises won this round — awesome holiday mystery vibes!',
  };
}

interface FinalePageProps {
  selectedGroupId: string | null;
  onSelectGroupId: (id: string | null) => void;
  onNavigate: (page: AppPage) => void;
  onGroupsChanged: () => Promise<void>;
  reducedMotion: boolean;
}

export function FinalePage({
  selectedGroupId,
  onSelectGroupId,
  onNavigate,
  onGroupsChanged,
  reducedMotion,
}: FinalePageProps) {
  const [list, setList] = useState<FinaleStateView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Fun interactive mini-activities (per session)
  const [cheerBurst, setCheerBurst] = useState<{ emoji: string; id: number } | null>(null);
  const [cheerCounts, setCheerCounts] = useState<Record<string, number>>({
    '🎉': 4,
    '🎅': 3,
    '🔥': 2,
    '❄️': 2,
    '💖': 5,
  });
  const [highFiveSent, setHighFiveSent] = useState<Record<string, boolean>>({});
  const [globeShakes, setGlobeShakes] = useState(0);

  // Quick inline guess state when myGuessStatus === 'pending'
  const [selectedAlias, setSelectedAlias] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const fireworksRef = useRef<FireworksHandle | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getFinaleList();
      setList(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the finale.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const defaultRichest =
    list.find((f) => (f.correctGuessesCount ?? 0) > 0 && f.outgoingSummary?.hasSentGift) ??
    list.find((f) => (f.correctGuessesCount ?? 0) > 0) ??
    list[0] ??
    null;
  const current = list.find((f) => f.groupId === selectedGroupId) ?? defaultRichest;

  useEffect(() => {
    setSelectedAlias('');
  }, [current?.groupId]);

  const updateCurrent = (updated: FinaleStateView) => {
    setList((prev) => prev.map((f) => (f.groupId === updated.groupId ? updated : f)));
  };

  const triggerCheer = (emoji: string) => {
    setCheerCounts((prev) => ({ ...prev, [emoji]: (prev[emoji] ?? 0) + 1 }));
    setCheerBurst({ emoji, id: Date.now() });
    atmosphereAudio.playWrapChime();
    if (!reducedMotion && (emoji === '🎉' || emoji === '🔥')) {
      fireworksRef.current?.burst(2);
    }
    window.setTimeout(() => setCheerBurst(null), 900);
  };

  const triggerCelebration = (bursts = 4) => {
    atmosphereAudio.playFirework();
    if (!reducedMotion) {
      fireworksRef.current?.burst(bursts);
    }
  };

  const handleLockGuess = async () => {
    if (!current || !selectedAlias) return;
    setBusy('guess');
    setError(null);
    try {
      const updated = await api.lockGuess(current.groupId, selectedAlias);
      updateCurrent(updated);
      await onGroupsChanged();
      if (updated.myGuessStatus === 'correct') {
        triggerCelebration(5);
      } else {
        atmosphereAudio.playWrapChime();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not lock in your guess.');
    } finally {
      setBusy(null);
    }
  };

  const handleRevealClue = async () => {
    if (!current) return;
    setBusy('clue');
    setError(null);
    try {
      const updated = await api.revealClue(current.groupId);
      updateCurrent(updated);
      atmosphereAudio.playWrapChime();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not open another clue.');
    } finally {
      setBusy(null);
    }
  };

  const correctCount = current?.correctGuessesCount ?? 0;
  const totalMembers = current?.memberCount ?? 1;
  const pct = Math.min(100, Math.round((correctCount / Math.max(1, totalMembers)) * 100));
  const mood = getGroupMood(correctCount, totalMembers);
  const myStatus = current?.myGuessStatus ?? 'pending';
  const outgoing = current?.outgoingSummary;

  return (
    <div className="space-y-8">
      <FireworksCanvas ref={fireworksRef} reducedMotion={reducedMotion} />

      {/* Header + Group Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/28 bg-[#e8be6b]/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#f4d38c] uppercase">
            <PartyPopper className="h-3.5 w-3.5" />
            <span>Winter Finale</span>
          </span>
          <h1 className="mt-2.5 font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
            Celebration &amp; Highlights
          </h1>
          <p className="mt-1.5 text-sm text-[#b7c2cc]">
            Celebrate every clever guess, big laugh, and unforgettable winter surprise.
          </p>
        </div>

        {list.length > 1 && (
          <div className="flex flex-wrap gap-1 rounded-xl border border-[#e8be6b]/20 bg-[#0b1825] p-1 w-fit">
            {list.map((f) => {
              const active = f.groupId === current?.groupId;
              return (
                <button
                  key={f.groupId}
                  type="button"
                  onClick={() => {
                    setError(null);
                    onSelectGroupId(f.groupId);
                  }}
                  className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#173047] text-[#f4d38c]'
                      : 'text-[#b7c2cc] hover:text-[#f4efe6]'
                  }`}
                >
                  {f.groupName}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#c83e4d]/45 bg-[#c83e4d]/12 px-5 py-3.5 text-sm text-[#f7b5bc]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-96 rounded-3xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse"
            />
          ))}
        </div>
      ) : !current ? (
        <div className="rounded-3xl border border-[#e8be6b]/18 bg-gradient-to-b from-[#0e1f31] to-[#091521] px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e8be6b]/25 bg-[#112438] text-[#f4d38c]">
            <PartyPopper className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-display text-2xl text-[#f4efe6]">No finale cards yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
            Once a group draws names and gifts begin traveling, your three celebration cards will appear right here.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('groups')}
            className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
          >
            Go to My Groups
          </button>
        </div>
      ) : (
        /* THE 3 SIGNATURE FINALE CARDS */
        <div className="grid items-stretch gap-6 lg:grid-cols-3">
          {/* CARD 1: Group Correct Guesses + Emoji Cheer Activity */}
          <motion.section
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.04 }}
            className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-[#e8be6b]/28 bg-gradient-to-b from-[#132940] via-[#0d1f31] to-[#08131f] p-6 shadow-[0_20px_55px_rgba(2,7,14,0.5)] sm:p-7"
          >
            {/* Floating emoji burst animation */}
            <AnimatePresence>
              {cheerBurst && (
                <motion.span
                  key={cheerBurst.id}
                  initial={{ opacity: 1, y: 12, scale: 0.8 }}
                  animate={{ opacity: 0, y: -90, scale: 2.1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.85, ease: 'easeOut' }}
                  aria-hidden="true"
                  className="pointer-events-none absolute right-8 top-24 z-20 text-4xl"
                >
                  {cheerBurst.emoji}
                </motion.span>
              )}
            </AnimatePresence>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/30 bg-[#e8be6b]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#f4d38c] whitespace-nowrap">
                  <Trophy className="h-3.5 w-3.5 shrink-0" />
                  <span>{current.groupName}</span>
                </span>
                <span className="text-lg shrink-0 whitespace-nowrap" aria-hidden="true">
                  {mood.emoji}
                </span>
              </div>

              <h2 className="mt-4 font-display text-2xl font-medium text-[#f4efe6]">
                {mood.label}
              </h2>

              {/* Big glowing score showcase */}
              <div className="mt-5 rounded-2xl border border-[#e8be6b]/20 bg-[#08131f]/80 p-5 text-center">
                <p className="font-display text-5xl font-semibold tabular-nums text-[#f4d38c]">
                  {correctCount}
                  <span className="text-2xl font-normal text-[#8fa1b2]"> / {totalMembers}</span>
                </p>
                <p className="mt-1.5 text-xs font-medium text-[#d8dfe6]">
                  members guessed their Secret Santa right
                </p>

                {/* Animated accuracy progress bar */}
                <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#15283d]">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(correctCount > 0 ? 10 : 0, pct)}%` }}
                    transition={{ duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full rounded-full bg-gradient-to-r from-[#e8be6b] via-[#f4d38c] to-[#7ae0a4]"
                  />
                </div>
                <p className="mt-2 text-[11px] text-[#9fb0c0]">
                  {current.guessedCount} of {totalMembers} have locked in a guess
                </p>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-[#c6d0d9]">{mood.cheer}</p>
            </div>

            {/* Fun interactive emoji cheer activity */}
            <div className="mt-6 space-y-3 border-t border-[#e8be6b]/15 pt-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9fb0c0]">
                Tap to cheer for your group
              </p>
              <div className="grid grid-cols-5 gap-1.5">
                {CHEER_EMOJIS.map((emoji) => (
                  <motion.button
                    key={emoji}
                    type="button"
                    whileTap={{ scale: 0.85 }}
                    whileHover={{ scale: 1.08 }}
                    onClick={() => triggerCheer(emoji)}
                    className="inline-flex flex-col items-center gap-0.5 rounded-xl border border-[#e8be6b]/18 bg-[#0b1826] py-2 transition-colors hover:border-[#e8be6b]/55 hover:bg-[#142a40]"
                  >
                    <span className="text-lg leading-none">{emoji}</span>
                    <span className="text-[10px] font-semibold tabular-nums text-[#f4d38c]">
                      {cheerCounts[emoji] ?? 0}
                    </span>
                  </motion.button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => triggerCelebration(5)}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-[#e8be6b]/35 bg-[#12263b] text-xs font-semibold text-[#f4d38c] transition-colors hover:border-[#e8be6b] hover:bg-[#e8be6b]/15"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Launch group fireworks</span>
              </button>
            </div>
          </motion.section>

          {/* CARD 2: My Guess Appreciation (identities always hidden!) */}
          <motion.section
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.12 }}
            className={`relative flex flex-col justify-between overflow-hidden rounded-3xl border p-6 shadow-[0_20px_55px_rgba(2,7,14,0.5)] sm:p-7 ${
              myStatus === 'correct'
                ? 'border-[#7ae0a4]/45 bg-gradient-to-b from-[#123326] via-[#0d241c] to-[#081512]'
                : myStatus === 'incorrect'
                  ? 'border-[#e8be6b]/32 bg-gradient-to-b from-[#231d34] via-[#131b2d] to-[#08131f]'
                  : 'border-[#7ec8ff]/30 bg-gradient-to-b from-[#11273b] via-[#0c1d2e] to-[#08131f]'
            }`}
          >
            {myStatus === 'correct' && (
              <div className="flex flex-1 flex-col justify-between text-center">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7ae0a4]/40 bg-[#7ae0a4]/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#9ff0be]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Golden Sleuth</span>
                  </span>

                  <motion.div
                    animate={reducedMotion ? {} : { rotate: [0, -6, 6, 0], scale: [1, 1.06, 1] }}
                    transition={{ duration: 2.6, repeat: Infinity, ease: 'easeInOut' }}
                    className="mx-auto mt-6 flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#f4d38c]/60 bg-[#0b261d] text-5xl shadow-[0_0_40px_rgba(122,224,164,0.3)]"
                  >
                    🏆
                  </motion.div>

                  <h2 className="mt-5 font-display text-3xl font-semibold text-[#9ff0be]">
                    You Nailed It!
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#e6f5ed]">
                    Bravo, detective! Your instincts were razor-sharp — you spotted your Secret Santa on the first try!
                  </p>
                  <div className="mt-5 rounded-2xl border border-[#7ae0a4]/25 bg-[#071a14]/70 px-4 py-3 text-xs text-[#b9e6ce]">
                    🎭 Trophy unlocked — enjoy the bragging rights!
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => triggerCelebration(6)}
                  className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#7ae0a4] px-5 text-sm font-semibold text-[#062016] transition-transform hover:scale-[1.02] hover:bg-[#9ff0be]"
                >
                  <span>🎉 Celebrate my win!</span>
                </button>
              </div>
            )}

            {myStatus === 'incorrect' && (
              <div className="flex flex-1 flex-col justify-between text-center">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/35 bg-[#e8be6b]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#f4d38c]">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Plot Twist Winner</span>
                  </span>

                  <motion.div
                    animate={reducedMotion ? {} : { y: [0, -6, 0] }}
                    transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                    className="mx-auto mt-6 flex h-24 w-24 items-center justify-center rounded-full border-2 border-[#e8be6b]/45 bg-[#1b1730] text-5xl shadow-[0_0_34px_rgba(232,190,107,0.2)]"
                  >
                    🤭
                  </motion.div>

                  <h2 className="mt-5 font-display text-3xl font-medium text-[#f4efe6]">
                    Awesome Spirit!
                  </h2>
                  <p className="mt-3 text-sm leading-relaxed text-[#d7e0e8]">
                    Your Secret Santa pulled off a legendary disguise — honestly, big plot twists make the holiday twice as fun!
                  </p>
                  <div className="mt-5 rounded-2xl border border-[#e8be6b]/20 bg-[#08131f]/75 px-4 py-3 text-xs text-[#c6d0d9]">
                    ❄️ Still totally mysterious — better detective luck next winter!
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setHighFiveSent((prev) => ({ ...prev, [current.groupId]: true }));
                    atmosphereAudio.playWrapChime();
                    if (!reducedMotion) fireworksRef.current?.burst(2);
                  }}
                  className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c]"
                >
                  <span>
                    {highFiveSent[current.groupId]
                      ? '🙌 High-five sent! Best disguise ever!'
                      : '🙌 Send a high-five to my Santa'}
                  </span>
                </button>
              </div>
            )}

            {myStatus === 'pending' && (
              <div className="flex flex-1 flex-col justify-between text-center">
                <div className="flex flex-1 flex-col">
                  <div className="flex items-center justify-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7ec8ff]/35 bg-[#7ec8ff]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#a4dcff]">
                      <HelpCircle className="h-3.5 w-3.5" />
                      <span>Your Detective Moment</span>
                    </span>
                  </div>
                  <h2 className="mt-4 font-display text-2xl font-medium text-[#f4efe6] sm:text-3xl">
                    Take your lucky guess!
                  </h2>

                  {!current.hasReceivedGift ? (
                    <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-2xl border border-[#7ec8ff]/22 bg-[#08131f]/80 p-6 text-center">
                      <motion.div
                        animate={reducedMotion ? {} : { y: [0, -6, 0], rotate: [0, -3, 3, 0] }}
                        transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                        className="flex h-20 w-20 items-center justify-center rounded-full border border-[#7ec8ff]/35 bg-[#10263b] text-4xl shadow-[0_0_28px_rgba(126,200,255,0.2)]"
                      >
                        🎁
                      </motion.div>
                      <p className="mt-4 text-sm font-medium text-[#f4efe6]">
                        Your mystery gift is on the move!
                      </p>
                      <p className="mt-1.5 max-w-[230px] text-xs leading-relaxed text-[#b7c2cc]">
                        Unwrap your parcel in Deliveries to unlock clues and lock in your Secret Santa hunch.
                      </p>
                      <div className="mt-5 flex flex-wrap justify-center gap-2 text-[11px]">
                        <span className="rounded-full border border-[#e8be6b]/22 bg-[#0f2235] px-2.5 py-1 text-[#f4d38c]">
                          🔍 3 clues waiting
                        </span>
                        <span className="rounded-full border border-[#7ae0a4]/22 bg-[#0d241d] px-2.5 py-1 text-[#9ff0be]">
                          🎭 Fully anonymous
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-5 flex flex-1 flex-col justify-center space-y-4 text-left">
                      {current.totalCluesAvailable > 0 && (
                        <div className="space-y-2">
                          {current.revealedClues.map((c) => (
                            <p
                              key={c.index}
                              className="rounded-xl border border-[#e8be6b]/18 bg-[#08131f]/80 px-3.5 py-2 text-xs italic text-[#e5dcc8]"
                            >
                              Clue {c.index}: &ldquo;{c.text}&rdquo;
                            </p>
                          ))}
                          {current.revealedClues.length < current.totalCluesAvailable && (
                            <button
                              type="button"
                              disabled={busy === 'clue'}
                              onClick={handleRevealClue}
                              className="text-xs font-semibold text-[#e8be6b] hover:underline disabled:opacity-60"
                            >
                              {busy === 'clue'
                                ? 'Opening clue…'
                                : `✨ Peek at clue ${current.revealedClues.length + 1} of ${current.totalCluesAvailable}`}
                            </button>
                          )}
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {current.candidateAliases.map((alias) => {
                          const active = selectedAlias === alias;
                          return (
                            <button
                              key={alias}
                              type="button"
                              onClick={() => setSelectedAlias(alias)}
                              className={`rounded-xl border py-2.5 font-mono text-xs font-semibold transition-all ${
                                active
                                  ? 'border-[#e8be6b] bg-[#e8be6b]/20 text-[#f4d38c]'
                                  : 'border-[#e8be6b]/18 bg-[#08131f]/80 text-[#d8dfe6] hover:border-[#e8be6b]/50'
                              }`}
                            >
                              {alias}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {current.hasReceivedGift ? (
                  <button
                    type="button"
                    disabled={busy === 'guess' || !selectedAlias}
                    onClick={handleLockGuess}
                    className="mt-6 h-11 w-full rounded-xl bg-[#e8be6b] text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c] disabled:opacity-55"
                  >
                    {busy === 'guess' ? 'Checking…' : 'Lock my guess'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('deliveries')}
                    className="mt-6 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c]"
                  >
                    <span>Go to Deliveries</span>
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            )}
          </motion.section>

          {/* CARD 3: Your Gift Recipient's Secret Scorecard */}
          <motion.section
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.2 }}
            className="flex flex-col justify-between overflow-hidden rounded-3xl border border-[#f29aa3]/28 bg-gradient-to-b from-[#251a2e] via-[#121c2e] to-[#08131f] p-6 shadow-[0_20px_55px_rgba(2,7,14,0.5)] sm:p-7"
          >
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#f29aa3]/35 bg-[#f29aa3]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-[#ffb8c0]">
                <Gift className="h-3.5 w-3.5" />
                <span>Your Sent Gift</span>
              </span>

              <h2 className="mt-4 font-display text-2xl font-medium text-[#f4efe6]">
                Secret Recipient&apos;s Scorecard
              </h2>
              <p className="mt-1 text-xs text-[#b7c2cc]">
                How your gift landed — with zero names revealed.
              </p>

              {!outgoing?.hasSentGift ? (
                <div className="mt-6 rounded-2xl border border-[#f29aa3]/20 bg-[#08131f]/80 p-6 text-center">
                  <span className="text-4xl">🎀</span>
                  <p className="mt-3 text-sm text-[#c6d0d9]">
                    Once you wrap and launch your gift from the workshop, you&apos;ll see your secret scorecard right here!
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('santa')}
                    className="mt-4 inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#e8be6b] px-5 text-xs font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
                  >
                    <span>Visit workshop</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="mt-5 space-y-3">
                  {/* Row 1: Did your gift receiver guess you? */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8be6b]/18 bg-[#08131f]/80 px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xl shrink-0">
                        {outgoing.receiverGuessedMe === true
                          ? '😲'
                          : outgoing.receiverGuessedMe === false
                            ? '😎'
                            : '⏳'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-[#9fb0c0]">Did they guess you?</p>
                        <p className="text-sm font-semibold text-[#f4efe6]">
                          {outgoing.receiverGuessedMe === true
                            ? 'Yes, they spotted you!'
                            : outgoing.receiverGuessedMe === false
                              ? 'Nope — stealth level 100!'
                              : 'Still thinking…'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Delivery date */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8be6b]/18 bg-[#08131f]/80 px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#142a40] text-[#f4d38c]">
                        <CalendarClock className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-[#9fb0c0]">
                          {outgoing.delivered ? 'Delivered on' : 'Expected delivery'}
                        </p>
                        <p className="text-sm font-semibold text-[#f4efe6]">
                          {formatShortDate(outgoing.deliveryDate)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        outgoing.delivered
                          ? 'bg-[#7ae0a4]/15 text-[#9ff0be]'
                          : 'bg-[#7ec8ff]/15 text-[#a4dcff]'
                      }`}
                    >
                      {outgoing.delivered ? 'Landed!' : 'In transit'}
                    </span>
                  </div>

                  {/* Row 3: Expected gift match */}
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#e8be6b]/18 bg-[#08131f]/80 px-4 py-3.5">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xl shrink-0">
                        {outgoing.expectedGiftStatus === 'matched'
                          ? '🎯'
                          : outgoing.expectedGiftStatus === 'surprise'
                            ? '🎊'
                            : '✨'}
                      </span>
                      <div className="min-w-0">
                        <p className="text-[11px] font-medium text-[#9fb0c0]">
                          Expected the gift?
                        </p>
                        <p className="text-sm font-semibold text-[#f4efe6]">
                          {outgoing.expectedGiftStatus === 'matched'
                            ? 'Bullseye — right on target!'
                            : outgoing.expectedGiftStatus === 'surprise'
                              ? 'Total surprise! Nailed it!'
                              : 'Waiting on their prediction'}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Playful interactive snow globe shake */}
            <div className="mt-6 border-t border-[#e8be6b]/15 pt-5 text-center">
              <motion.button
                type="button"
                key={globeShakes}
                animate={
                  globeShakes > 0 && !reducedMotion
                    ? { rotate: [0, -10, 10, -6, 6, 0], scale: [1, 1.05, 1] }
                    : {}
                }
                transition={{ duration: 0.5 }}
                onClick={() => {
                  setGlobeShakes((n) => n + 1);
                  atmosphereAudio.playWrapChime();
                  if (!reducedMotion) fireworksRef.current?.burst(3);
                }}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#f29aa3]/35 bg-[#1b1f33] px-5 text-xs font-semibold text-[#ffd1d6] transition-colors hover:border-[#f29aa3] hover:bg-[#f29aa3]/15"
              >
                <span>
                  {globeShakes === 0
                    ? '🔮 Shake the winter snow globe'
                    : `❄️ Shaken ${globeShakes}× — pure magic!`}
                </span>
              </motion.button>
            </div>
          </motion.section>
        </div>
      )}
    </div>
  );
}
