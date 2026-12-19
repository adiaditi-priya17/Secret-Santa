import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Gift,
  HelpCircle,
  Home,
  MapPin,
  Package,
  PackageCheck,
  Snowflake,
  Sparkles,
  Truck,
  XCircle,
} from 'lucide-react';
import {
  DELIVERY_STAGES,
  type DeliveryStage,
  type OrderView,
} from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { atmosphereAudio } from '../lib/atmosphere.ts';
import { GiftBoxVisual } from '../components/GiftBoxVisual.tsx';
import {
  DeliveryStagePopup,
  formatDeliveryDate,
  type DeliveryPopupKind,
} from '../components/DeliveryStagePopup.tsx';
import type { AppPage } from '../components/AppShell.tsx';

const STAGE_UI: Record<
  DeliveryStage,
  {
    shortLabel: string;
    fullTitle: string;
    location: string;
    description: string;
    badgeClass: string;
    icon: typeof Package;
  }
> = {
  placed: {
    shortLabel: 'Order Placed',
    fullTitle: 'Order placed at the workshop',
    location: 'North Pole Order Desk',
    description: 'Your Secret Santa picked a thoughtful gift and registered this parcel.',
    badgeClass: 'border-[#9fb0c0]/35 bg-[#9fb0c0]/12 text-[#d8dfe6]',
    icon: Package,
  },
  wrapped: {
    shortLabel: 'Wrapped',
    fullTitle: 'Gift wrapped & ribbon sealed',
    location: 'Elf Wrapping Station',
    description: 'Packed in festive paper, sealed tight, and stamped with your delivery ETA.',
    badgeClass: 'border-[#e8be6b]/40 bg-[#e8be6b]/15 text-[#f4d38c]',
    icon: Gift,
  },
  on_sleigh: {
    shortLabel: 'On the Sleigh',
    fullTitle: 'Departed on Santa’s sleigh',
    location: 'Starlight Sky Corridor',
    description: 'Gliding across snowy rooftops — time to guess what gift is inside!',
    badgeClass: 'border-[#7ec8ff]/40 bg-[#7ec8ff]/15 text-[#a4dcff]',
    icon: Truck,
  },
  delivered: {
    shortLabel: 'Delivered',
    fullTitle: 'Delivered to the doorstep',
    location: 'Destination Doorstep',
    description: 'Touched down safely! Lock in your Secret Santa guess before unwrapping.',
    badgeClass: 'border-[#f4b860]/45 bg-[#f4b860]/15 text-[#ffd28f]',
    icon: Home,
  },
  received: {
    shortLabel: 'Received',
    fullTitle: 'Received & unwrapped',
    location: 'Opened by Recipient',
    description: 'Parcel opened — check whether your Secret Santa guess was right or not!',
    badgeClass: 'border-[#7ae0a4]/40 bg-[#7ae0a4]/12 text-[#9ff0be]',
    icon: PackageCheck,
  },
};

function popupKindForStage(stage: DeliveryStage): DeliveryPopupKind | null {
  switch (stage) {
    case 'wrapped':
      return 'wrapped_eta';
    case 'on_sleigh':
      return 'sleigh_expectation';
    case 'delivered':
      return 'delivered_guess';
    case 'received':
      return 'received_verdict';
    default:
      return null;
  }
}

function nextActionLabel(stage: DeliveryStage, tab: 'sending' | 'receiving'): string | null {
  if (tab === 'receiving') {
    switch (stage) {
      case 'placed':
        return 'Track: Wrap & see ETA';
      case 'wrapped':
        return 'Track: Put on sleigh';
      case 'on_sleigh':
        return 'Track: Mark delivered';
      case 'delivered':
        return 'Mark received & check guess';
      default:
        return null;
    }
  }
  switch (stage) {
    case 'placed':
      return 'Mark as wrapped';
    case 'wrapped':
      return 'Put on the sleigh';
    case 'on_sleigh':
      return 'Mark as delivered';
    default:
      return null;
  }
}

function formatMilestoneTime(order: OrderView, stage: DeliveryStage, reached: boolean): string {
  const raw = order.stageTimestamps?.[stage];
  if (raw) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    }
  }
  if (!reached) return 'Pending';
  if (stage === 'placed') {
    const d = new Date(order.createdAt);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
  }
  const d = new Date(order.updatedAt);
  if (!Number.isNaN(d.getTime())) {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return 'Completed';
}

function formatCompactDate(order: OrderView, stage: DeliveryStage, reached: boolean): string {
  const raw = order.stageTimestamps?.[stage] ?? (stage === 'placed' ? order.createdAt : undefined);
  if (raw) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }
  }
  return reached ? 'Done' : 'Upcoming';
}

interface DeliveriesPageProps {
  onNavigate: (page: AppPage, groupId?: string) => void;
  onGroupsChanged: () => Promise<void>;
  reducedMotion: boolean;
}

export function DeliveriesPage({
  onNavigate,
  onGroupsChanged,
  reducedMotion,
}: DeliveriesPageProps) {
  const [tab, setTab] = useState<'sending' | 'receiving'>('receiving');
  const [sending, setSending] = useState<OrderView[]>([]);
  const [receiving, setReceiving] = useState<OrderView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [expandedLogs, setExpandedLogs] = useState<Record<string, boolean>>({});

  // Dynamic transition pop-up state
  const [popupOrderId, setPopupOrderId] = useState<string | null>(null);
  const [popupKind, setPopupKind] = useState<DeliveryPopupKind | null>(null);
  const [boxOpened, setBoxOpened] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getDeliveries();
      setSending(data.sending);
      setReceiving(data.receiving);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load deliveries.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const replaceOrder = (updated: OrderView) => {
    if (updated.direction === 'sending') {
      setSending((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    } else {
      setReceiving((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    }
  };

  const openPopup = (order: OrderView, kind: DeliveryPopupKind, animateUnwrap = false) => {
    setPopupOrderId(order.id);
    setPopupKind(kind);
    if (kind === 'received_verdict') {
      if (animateUnwrap) {
        setBoxOpened(false);
        window.setTimeout(
          () => {
            setBoxOpened(true);
            atmosphereAudio.playUnwrap();
          },
          reducedMotion ? 40 : 320,
        );
      } else {
        setBoxOpened(true);
      }
    } else {
      setBoxOpened(false);
    }
  };

  const closePopup = () => {
    setPopupOrderId(null);
    setPopupKind(null);
  };

  const handleAdvance = async (order: OrderView) => {
    setBusyId(order.id);
    setError(null);
    try {
      const updated = await api.advanceDelivery(order.id);
      replaceOrder(updated);
      await onGroupsChanged();
      const nextPopup = popupKindForStage(updated.stage);
      if (nextPopup) {
        openPopup(updated, nextPopup, updated.stage === 'received');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update parcel status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleAcknowledge = async (order: OrderView) => {
    setBusyId(order.id);
    setError(null);
    try {
      const updated = await api.receiveDelivery(order.id);
      replaceOrder(updated);
      await onGroupsChanged();
      openPopup(updated, 'received_verdict', true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not mark that parcel received.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveExpectation = async (orderId: string, category: string, note: string) => {
    const updated = await api.saveDeliveryExpectation(orderId, { category, note });
    replaceOrder(updated);
  };

  const handleSaveSantaGuess = async (orderId: string, alias: string) => {
    const updated = await api.saveDeliverySantaGuess(orderId, alias);
    replaceOrder(updated);
  };

  const handleCopyCode = async (parcelCode: string, orderId: string) => {
    try {
      await navigator.clipboard.writeText(parcelCode);
      setCopiedId(orderId);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable; fail silently.
    }
  };

  const toggleLog = (orderId: string) => {
    setExpandedLogs((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const list = tab === 'sending' ? sending : receiving;
  const popupOrder = [...sending, ...receiving].find((o) => o.id === popupOrderId) ?? null;

  const inTransitCount = list.filter(
    (o) => o.stage === 'placed' || o.stage === 'wrapped' || o.stage === 'on_sleigh',
  ).length;
  const deliveredCount = list.filter((o) => o.stage === 'delivered').length;
  const receivedCount = list.filter((o) => o.stage === 'received').length;

  return (
    <div className="space-y-8">
      {/* Page Header + Tabs */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/25 bg-[#e8be6b]/10 px-3 py-1 text-[11px] font-semibold tracking-wider text-[#f4d38c] uppercase">
            <Snowflake className="h-3 w-3" />
            <span>North Pole Express · Live Tracking</span>
          </div>
          <h1 className="mt-2.5 font-display text-3xl font-medium text-[#f4efe6] sm:text-4xl">
            Deliveries
          </h1>
          <p className="mt-1.5 text-sm text-[#b7c2cc]">
            Follow every parcel from the workshop bench to the snowy doorstep.
          </p>
        </div>

        {/* Segmented tab control */}
        <div
          role="tablist"
          className="flex items-center gap-1 rounded-xl border border-[#e8be6b]/20 bg-[#0b1825] p-1"
        >
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'sending'}
            onClick={() => setTab('sending')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'sending'
                ? 'bg-[#173047] text-[#f4d38c] shadow-sm'
                : 'text-[#b7c2cc] hover:text-[#f4efe6]'
            }`}
          >
            Gifts I send ({sending.length})
          </button>
          <button
            role="tab"
            type="button"
            aria-selected={tab === 'receiving'}
            onClick={() => setTab('receiving')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              tab === 'receiving'
                ? 'bg-[#173047] text-[#f4d38c] shadow-sm'
                : 'text-[#b7c2cc] hover:text-[#f4efe6]'
            }`}
          >
            Gifts I receive ({receiving.length})
          </button>
        </div>
      </div>

      {/* Live Shipment Summary Cards */}
      {!loading && list.length > 0 && (
        <div className="grid grid-cols-3 gap-3 sm:gap-4">
          <div className="rounded-2xl border border-[#7ec8ff]/20 bg-gradient-to-br from-[#0e2235] to-[#0a1826] p-4 sm:p-5">
            <div className="flex items-center gap-2 text-xs text-[#9fd7ff]">
              <Truck className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium">On the move</span>
            </div>
            <p className="mt-2 font-display text-2xl font-semibold text-[#f4efe6] sm:text-3xl">
              {inTransitCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#f4b860]/20 bg-gradient-to-br from-[#1f1f2b] to-[#0b1825] p-4 sm:p-5">
            <div className="flex items-center gap-2 text-xs text-[#ffd28f]">
              <Home className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium">At doorstep</span>
            </div>
            <p className="mt-2 font-display text-2xl font-semibold text-[#f4efe6] sm:text-3xl">
              {deliveredCount}
            </p>
          </div>
          <div className="rounded-2xl border border-[#7ae0a4]/20 bg-gradient-to-br from-[#0e2620] to-[#091820] p-4 sm:p-5">
            <div className="flex items-center gap-2 text-xs text-[#9ff0be]">
              <PackageCheck className="h-4 w-4 shrink-0" />
              <span className="truncate font-medium">Received</span>
            </div>
            <p className="mt-2 font-display text-2xl font-semibold text-[#f4efe6] sm:text-3xl">
              {receivedCount}
            </p>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#c83e4d]/45 bg-[#c83e4d]/12 px-5 py-3.5 text-sm text-[#f7b5bc]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-5">
          {[1, 2].map((n) => (
            <div
              key={n}
              className="h-64 rounded-3xl border border-[#e8be6b]/12 bg-[#0c1a29] animate-pulse"
            />
          ))}
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-3xl border border-[#e8be6b]/18 bg-gradient-to-b from-[#0e1f31] to-[#091521] px-6 py-16 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-[#e8be6b]/25 bg-[#112438] text-[#f4d38c]">
            <Package className="h-7 w-7" />
          </div>
          <h2 className="mt-4 font-display text-2xl text-[#f4efe6]">
            {tab === 'sending' ? 'No gifts sent yet' : 'No parcels on the way yet'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-[#b7c2cc]">
            {tab === 'sending'
              ? 'Once you wrap and launch a gift in the workshop, it will appear right here.'
              : 'As soon as your Secret Santa places their gift on the sleigh, you can track every mile here.'}
          </p>
          {tab === 'sending' && (
            <button
              type="button"
              onClick={() => onNavigate('santa')}
              className="mt-6 inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] hover:bg-[#f4d38c]"
            >
              Visit gift workshop
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {list.map((order) => {
            const stageIdx = DELIVERY_STAGES.indexOf(order.stage);
            const progressPct = (stageIdx / (DELIVERY_STAGES.length - 1)) * 100;
            const currentMeta = STAGE_UI[order.stage];
            const CurrentIcon = currentMeta.icon;
            const eta = formatDeliveryDate(order.expectedDeliveryDate);
            const actionLabel = nextActionLabel(order.stage, tab);
            const logOpen = Boolean(expandedLogs[order.id]);

            return (
              <motion.article
                key={order.id}
                layout
                initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35 }}
                className="overflow-hidden rounded-3xl border border-[#e8be6b]/22 bg-gradient-to-b from-[#102235] via-[#0c1a29] to-[#091420] shadow-[0_18px_50px_rgba(2,7,14,0.45)] transition-colors hover:border-[#e8be6b]/38"
              >
                {/* Top Order Strip (Flipkart / Amazon style) */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8be6b]/12 bg-[#08131f]/75 px-5 py-3.5 sm:px-7">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#f4efe6]">
                      <Truck className="h-3.5 w-3.5 text-[#e8be6b]" />
                      {order.groupName}
                    </span>
                    <span className="text-[#6f8294]" aria-hidden="true">
                      |
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyCode(order.parcelCode, order.id)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#e8be6b]/18 bg-[#0e1e2e] px-2 py-0.5 font-mono text-[11px] text-[#d8dfe6] transition-colors hover:border-[#e8be6b]/45"
                      title="Copy tracking ID"
                    >
                      <span>{order.parcelCode}</span>
                      {copiedId === order.id ? (
                        <Check className="h-3 w-3 text-[#7ae0a4]" />
                      ) : (
                        <Copy className="h-3 w-3 text-[#9fb0c0]" />
                      )}
                    </button>
                    <span className="text-[#9fb0c0]">
                      {tab === 'sending' ? 'To Secret Recipient' : 'From Your Secret Santa'}
                    </span>
                  </div>

                  {/* Dynamic Status Badge */}
                  <div className="flex items-center gap-2.5">
                    {order.stage !== 'received' && order.stage !== 'delivered' && (
                      <span className="hidden sm:inline-flex items-center gap-1.5 text-xs text-[#b7c2cc]">
                        <CalendarClock className="h-3.5 w-3.5 text-[#e8be6b]" />
                        ETA: <strong className="font-semibold text-[#f4efe6]">{eta.shortLabel}</strong>
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${currentMeta.badgeClass}`}
                    >
                      {order.stage !== 'received' && (
                        <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                      )}
                      <CurrentIcon className="h-3 w-3" />
                      {currentMeta.shortLabel}
                    </span>
                  </div>
                </div>

                {/* Main Card Body */}
                <div className="p-5 sm:p-7">
                  <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex items-start gap-4 sm:gap-5">
                      {/* Animated Gift Stage Bay */}
                      <div className="relative flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border border-[#e8be6b]/20 bg-gradient-to-br from-[#162f48] to-[#08131f] shadow-inner">
                        <motion.div
                          animate={
                            reducedMotion || order.stage === 'received'
                              ? {}
                              : { y: [0, -3, 0] }
                          }
                          transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
                        >
                          <GiftBoxVisual
                            boxStyle={order.boxStyle}
                            ribbonStyle={order.ribbonStyle}
                            size="sm"
                            state={order.stage === 'received' ? 'open' : 'wrapped'}
                          />
                        </motion.div>
                      </div>

                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#e8be6b]">
                          {currentMeta.fullTitle}
                        </p>
                        <h2 className="mt-1 font-display text-2xl font-medium text-[#f4efe6] sm:text-[28px]">
                          {order.giftName ? order.giftName : 'Wrapped mystery parcel'}
                        </h2>
                        <p className="mt-1 max-w-xl text-xs leading-relaxed text-[#b7c2cc] sm:text-sm">
                          {order.note
                            ? `“${order.note}”`
                            : currentMeta.description}
                        </p>

                        {/* Interactive Status Chips for Saved Pop-up Entries */}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {order.stage !== 'received' && (
                            <button
                              type="button"
                              onClick={() => openPopup(order, 'wrapped_eta')}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/22 bg-[#0d1d2f] px-3 py-1 text-[11px] font-medium text-[#e5dcc8] transition-colors hover:border-[#e8be6b]/55"
                            >
                              <CalendarClock className="h-3 w-3 text-[#e8be6b]" />
                              <span>ETA: {eta.shortLabel}</span>
                            </button>
                          )}

                          {tab === 'receiving' && (order.expectedGiftCategory || order.expectedGiftGuess) && (
                            <button
                              type="button"
                              onClick={() => openPopup(order, 'sleigh_expectation')}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#7ec8ff]/28 bg-[#7ec8ff]/10 px-3 py-1 text-[11px] font-medium text-[#a4dcff] transition-colors hover:border-[#7ec8ff]/60"
                            >
                              <Gift className="h-3 w-3" />
                              <span className="max-w-[180px] truncate">
                                Expecting: {order.expectedGiftGuess || order.expectedGiftCategory}
                              </span>
                            </button>
                          )}

                          {tab === 'receiving' && order.santaGuessAlias && order.stage !== 'received' && (
                            <button
                              type="button"
                              onClick={() => openPopup(order, 'delivered_guess')}
                              className="inline-flex items-center gap-1.5 rounded-full border border-[#e8be6b]/30 bg-[#e8be6b]/12 px-3 py-1 text-[11px] font-medium text-[#f4d38c] transition-colors hover:border-[#e8be6b]"
                            >
                              <HelpCircle className="h-3 w-3" />
                              <span>
                                Santa guess: <span className="font-mono">{order.santaGuessAlias}</span>
                              </span>
                            </button>
                          )}

                          {/* Verdict-ONLY badge when received */}
                          {tab === 'receiving' && order.stage === 'received' && order.santaGuessCorrect !== null && (
                            <button
                              type="button"
                              onClick={() => openPopup(order, 'received_verdict', false)}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                                order.santaGuessCorrect
                                  ? 'border-[#7ae0a4]/40 bg-[#7ae0a4]/12 text-[#9ff0be] hover:border-[#7ae0a4]'
                                  : 'border-[#f29aa3]/40 bg-[#f29aa3]/12 text-[#ffb8c0] hover:border-[#f29aa3]'
                              }`}
                            >
                              {order.santaGuessCorrect ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <XCircle className="h-3 w-3" />
                              )}
                              <span>
                                Guess {order.santaGuessAlias}: {order.santaGuessCorrect ? 'Correct!' : 'Not Correct'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Primary CTA Column */}
                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      {actionLabel && order.stage !== 'delivered' && (
                        <button
                          type="button"
                          disabled={busyId === order.id}
                          onClick={() => handleAdvance(order)}
                          className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-xs font-semibold text-[#0a1520] shadow-[0_6px_22px_rgba(232,190,107,0.22)] transition-all hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
                        >
                          <Sparkles className="h-3.5 w-3.5" />
                          <span>{busyId === order.id ? 'Updating…' : actionLabel}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}

                      {tab === 'receiving' && order.stage === 'delivered' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openPopup(order, 'delivered_guess')}
                            className="h-11 rounded-xl border border-[#e8be6b]/30 px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 whitespace-nowrap"
                          >
                            {order.santaGuessAlias ? 'Edit Santa guess' : 'Guess your Santa'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === order.id}
                            onClick={() => handleAcknowledge(order)}
                            className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#e8be6b] px-5 text-xs font-semibold text-[#0a1520] shadow-[0_6px_22px_rgba(232,190,107,0.25)] hover:bg-[#f4d38c] disabled:opacity-60 whitespace-nowrap"
                          >
                            <PackageCheck className="h-4 w-4" />
                            <span>{busyId === order.id ? 'Opening…' : actionLabel}</span>
                          </button>
                        </>
                      )}

                      {tab === 'receiving' && order.stage === 'received' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openPopup(order, 'received_verdict', false)}
                            className="h-10 rounded-xl border border-[#e8be6b]/30 px-4 text-xs font-semibold text-[#f4d38c] hover:border-[#e8be6b] hover:bg-[#e8be6b]/10 whitespace-nowrap"
                          >
                            {order.santaGuessAlias ? 'See guess result' : 'Guess & check'}
                          </button>
                          <button
                            type="button"
                            onClick={() => onNavigate('finale', order.groupId)}
                            className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#e8be6b] px-4 text-xs font-semibold text-[#0a1520] hover:bg-[#f4d38c] whitespace-nowrap"
                          >
                            <span>Finale</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Flipkart / Amazon-Style Dynamic Horizontal Progress Track */}
                  <div className="mt-8 rounded-2xl border border-[#e8be6b]/14 bg-[#08131f]/70 px-4 pb-6 pt-9 sm:px-7">
                    <div className="relative">
                      {/* Background rail (desktop) */}
                      <div
                        aria-hidden="true"
                        className="hidden sm:block absolute left-[10%] right-[10%] top-[18px] h-1.5 rounded-full bg-[#15283d]"
                      />
                      {/* Animated filled rail (desktop) */}
                      <div
                        aria-hidden="true"
                        className="hidden sm:block absolute left-[10%] right-[10%] top-[18px] h-1.5 overflow-hidden rounded-full"
                      >
                        <motion.div
                          initial={false}
                          animate={{ width: `${progressPct}%` }}
                          transition={
                            reducedMotion
                              ? { duration: 0 }
                              : { type: 'spring', stiffness: 120, damping: 20 }
                          }
                          className="h-full rounded-full bg-gradient-to-r from-[#d8a74a] via-[#f4d38c] to-[#7ae0a4]"
                        />
                      </div>

                      {/* Moving live courier badge above rail (desktop) */}
                      <motion.div
                        aria-hidden="true"
                        initial={false}
                        animate={{ left: `${10 + progressPct * 0.8}%` }}
                        transition={
                          reducedMotion
                            ? { duration: 0 }
                            : { type: 'spring', stiffness: 120, damping: 20 }
                        }
                        className="hidden sm:flex absolute -top-7 -translate-x-1/2 items-center gap-1 rounded-full border border-[#e8be6b]/45 bg-[#12263b] px-2.5 py-0.5 text-[10px] font-semibold text-[#f4d38c] shadow-md whitespace-nowrap"
                      >
                        <span>
                          {order.stage === 'received'
                            ? '🎉 Done'
                            : order.stage === 'delivered'
                              ? '🏠 Landed'
                              : order.stage === 'on_sleigh'
                                ? '🛷 In transit'
                                : order.stage === 'wrapped'
                                  ? '🎀 Wrapped'
                                  : '📦 Placed'}
                        </span>
                      </motion.div>

                      {/* 5 Interactive Milestone Nodes */}
                      <ol
                        aria-label="Live delivery status"
                        className="relative grid grid-cols-1 gap-4 sm:grid-cols-5 sm:gap-2"
                      >
                        {DELIVERY_STAGES.map((st, idx) => {
                          const done = idx <= stageIdx;
                          const isCurrent = idx === stageIdx;
                          const meta = STAGE_UI[st];
                          const Icon = meta.icon;
                          const stagePopup = popupKindForStage(st);
                          const clickable = done && stagePopup !== null;

                          return (
                            <li
                              key={st}
                              className="flex items-center gap-3 sm:flex-col sm:items-center sm:text-center"
                            >
                              <button
                                type="button"
                                disabled={!clickable}
                                onClick={() => {
                                  if (clickable && stagePopup) {
                                    openPopup(order, stagePopup, false);
                                  }
                                }}
                                title={clickable ? `Open ${meta.shortLabel} card` : meta.shortLabel}
                                className={`group relative z-10 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-2 transition-all ${
                                  isCurrent
                                    ? 'border-[#f4d38c] bg-[#e8be6b] text-[#0a1520] shadow-[0_0_0_6px_rgba(232,190,107,0.18)]'
                                    : done
                                      ? 'border-[#e8be6b] bg-[#163049] text-[#f4d38c] hover:scale-105 hover:bg-[#e8be6b] hover:text-[#0a1520]'
                                      : 'border-[#253a50] bg-[#0b1826] text-[#607385]'
                                } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
                              >
                                {done && !isCurrent ? (
                                  <Check className="h-4 w-4" />
                                ) : (
                                  <Icon className="h-4 w-4" />
                                )}
                              </button>

                              <div className="min-w-0 sm:mt-1">
                                <p
                                  className={`text-xs font-semibold ${
                                    isCurrent
                                      ? 'text-[#f4d38c]'
                                      : done
                                        ? 'text-[#f4efe6]'
                                        : 'text-[#718496]'
                                  }`}
                                >
                                  {meta.shortLabel}
                                </p>
                                <p className="mt-0.5 text-[11px] text-[#8fa1b2]">
                                  {formatCompactDate(order, st, done)}
                                </p>
                                {clickable && (
                                  <button
                                    type="button"
                                    onClick={() => openPopup(order, stagePopup, false)}
                                    className="mt-0.5 hidden sm:inline-block text-[10px] font-medium text-[#e8be6b]/85 underline-offset-2 hover:text-[#f4d38c] hover:underline"
                                  >
                                    {st === 'wrapped'
                                      ? 'View ETA'
                                      : st === 'on_sleigh'
                                        ? 'Gift guess'
                                        : st === 'delivered'
                                          ? 'Santa guess'
                                          : 'Verdict'}
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  </div>

                  {/* Expandable Live Tracking Log (Amazon/Flipkart "See all updates") */}
                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => toggleLog(order.id)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#c7d2dc] transition-colors hover:text-[#f4d38c]"
                    >
                      <span>{logOpen ? 'Hide tracking updates' : 'See all tracking updates'}</span>
                      {logOpen ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>

                    <AnimatePresence initial={false}>
                      {logOpen && (
                        <motion.div
                          initial={reducedMotion ? { opacity: 1 } : { height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={reducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                          transition={{ duration: 0.25 }}
                          className="overflow-hidden"
                        >
                          <ol className="mt-4 space-y-4 border-l-2 border-[#e8be6b]/25 pl-5">
                            {[...DELIVERY_STAGES]
                              .reverse()
                              .map((st) => {
                                const idx = DELIVERY_STAGES.indexOf(st);
                                const reached = idx <= stageIdx;
                                const isCurrent = idx === stageIdx;
                                const meta = STAGE_UI[st];
                                const popup = popupKindForStage(st);

                                return (
                                  <li key={st} className="relative">
                                    <span
                                      aria-hidden="true"
                                      className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full border-2 ${
                                        isCurrent
                                          ? 'border-[#f4d38c] bg-[#e8be6b] shadow-[0_0_0_4px_rgba(232,190,107,0.2)]'
                                          : reached
                                            ? 'border-[#e8be6b] bg-[#0c1a29]'
                                            : 'border-[#2b4056] bg-[#08131f]'
                                      }`}
                                    />
                                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                                      <p
                                        className={`text-sm font-semibold ${
                                          isCurrent
                                            ? 'text-[#f4d38c]'
                                            : reached
                                              ? 'text-[#f4efe6]'
                                              : 'text-[#6c7f91]'
                                        }`}
                                      >
                                        {meta.fullTitle}
                                      </p>
                                      <span className="font-mono text-[11px] text-[#8fa1b2]">
                                        {formatMilestoneTime(order, st, reached)}
                                      </span>
                                    </div>
                                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[#9fb0c0]">
                                      <MapPin className="h-3 w-3 shrink-0 text-[#e8be6b]/70" />
                                      <span>{meta.location}</span>
                                    </p>
                                    <p
                                      className={`mt-1 text-xs ${
                                        reached ? 'text-[#b7c2cc]' : 'text-[#5d7082]'
                                      }`}
                                    >
                                      {meta.description}
                                    </p>
                                    {reached && popup && (
                                      <button
                                        type="button"
                                        onClick={() => openPopup(order, popup, false)}
                                        className="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#e8be6b] hover:underline"
                                      >
                                        <Sparkles className="h-3 w-3" />
                                        <span>Open stage pop-up card</span>
                                      </button>
                                    )}
                                  </li>
                                );
                              })}
                          </ol>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>
              </motion.article>
            );
          })}
        </div>
      )}

      {/* Stage-Transition Fun Pop-Up Cards */}
      <DeliveryStagePopup
        order={popupOrder}
        kind={popupKind}
        boxOpened={boxOpened}
        reducedMotion={reducedMotion}
        onClose={closePopup}
        onSaveExpectation={handleSaveExpectation}
        onSaveSantaGuess={handleSaveSantaGuess}
        onNavigateFinale={(groupId) => onNavigate('finale', groupId)}
      />
    </div>
  );
}
