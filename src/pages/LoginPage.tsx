import { useEffect, useRef, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { UserProfileView } from '../../shared/types.ts';
import { api, ApiError } from '../lib/api.ts';
import { SleighSilhouette } from '../components/SleighSilhouette.tsx';
import { SoundControl } from '../components/SoundControl.tsx';
import type { SoundscapeId } from '../lib/atmosphere.ts';

const WORKSHOP_IMAGE = '/src/assets/images/login_workshop_doors_1797527079286.jpg';

interface LoginPageProps {
  onAuthenticated: (token: string, user: UserProfileView) => void;
  onDoorsOpening: () => void;
  pendingInviteCode: string | null;
  muted: boolean;
  onToggleMute: () => void;
  soundscape: SoundscapeId;
  onSelectSoundscape: (id: SoundscapeId) => void;
  volume: number;
  onChangeVolume: (v: number) => void;
  reducedMotion: boolean;
  onToggleReducedMotion: () => void;
}

export function LoginPage({
  onAuthenticated,
  onDoorsOpening,
  pendingInviteCode,
  muted,
  onToggleMute,
  soundscape,
  onSelectSoundscape,
  volume,
  onChangeVolume,
  reducedMotion,
  onToggleReducedMotion,
}: LoginPageProps) {
  const [step, setStep] = useState<'phone' | 'code' | 'setup'>('phone');
  const [previewSetupRequired, setPreviewSetupRequired] = useState(false);
  const [phone, setPhone] = useState('');
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [previewCode, setPreviewCode] = useState<string | null>(null);
  const [setupCode, setSetupCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const digitRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    let active = true;
    api
      .authStatus()
      .then((res) => {
        if (active && res.previewSetupRequired) {
          setPreviewSetupRequired(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const enterWorkshop = (token: string, user: UserProfileView) => {
    setDoorsOpen(true);
    onDoorsOpening();
    window.setTimeout(
      () => {
        onAuthenticated(token, user);
      },
      reducedMotion ? 160 : 1250,
    );
  };

  const handleRequestCode = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.requestOtp(phone);
      setChallengeId(res.challengeId ?? null);
      setPreviewCode(res.previewCode ?? null);
      setDigits(['', '', '', '', '', '']);
      setNotice(res.message);
      setStep('code');
      window.setTimeout(() => digitRefs.current[0]?.focus(), 60);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please check your phone number.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerify = async (e?: FormEvent, explicitCode?: string) => {
    e?.preventDefault();
    const code = (explicitCode ?? digits.join('')).trim();
    if (code.length !== 6) {
      setError('Please enter all 6 digits.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyOtp(phone, code, challengeId);
      enterWorkshop(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That code didn't match.");
      setBusy(false);
    }
  };

  const handleClaimPreview = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await api.claimPreview(phone, setupCode);
      enterWorkshop(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Please enter a valid phone and 6-digit code.');
      setBusy(false);
    }
  };

  const updateDigit = (index: number, value: string) => {
    const clean = value.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }
    const next = [...digits];
    if (clean.length > 1) {
      for (let i = 0; i < clean.length && index + i < 6; i += 1) {
        next[index + i] = clean[i];
      }
      setDigits(next);
      const focusIdx = Math.min(5, index + clean.length);
      digitRefs.current[focusIdx]?.focus();
      return;
    }
    next[index] = clean[0];
    setDigits(next);
    if (index < 5) {
      digitRefs.current[index + 1]?.focus();
    }
  };

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-[#060f19]">
      {/* Warm golden interior glow revealed as the workshop doors swing open */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 54%, #f7d996 0%, #c88d3a 28%, #2a1d11 64%, #07111c 100%)',
        }}
      />

      {/* Split 3D workshop doors */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex"
        style={{ perspective: '1600px' }}
      >
        {/* Left door leaf */}
        <motion.div
          animate={doorsOpen && !reducedMotion ? { rotateY: -102, opacity: 0.92 } : { rotateY: 0, opacity: 1 }}
          transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
          style={{
            transformOrigin: '0% 50%',
            backfaceVisibility: 'hidden',
            backgroundImage: `url(${WORKSHOP_IMAGE})`,
            backgroundSize: '200% 100%',
            backgroundPosition: '0% 50%',
          }}
          className="relative h-full w-1/2 overflow-hidden border-r border-[#e8be6b]/25 shadow-[inset_-24px_0_48px_rgba(0,0,0,0.55)]"
        >
          <div className="absolute inset-0 bg-gradient-to-b from-[#07111c]/55 via-[#07111c]/28 to-[#050c14]/72" />
        </motion.div>

        {/* Right door leaf */}
        <motion.div
          animate={doorsOpen && !reducedMotion ? { rotateY: 102, opacity: 0.92 } : { rotateY: 0, opacity: 1 }}
          transition={{ duration: 1.15, ease: [0.22, 1, 0.36, 1] }}
          style={{
            transformOrigin: '100% 50%',
            backfaceVisibility: 'hidden',
            backgroundImage: `url(${WORKSHOP_IMAGE})`,
            backgroundSize: '200% 100%',
            backgroundPosition: '100% 50%',
          }}
          className="relative h-full w-1/2 overflow-hidden border-l border-[#e8be6b]/25 shadow-[inset_24px_0_48px_rgba(0,0,0,0.55)]"
        >
          <div className="absolute inset-0 bg-gradient-to-b from-[#07111c]/55 via-[#07111c]/28 to-[#050c14]/72" />
        </motion.div>
      </div>

      {/* Santa's sleigh flying across the upper winter sky */}
      {!doorsOpen && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute top-10 left-0 z-10 w-full overflow-hidden sm:top-12 ${
            reducedMotion ? 'flex justify-center' : ''
          }`}
        >
          <div className={reducedMotion ? 'opacity-80' : 'animate-sleigh-glide w-fit'}>
            <SleighSilhouette className="h-14 w-52 sm:h-16 sm:w-64" />
          </div>
        </div>
      )}

      {/* Top-right soundscape & calm-motion controls */}
      <div className="absolute right-4 top-4 z-40 sm:right-6 sm:top-6">
        <SoundControl
          muted={muted}
          onToggleMute={onToggleMute}
          soundscape={soundscape}
          onSelectSoundscape={onSelectSoundscape}
          volume={volume}
          onChangeVolume={onChangeVolume}
          reducedMotion={reducedMotion}
          onToggleReducedMotion={onToggleReducedMotion}
          placement="down"
        />
      </div>

      {/* Centered sign-in panel */}
      <motion.div
        animate={doorsOpen ? { opacity: 0, scale: 0.94, y: -12 } : { opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-20 mx-4 w-full max-w-md rounded-2xl border border-[#e8be6b]/30 bg-[#08131f]/86 p-8 shadow-[0_28px_80px_rgba(2,7,12,0.75)] backdrop-blur-md sm:p-10"
      >
        <div className="text-center">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#f4efe6] sm:text-4xl">
            Secret Santa, Sorted
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#c6d0d9]">
            {pendingInviteCode
              ? 'Sign in to step inside and join your friend group.'
              : 'Step inside the winter workshop to draw names, wrap gifts, and keep the secret.'}
          </p>
        </div>

        {step === 'phone' && (
          <form onSubmit={handleRequestCode} className="mt-8 space-y-5">
            <div>
              <label htmlFor="login-phone" className="block text-xs font-medium text-[#d8dfe6]">
                Phone number
              </label>
              <input
                id="login-phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+44 7700 000000"
                className="mt-2 h-12 w-full rounded-xl border border-[#e8be6b]/25 bg-[#0c1c2c] px-4 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs leading-relaxed text-[#f29aa3]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60"
            >
              <span>{busy ? 'Sending code…' : 'Send code'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>

            {previewSetupRequired && (
              <div className="border-t border-[#e8be6b]/15 pt-4 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep('setup');
                  }}
                  className="text-xs font-medium text-[#e8be6b] underline-offset-4 hover:underline"
                >
                  First visit? Choose a phone and code to open this workshop
                </button>
              </div>
            )}
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={handleVerify} className="mt-8 space-y-5">
            <div>
              <p className="text-xs font-medium text-[#d8dfe6]">6-digit code</p>
              {notice && <p className="mt-1 text-xs text-[#9fb0c0]">{notice}</p>}
              {previewCode && (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#e8be6b]/30 bg-[#12263b]/90 px-3.5 py-2.5 text-xs">
                  <span className="text-[#d8dfe6]">
                    Verification code:{' '}
                    <strong className="font-mono tracking-widest text-[#f4d38c]">{previewCode}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDigits(previewCode.split('').slice(0, 6));
                      setError(null);
                    }}
                    className="font-semibold text-[#e8be6b] hover:text-[#f4d38c] whitespace-nowrap"
                  >
                    Fill code
                  </button>
                </div>
              )}
              <div className="mt-3 grid grid-cols-6 gap-2">
                {digits.map((d, idx) => (
                  <input
                    key={idx}
                    ref={(el) => {
                      digitRefs.current[idx] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                    maxLength={6}
                    aria-label={`Digit ${idx + 1}`}
                    value={d}
                    onChange={(e) => updateDigit(idx, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
                        digitRefs.current[idx - 1]?.focus();
                      }
                    }}
                    className="h-12 w-full rounded-xl border border-[#e8be6b]/25 bg-[#0c1c2c] text-center font-mono text-lg font-medium text-[#f4efe6] focus:border-[#e8be6b]"
                  />
                ))}
              </div>
            </div>

            {error && (
              <p role="alert" className="text-xs leading-relaxed text-[#f29aa3]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60"
            >
              <span>{busy ? 'Opening doors…' : 'Open the doors'}</span>
            </button>

            <div className="flex items-center justify-between text-xs text-[#b7c2cc]">
              <button
                type="button"
                onClick={() => {
                  setStep('phone');
                  setDigits(['', '', '', '', '', '']);
                  setError(null);
                }}
                className="inline-flex items-center gap-1 hover:text-[#f4efe6]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Change number</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setError(null);
                  try {
                    const res = await api.requestOtp(phone);
                    setChallengeId(res.challengeId ?? null);
                    setPreviewCode(res.previewCode ?? null);
                    setNotice(res.message);
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : 'Could not resend right now.');
                  }
                }}
                className="hover:text-[#f4d38c]"
              >
                Send again
              </button>
            </div>
          </form>
        )}

        {step === 'setup' && (
          <form onSubmit={handleClaimPreview} className="mt-8 space-y-5">
            <p className="text-xs leading-relaxed text-[#b7c2cc]">
              Pick your own phone number and 6-digit code once to unlock this workshop for your visit.
            </p>
            <div>
              <label htmlFor="setup-phone" className="block text-xs font-medium text-[#d8dfe6]">
                Your phone number
              </label>
              <input
                id="setup-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+44 7700 000000"
                className="mt-2 h-12 w-full rounded-xl border border-[#e8be6b]/25 bg-[#0c1c2c] px-4 text-sm text-[#f4efe6] placeholder:text-[#6f8294] focus:border-[#e8be6b]"
              />
            </div>
            <div>
              <label htmlFor="setup-code" className="block text-xs font-medium text-[#d8dfe6]">
                Choose a 6-digit code
              </label>
              <input
                id="setup-code"
                type="password"
                inputMode="numeric"
                pattern="\d{6}"
                maxLength={6}
                required
                value={setupCode}
                onChange={(e) => setSetupCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="6 digits"
                className="mt-2 h-12 w-full rounded-xl border border-[#e8be6b]/25 bg-[#0c1c2c] px-4 font-mono text-sm tracking-widest text-[#f4efe6] placeholder:font-sans placeholder:tracking-normal placeholder:text-[#6f8294] focus:border-[#e8be6b]"
              />
            </div>

            {error && (
              <p role="alert" className="text-xs leading-relaxed text-[#f29aa3]">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#e8be6b] px-6 text-sm font-semibold text-[#0a1520] transition-colors hover:bg-[#f4d38c] disabled:opacity-60"
            >
              <span>{busy ? 'Opening doors…' : 'Set code & open the doors'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setStep('phone');
              }}
              className="inline-flex items-center gap-1 text-xs text-[#b7c2cc] hover:text-[#f4efe6]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to sign in</span>
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
}
