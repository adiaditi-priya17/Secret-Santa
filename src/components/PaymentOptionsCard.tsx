import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Building2,
  Check,
  Clock,
  CreditCard,
  Gift,
  Globe,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';

export type PaymentMethodId =
  | 'upi'
  | 'card'
  | 'netbanking'
  | 'wallet'
  | 'paylater'
  | 'global'
  | 'giftcard';

export interface PaymentOption {
  id: PaymentMethodId;
  label: string;
  sublabel: string;
  icon: typeof Smartphone;
  badge?: string;
}

export const PAYMENT_OPTIONS: PaymentOption[] = [
  { id: 'upi', label: 'UPI', sublabel: 'GPay · PhonePe · Paytm', icon: Smartphone, badge: 'Popular' },
  { id: 'card', label: 'Card', sublabel: 'Credit / Debit · RuPay', icon: CreditCard },
  { id: 'netbanking', label: 'Net Banking', sublabel: 'All major banks', icon: Building2 },
  { id: 'wallet', label: 'Wallets', sublabel: 'Amazon Pay · Paytm', icon: Wallet },
  { id: 'paylater', label: 'Pay Later', sublabel: 'Simpl · LazyPay · EMI', icon: Clock },
  { id: 'global', label: 'Express Pay', sublabel: 'PayPal · Apple · GPay', icon: Globe },
  { id: 'giftcard', label: 'Gift Card', sublabel: 'Voucher or promo code', icon: Gift },
];

const UPI_APPS = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM'];
const BANKS = ['SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak', 'Other'];
const WALLETS = ['Amazon Pay', 'Paytm Wallet', 'PhonePe Wallet', 'MobiKwik'];
const PAYLATER = ['Simpl', 'LazyPay', 'Amazon Pay Later', 'No-Cost EMI'];
const GLOBAL_PAY = ['Google Pay', 'Apple Pay', 'PayPal'];

interface PaymentOptionsCardProps {
  currency: string;
  amount: number;
  selectedId: PaymentMethodId;
  selectedLabel: string;
  onSelect: (id: PaymentMethodId, label: string) => void;
  reducedMotion?: boolean;
}

export function PaymentOptionsCard({
  currency,
  amount,
  selectedId,
  onSelect,
  reducedMotion = false,
}: PaymentOptionsCardProps) {
  const [subChoice, setSubChoice] = useState<Record<string, string>>({
    upi: 'Google Pay',
    netbanking: 'HDFC Bank',
    wallet: 'Amazon Pay',
    paylater: 'Simpl',
    global: 'Google Pay',
  });
  // Strictly UI-only demo fields — never transmitted to or stored on the backend.
  const [upiId, setUpiId] = useState('');
  const [cardName, setCardName] = useState('');
  const [cardLast4, setCardLast4] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [voucherCode, setVoucherCode] = useState('');

  const pickMethod = (opt: PaymentOption) => {
    const sub = subChoice[opt.id];
    onSelect(opt.id, sub ? `${opt.label} (${sub})` : opt.label);
  };

  const pickSub = (methodId: PaymentMethodId, baseLabel: string, value: string) => {
    setSubChoice((prev) => ({ ...prev, [methodId]: value }));
    onSelect(methodId, `${baseLabel} (${value})`);
  };

  const safeAmount = Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;

  return (
    <section
      aria-label="Payment options"
      className="space-y-4 rounded-3xl border border-[#e8be6b]/25 bg-gradient-to-b from-[#102235] to-[#091522] p-5 shadow-[0_18px_48px_rgba(2,7,14,0.42)] sm:p-6"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-[#f4efe6]">4. Payment options</h3>
          <p className="mt-0.5 text-xs text-[#9fb0c0]">
            Choose any online method for your exchange checkout.
          </p>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#7ae0a4]/35 bg-[#7ae0a4]/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-[#9ff0be] whitespace-nowrap">
          <ShieldCheck className="h-3 w-3" />
          Demo · No Charge
        </span>
      </div>

      {/* Method Grid */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {PAYMENT_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = selectedId === opt.id;
          const isWideVoucher = opt.id === 'giftcard';
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={active}
              onClick={() => pickMethod(opt)}
              className={`relative flex ${
                isWideVoucher
                  ? 'col-span-2 sm:col-span-3 flex-row items-center gap-3 px-3.5 py-2.5'
                  : 'flex-col items-start gap-1 p-3'
              } rounded-2xl border text-left transition-all ${
                active
                  ? 'border-[#e8be6b] bg-[#e8be6b]/15 shadow-[0_0_20px_rgba(232,190,107,0.16)]'
                  : 'border-[#e8be6b]/15 bg-[#08131f]/80 hover:border-[#e8be6b]/45 hover:bg-[#112436]'
              }`}
            >
              {isWideVoucher ? (
                <>
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                      active
                        ? 'border-[#e8be6b]/50 bg-[#e8be6b] text-[#0a1520]'
                        : 'border-[#e8be6b]/20 bg-[#0e1e2f] text-[#f4d38c]'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs font-semibold ${active ? 'text-[#f4d38c]' : 'text-[#f4efe6]'}`}>
                      {opt.label}
                    </p>
                    <p className="text-[10px] leading-tight text-[#8fa1b2]">{opt.sublabel}</p>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0 text-[#f4d38c]" />}
                </>
              ) : (
                <>
                  <div className="flex w-full items-center justify-between gap-1">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                        active
                          ? 'border-[#e8be6b]/50 bg-[#e8be6b] text-[#0a1520]'
                          : 'border-[#e8be6b]/20 bg-[#0e1e2f] text-[#f4d38c]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    {active ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#f4d38c]" />
                    ) : opt.badge ? (
                      <span className="rounded-full bg-[#e8be6b]/15 px-1.5 py-0.5 text-[9px] font-semibold text-[#f4d38c]">
                        {opt.badge}
                      </span>
                    ) : null}
                  </div>
                  <p className={`mt-1 text-xs font-semibold ${active ? 'text-[#f4d38c]' : 'text-[#f4efe6]'}`}>
                    {opt.label}
                  </p>
                  <p className="text-[10px] leading-tight text-[#8fa1b2]">{opt.sublabel}</p>
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Contextual sub-options panel */}
      <AnimatePresence mode="wait">
        <motion.div
          key={selectedId}
          initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: 0.18 }}
          className="rounded-2xl border border-[#e8be6b]/15 bg-[#08131f]/85 p-4"
        >
          {selectedId === 'upi' && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {UPI_APPS.map((app) => {
                  const active = subChoice.upi === app;
                  return (
                    <button
                      key={app}
                      type="button"
                      onClick={() => pickSub('upi', 'UPI', app)}
                      className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                          : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#c7d2dc] hover:border-[#e8be6b]/45'
                      }`}
                    >
                      {app}
                    </button>
                  );
                })}
              </div>
              <input
                type="text"
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="Enter UPI ID (optional, e.g. name@okaxis)"
                className="h-9 w-full rounded-xl border border-[#e8be6b]/18 bg-[#0c1a29] px-3 text-xs text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
              />
            </div>
          )}

          {selectedId === 'card' && (
            <div className="space-y-2.5">
              <p className="text-[11px] text-[#9fb0c0]">
                Preview only — never saved or sent to the server.
              </p>
              <input
                type="text"
                value={cardName}
                onChange={(e) => setCardName(e.target.value)}
                placeholder="Cardholder name (demo)"
                className="h-9 w-full rounded-xl border border-[#e8be6b]/18 bg-[#0c1a29] px-3 text-xs text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={cardLast4}
                  onChange={(e) => setCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Last 4 digits (e.g. 4242)"
                  className="h-9 w-full rounded-xl border border-[#e8be6b]/18 bg-[#0c1a29] px-3 font-mono text-xs text-[#f4efe6] placeholder:font-sans placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
                />
                <input
                  type="text"
                  maxLength={5}
                  value={cardExpiry}
                  onChange={(e) => setCardExpiry(e.target.value.slice(0, 5))}
                  placeholder="MM/YY"
                  className="h-9 w-full rounded-xl border border-[#e8be6b]/18 bg-[#0c1a29] px-3 font-mono text-xs text-[#f4efe6] placeholder:font-sans placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
                />
              </div>
            </div>
          )}

          {selectedId === 'netbanking' && (
            <div className="flex flex-wrap gap-1.5">
              {BANKS.map((bank) => {
                const active = subChoice.netbanking === bank;
                return (
                  <button
                    key={bank}
                    type="button"
                    onClick={() => pickSub('netbanking', 'Net Banking', bank)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                        : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#c7d2dc] hover:border-[#e8be6b]/45'
                    }`}
                  >
                    {bank}
                  </button>
                );
              })}
            </div>
          )}

          {selectedId === 'wallet' && (
            <div className="flex flex-wrap gap-1.5">
              {WALLETS.map((w) => {
                const active = subChoice.wallet === w;
                return (
                  <button
                    key={w}
                    type="button"
                    onClick={() => pickSub('wallet', 'Wallet', w)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                        : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#c7d2dc] hover:border-[#e8be6b]/45'
                    }`}
                  >
                    {w}
                  </button>
                );
              })}
            </div>
          )}

          {selectedId === 'paylater' && (
            <div className="flex flex-wrap gap-1.5">
              {PAYLATER.map((p) => {
                const active = subChoice.paylater === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => pickSub('paylater', 'Pay Later', p)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                        : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#c7d2dc] hover:border-[#e8be6b]/45'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          )}

          {selectedId === 'global' && (
            <div className="flex flex-wrap gap-1.5">
              {GLOBAL_PAY.map((g) => {
                const active = subChoice.global === g;
                return (
                  <button
                    key={g}
                    type="button"
                    onClick={() => pickSub('global', 'Express Pay', g)}
                    className={`rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[#e8be6b] bg-[#e8be6b]/18 text-[#f4d38c]'
                        : 'border-[#e8be6b]/15 bg-[#0c1a29] text-[#c7d2dc] hover:border-[#e8be6b]/45'
                    }`}
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          )}

          {selectedId === 'giftcard' && (
            <div className="space-y-2">
              <input
                type="text"
                maxLength={24}
                value={voucherCode}
                onChange={(e) => {
                  const clean = e.target.value.toUpperCase();
                  setVoucherCode(clean);
                  onSelect('giftcard', clean ? `Gift Card (${clean.slice(0, 12)})` : 'Gift Card');
                }}
                placeholder="Enter voucher code (e.g. WINTER2026)"
                className="h-9 w-full rounded-xl border border-[#e8be6b]/18 bg-[#0c1a29] px-3 font-mono text-xs tracking-wider text-[#f4efe6] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#6f8294] focus:border-[#e8be6b] focus:outline-none"
              />
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {/* Summary footer */}
      <div className="flex items-center justify-between border-t border-[#e8be6b]/12 pt-3 text-xs">
        <span className="text-[#9fb0c0]">Estimated total (simulated)</span>
        <span className="font-display text-lg font-semibold tabular-nums text-[#f4d38c]">
          {currency}
          {safeAmount}
        </span>
      </div>
    </section>
  );
}
