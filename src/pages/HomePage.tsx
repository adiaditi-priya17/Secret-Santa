import { motion } from 'motion/react';
import {
  ArrowRight,
  Gift,
  Heart,
  Package,
  PartyPopper,
  Snowflake,
  Sparkles,
  Users,
} from 'lucide-react';
import type { GroupSummaryView, UserProfileView } from '../../shared/types.ts';
import type { AppPage } from '../components/AppShell.tsx';

const VILLAGE_HERO = '/src/assets/images/home_snowy_village_1797527079392.jpg';

function daysUntilChristmas(): number {
  const now = new Date();
  const target = new Date(now.getFullYear(), 11, 25);
  if (now > target) {
    target.setFullYear(now.getFullYear() + 1);
  }
  return Math.max(0, Math.ceil((target.getTime() - now.getTime()) / 86_400_000));
}

function statusText(g: GroupSummaryView): string {
  if (g.status === 'finale' || g.finaleUnlocked) return 'Finale open';
  if (g.status === 'drawn') return 'Names drawn';
  if (g.status === 'voting') return 'Budget voting open';
  return g.budget !== null ? 'Ready for the draw' : 'Gathering friends';
}

function groupAction(g: GroupSummaryView): { label: string; page: AppPage; groupId: string } {
  if (g.finaleUnlocked || g.incomingStage === 'received') {
    return { label: g.finaleUnlocked ? 'View finale' : 'Guess your Santa', page: 'finale', groupId: g.id };
  }
  if (g.incomingStage === 'delivered') {
    return { label: 'Unwrap your gift', page: 'deliveries', groupId: g.id };
  }
  if (g.status === 'drawn' && !g.hasRevealedRecipient) {
    return { label: 'Pull your cracker', page: 'santa', groupId: g.id };
  }
  if (g.status === 'drawn' && !g.hasSentGift) {
    return { label: 'Wrap their gift', page: 'santa', groupId: g.id };
  }
  if (g.status === 'voting') {
    return { label: g.myVote !== null ? 'View group' : 'Pick a budget', page: 'groups', groupId: g.id };
  }
  return { label: 'Open group', page: 'groups', groupId: g.id };
}

interface HomePageProps {
  user: UserProfileView;
  groups: GroupSummaryView[];
  loading: boolean;
  onNavigate: (page: AppPage, groupId?: string) => void;
}

export function HomePage({ user, groups, loading, onNavigate }: HomePageProps) {
  const unrevealed = groups.find((g) => g.status === 'drawn' && !g.hasRevealedRecipient);
  const delivered = groups.find((g) => g.incomingStage === 'delivered');
  const needsVote = groups.find((g) => g.status === 'voting' && g.myVote === null);
  const daysLeft = daysUntilChristmas();

  const heroCta = unrevealed
    ? {
        label: 'Pull your cracker',
        copy: `Your secret match in ${unrevealed.name} is sealed and waiting inside a Christmas cracker.`,
        action: () => onNavigate('santa', unrevealed.id),
      }
    : delivered
      ? {
          label: 'Unwrap your gift',
          copy: `A wrapped parcel from ${delivered.name} has just landed on your doorstep.`,
          action: () => onNavigate('deliveries'),
        }
      : needsVote
        ? {
            label: 'Pick your secret budget',
            copy: `${needsVote.name} is voting on this year’s gift budget. Add your quiet amount.`,
            action: () => onNavigate('groups', needsVote.id),
          }
        : {
            label: 'Visit gift workshop',
            copy: 'Gather friends across cities, wrap thoughtful gifts, and celebrate under winter lights.',
            action: () => onNavigate('santa'),
          };

  const waitingToSend = groups.filter((g) => g.status === 'drawn' && !g.hasSentGift).length;
  const incomingActive = groups.filter(
    (g) => g.incomingStage && g.incomingStage !== 'received',
  ).length;
  const readyUnwrap = groups.filter((g) => g.incomingStage === 'delivered').length;

  const quickStations = [
    {
      title: 'Gift Workshop',
      desc: 'Pull your cracker, discover live gifts & wrap with ribbon.',
      badge: waitingToSend > 0 ? `${waitingToSend} to wrap` : 'Play now',
      icon: Gift,
      accent: 'from-[#281c16] to-[#112031] border-[#e8be6b]/30 text-[#f4d38c]',
      page: 'santa' as AppPage,
    },
    {
      title: 'Discover Wishlist',
      desc: 'Browse curated finds & books and save in one click.',
      badge: 'New finds',
      icon: Heart,
      accent: 'from-[#241625] to-[#0f1d2e] border-[#f29aa3]/30 text-[#ffb8c0]',
      page: 'wishlist' as AppPage,
    },
    {
      title: 'Live Deliveries',
      desc: 'Follow every parcel from wrapping bench to doorstep.',
      badge: readyUnwrap > 0 ? `${readyUnwrap} ready!` : `${incomingActive} active`,
      icon: Package,
      accent: 'from-[#102536] to-[#0b1826] border-[#7ec8ff]/30 text-[#a4dcff]',
      page: 'deliveries' as AppPage,
    },
    {
      title: 'Guess & Finale',
      desc: 'Check clues, lock your guess & launch fireworks.',
      badge: 'Secret mode',
      icon: PartyPopper,
      accent: 'from-[#122b23] to-[#0b1826] border-[#7ae0a4]/30 text-[#9ff0be]',
      page: 'finale' as AppPage,
    },
  ];

  return (
    <div className="space-y-10">
      {/* Panoramic snowy village hero */}
      <section className="relative overflow-hidden rounded-3xl border border-[#e8be6b]/28 bg-[#0b1926] shadow-[0_24px_70px_rgba(2,7,14,0.6)]">
        <img
          src={VILLAGE_HERO}
          alt="A quiet snowy alpine village glowing with warm gold lights at night beneath Santa's sleigh"
          className="h-[350px] w-full object-cover sm:h-[420px]"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#07111c] via-[#07111c]/58 to-[#07111c]/18"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#07111c]/88 via-[#07111c]/38 to-transparent"
        />

        <div className="absolute inset-0 flex flex-col justify-between p-6 sm:p-10 lg:p-12">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/35 bg-[#08131f]/75 px-3.5 py-1 text-[11px] font-semibold tracking-wider text-[#f4d38c] uppercase backdrop-blur-sm">
              <Snowflake className="h-3.5 w-3.5" />
              <span>
                {daysLeft === 0 ? 'It is Christmas Day!' : `${daysLeft} days until Christmas`}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#7ae0a4]/30 bg-[#08131f]/75 px-3 py-1 text-[11px] font-medium text-[#9ff0be] backdrop-blur-sm">
              <Sparkles className="h-3 w-3" />
              <span>Anonymous Exchange</span>
            </span>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="max-w-xl"
          >
            <h1 className="font-display text-3xl font-medium text-[#f4efe6] sm:text-5xl">
              Good evening, {user.username}.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-[#d7e0e8] sm:text-base">
              {heroCta.copy}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={heroCta.action}
                className="inline-flex h-12 items-center gap-2 rounded-xl bg-[#e8be6b] px-7 text-sm font-semibold text-[#0a1520] shadow-[0_8px_28px_rgba(232,190,107,0.3)] transition-all hover:scale-[1.02] hover:bg-[#f4d38c] whitespace-nowrap"
              >
                <span>{heroCta.label}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('wishlist')}
                className="inline-flex h-12 items-center gap-2 rounded-xl border border-[#e8be6b]/35 bg-[#08131f]/70 px-5 text-sm font-medium text-[#f4efe6] backdrop-blur-sm transition-colors hover:border-[#e8be6b] hover:bg-[#13263a] whitespace-nowrap"
              >
                <Heart className="h-4 w-4 text-[#f29aa3]" />
                <span>Browse live gifts</span>
              </button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Playable Interactive Workshop Stations */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {quickStations.map((station) => {
          const Icon = station.icon;
          return (
            <motion.button
              key={station.title}
              type="button"
              whileHover={{ y: -4, scale: 1.01 }}
              whileTap={{ scale: 0.99 }}
              onClick={() => onNavigate(station.page)}
              className={`group flex flex-col justify-between rounded-2xl border bg-gradient-to-br p-5 text-left transition-shadow hover:shadow-[0_14px_34px_rgba(2,7,14,0.45)] ${station.accent}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-current/25 bg-[#08131f]/60">
                  <Icon className="h-5 w-5" />
                </div>
                <span className="rounded-full border border-current/25 bg-[#08131f]/65 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">
                  {station.badge}
                </span>
              </div>
              <div className="mt-5">
                <h2 className="font-display text-xl font-medium text-[#f4efe6]">
                  {station.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#b7c2cc]">{station.desc}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-xs font-semibold group-hover:underline">
                  <span>Open</span>
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </div>
            </motion.button>
          );
        })}
      </section>

      {/* Exchanges list */}
      <section>
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-[#e8be6b]" />
            <h2 className="font-display text-2xl font-medium text-[#f4efe6]">
              Your exchanges this winter
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('groups')}
            className="text-sm font-medium text-[#e8be6b] underline-offset-4 hover:underline whitespace-nowrap"
          >
            Create or join a group
          </button>
        </div>

        {loading ? (
          <div className="mt-6 space-y-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-20 rounded-2xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse"
              />
            ))}
          </div>
        ) : groups.length === 0 ? (
          <div className="mt-6 rounded-2xl border border-[#e8be6b]/15 bg-[#0c1a29] p-10 text-center">
            <h3 className="font-display text-xl text-[#f4efe6]">No groups yet</h3>
            <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
              Start a new exchange for your friends or family, or enter an invite code someone sent you.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('groups')}
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
            >
              Start your first group
            </button>
          </div>
        ) : (
          <div className="mt-5 grid gap-3">
            {groups.map((g) => {
              const cta = groupAction(g);
              return (
                <div
                  key={g.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-[#e8be6b]/15 bg-gradient-to-r from-[#0f2133] to-[#0b1826] p-5 transition-colors hover:border-[#e8be6b]/40 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0">
                    <h3 className="font-display text-xl font-medium text-[#f4efe6] truncate">
                      {g.name}
                    </h3>
                    <p className="mt-1 text-xs text-[#b7c2cc]">
                      <span>{statusText(g)}</span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {g.memberCount} {g.memberCount === 1 ? 'friend' : 'friends'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span className="tabular-nums">
                        {g.budget !== null ? `${g.currency}${g.budget} budget` : 'Budget open'}
                      </span>
                      {g.isOrganiser && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-[#f4d38c]">Organiser</span>
                        </>
                      )}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(cta.page, cta.groupId)}
                    className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-xl border border-[#e8be6b]/35 bg-[#12263b] px-4 text-xs font-semibold text-[#f4d38c] transition-all hover:border-[#e8be6b] hover:bg-[#e8be6b] hover:text-[#0a1520] sm:self-auto whitespace-nowrap shrink-0"
                  >
                    <span>{cta.label}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
