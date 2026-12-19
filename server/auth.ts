import crypto from 'node:crypto';
import type { DatabaseState } from './storage/types.ts';
import { normalizePhone } from './engine/draw.ts';

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const MAX_CHALLENGE_ATTEMPTS = 5;
const MAX_VERIFY_FAILURES = 6;
const MAX_OTP_REQUESTS = 8;
const MAX_GLOBAL_OTP_REQUESTS = 60;

const runtimeSecret =
  process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

interface SessionEntry {
  userId: string;
  phoneMasked: string;
  phoneHash: string;
  expiresAt: number;
}

interface OtpChallengeEntry {
  phoneHash: string;
  otpHash: string;
  expiresAt: number;
  attemptsLeft: number;
}

interface RateEntry {
  count: number;
  resetAt: number;
}

const sessions = new Map<string, SessionEntry>();
const otpChallenges = new Map<string, OtpChallengeEntry>();
const requestRates = new Map<string, RateEntry>();
const verifyFailures = new Map<string, RateEntry>();
let globalOtpRate: RateEntry = { count: 0, resetAt: Date.now() + RATE_WINDOW_MS };

export function hashPhone(normalizedPhone: string): string {
  return crypto
    .createHmac('sha256', runtimeSecret)
    .update(`phone:${normalizedPhone}`)
    .digest('hex');
}

export function isSmsGatewayConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID?.trim() &&
      process.env.TWILIO_AUTH_TOKEN?.trim() &&
      process.env.TWILIO_FROM_NUMBER?.trim(),
  );
}

export async function dispatchSmsOtp(toPhone: string, code: string): Promise<boolean> {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const from = process.env.TWILIO_FROM_NUMBER?.trim();
  if (!sid || !token || !from) return false;

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`;
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const body = new URLSearchParams({
    To: toPhone,
    From: from,
    Body: `Your Secret Santa, Sorted verification code is ${code}. It expires in 5 minutes.`,
  });

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });
  return res.ok;
}

export function createOtpChallenge(normalizedPhone: string): {
  challengeId: string;
  code: string;
  expiresInSeconds: number;
} {
  const now = Date.now();
  // Prune expired challenges periodically
  if (otpChallenges.size > 300) {
    for (const [id, entry] of otpChallenges.entries()) {
      if (entry.expiresAt <= now) otpChallenges.delete(id);
    }
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const challengeId = crypto.randomBytes(18).toString('base64url');
  otpChallenges.set(challengeId, {
    phoneHash: hashPhone(normalizedPhone),
    otpHash: hashOtp(code),
    expiresAt: now + OTP_TTL_MS,
    attemptsLeft: MAX_CHALLENGE_ATTEMPTS,
  });
  return { challengeId, code, expiresInSeconds: Math.floor(OTP_TTL_MS / 1000) };
}

export function verifyOtpChallenge(
  challengeId: string | undefined,
  normalizedPhone: string,
  code: string,
): boolean {
  if (!challengeId) return false;
  const entry = otpChallenges.get(challengeId);
  if (!entry) return false;
  if (entry.expiresAt <= Date.now() || entry.attemptsLeft <= 0) {
    otpChallenges.delete(challengeId);
    return false;
  }
  const phoneMatches = safeEqualText(hashPhone(normalizedPhone), entry.phoneHash);
  const codeMatches = verifyHashedOtp(code, entry.otpHash);
  if (phoneMatches && codeMatches) {
    otpChallenges.delete(challengeId); // Single-use replay protection
    return true;
  }
  entry.attemptsLeft -= 1;
  if (entry.attemptsLeft <= 0) {
    otpChallenges.delete(challengeId);
  }
  return false;
}

export function canRequestOtpGlobal(): boolean {
  const now = Date.now();
  if (globalOtpRate.resetAt <= now) {
    globalOtpRate = { count: 0, resetAt: now + RATE_WINDOW_MS };
  }
  return globalOtpRate.count < MAX_GLOBAL_OTP_REQUESTS;
}

export function recordOtpRequestGlobal(): void {
  const now = Date.now();
  if (globalOtpRate.resetAt <= now) {
    globalOtpRate = { count: 1, resetAt: now + RATE_WINDOW_MS };
  } else {
    globalOtpRate.count += 1;
  }
}

export function opaqueMemberId(groupId: string, userId: string): string {
  return crypto
    .createHmac('sha256', runtimeSecret)
    .update(`${groupId}:${userId}`)
    .digest('hex')
    .slice(0, 16);
}

function sha256(value: string): Buffer {
  return crypto.createHash('sha256').update(value).digest();
}

export function safeEqualText(a: string, b: string): boolean {
  return crypto.timingSafeEqual(sha256(a), sha256(b));
}

export function hashOtp(code: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(code, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyHashedOtp(code: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(code, salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getEnvDemoCredentials(): { phone: string; otp: string } | null {
  const rawPhone = process.env.DEMO_PHONE?.trim() ?? '';
  const rawOtp = process.env.DEMO_OTP?.trim() ?? '';
  if (!rawPhone || !rawOtp) return null;
  const phone = normalizePhone(rawPhone);
  if (!phone) return null;
  return { phone, otp: rawOtp };
}

export function isPreviewSetupRequired(state: Readonly<DatabaseState>): boolean {
  if (getEnvDemoCredentials()) return false;
  return state.previewClaim === null;
}

function checkRate(map: Map<string, RateEntry>, key: string, limit: number): boolean {
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    return true;
  }
  return existing.count < limit;
}

function bumpRate(map: Map<string, RateEntry>, key: string): void {
  const now = Date.now();
  const existing = map.get(key);
  if (!existing || existing.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    existing.count += 1;
  }
}

export function canRequestOtp(phone: string): boolean {
  return checkRate(requestRates, phone, MAX_OTP_REQUESTS);
}

export function recordOtpRequest(phone: string): void {
  bumpRate(requestRates, phone);
}

export function canAttemptVerify(phone: string): boolean {
  return checkRate(verifyFailures, phone, MAX_VERIFY_FAILURES);
}

export function recordVerifyFailure(phone: string): void {
  bumpRate(verifyFailures, phone);
}

export function clearVerifyFailures(phone: string): void {
  verifyFailures.delete(phone);
}

export function issueSession(userId: string, phoneMasked: string, phoneHash: string): string {
  // Periodic pruning of expired sessions
  const now = Date.now();
  if (sessions.size > 500) {
    for (const [token, entry] of sessions.entries()) {
      if (entry.expiresAt <= now) sessions.delete(token);
    }
  }
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, { userId, phoneMasked, phoneHash, expiresAt: now + SESSION_TTL_MS });
  return token;
}

export function getSession(token: string | undefined): SessionEntry | null {
  if (!token) return null;
  const entry = sessions.get(token);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  return entry;
}

export function revokeSession(token: string | undefined): void {
  if (token) sessions.delete(token);
}
