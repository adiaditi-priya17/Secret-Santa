import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  DELIVERY_STAGES,
  GIFT_IMAGES,
  type BoxStyleId,
  type DeliveryStage,
  type RibbonStyleId,
} from '../shared/types.ts';
import {
  computeMedianBudget,
  computeValidDraw,
  generateInviteCode,
  generateParcelCode,
  generateWinterAlias,
  isValidPhone,
  maskPhone,
  normalizePhone,
  pairKey,
  repairDrawAfterDropout,
  type LockedAssignment,
} from './engine/draw.ts';
import {
  canAttemptVerify,
  canRequestOtp,
  canRequestOtpGlobal,
  clearVerifyFailures,
  createOtpChallenge,
  dispatchSmsOtp,
  getEnvDemoCredentials,
  getSession,
  hashOtp,
  hashPhone,
  isPreviewSetupRequired,
  isSmsGatewayConfigured,
  issueSession,
  opaqueMemberId,
  recordOtpRequest,
  recordOtpRequestGlobal,
  recordVerifyFailure,
  revokeSession,
  safeEqualText,
  verifyHashedOtp,
  verifyOtpChallenge,
} from './auth.ts';
import {
  computeGroupReadiness,
  toFinaleView,
  toGroupDetail,
  toGroupSummary,
  toMySantaView,
  toOrderView,
  toProfileView,
} from './projections.ts';
import {
  fetchExternalWishlistSuggestions,
  suggestGiftIdeas,
} from './ai/giftIdeas.ts';
import { DEMO_USER_ID } from './seed.ts';
import type { StateStore } from './storage/store.ts';
import type { DatabaseState, GroupRecord } from './storage/types.ts';

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface AuthedRequest extends Request {
  auth?: {
    token: string;
    userId: string;
    phoneMasked: string;
    phoneHash: string;
  };
}

const ALLOWED_IMAGE_PRESETS = new Set([
  'preset:art_book',
  'preset:art_journal',
  'preset:art_cocoa',
  'preset:art_vinyl',
  ...Object.values(GIFT_IMAGES),
]);

function sanitizeImageRef(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return 'preset:art_book';
  if (ALLOWED_IMAGE_PRESETS.has(trimmed)) return trimmed;
  if (/^\/src\/assets\/images\/[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp)$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname && parsed.hostname.includes('.')) {
      return parsed.toString();
    }
  } catch {
    // Reject invalid URLs
  }
  throw new HttpError(400, 'Please pick one of the gift pictures or paste a valid https image link.');
}

function buildForbiddenPairs(state: Readonly<DatabaseState>, memberIds: readonly string[]): Set<string> {
  const forbidden = new Set<string>();
  const memberSet = new Set(memberIds);

  // Never repeat the same Santa -> recipient pair from prior years across any group
  for (const h of state.history) {
    if (memberSet.has(h.santaId) && memberSet.has(h.recipientId)) {
      forbidden.add(pairKey(h.santaId, h.recipientId));
    }
  }

  // Respect private phone blocks in both directions
  const userIdByPhone = new Map<string, string>();
  for (const id of memberIds) {
    const u = state.users[id];
    if (u) userIdByPhone.set(normalizePhone(u.phone), u.id);
  }
  for (const block of state.blocks) {
    if (!memberSet.has(block.blockerUserId)) continue;
    const targetId = userIdByPhone.get(normalizePhone(block.blockedPhone));
    if (targetId && targetId !== block.blockerUserId) {
      forbidden.add(pairKey(block.blockerUserId, targetId));
      forbidden.add(pairKey(targetId, block.blockerUserId));
    }
  }

  return forbidden;
}

function maybeUnlockFinale(draft: DatabaseState, group: GroupRecord): void {
  if (group.finaleUnlocked || group.status === 'gathering' || group.status === 'voting') return;
  const { readyCount } = computeGroupReadiness(draft, group);
  if (group.finaleClosedByOrganiser || (group.members.length >= 2 && readyCount === group.members.length)) {
    group.finaleUnlocked = true;
    group.status = 'finale';
  }
}

function requireGroupMember(state: Readonly<DatabaseState>, groupId: string, userId: string): GroupRecord {
  const group = state.groups[groupId];
  if (!group) throw new HttpError(404, 'We could not find that group.');
  if (!group.members.some((m) => m.userId === userId)) {
    throw new HttpError(403, 'You are not a member of that group.');
  }
  return group;
}

function performDropout(draft: DatabaseState, group: GroupRecord, targetUserId: string): void {
  const memberIndex = group.members.findIndex((m) => m.userId === targetUserId);
  if (memberIndex === -1) {
    throw new HttpError(404, 'That member is no longer in the group.');
  }

  if (group.status === 'finale') {
    throw new HttpError(400, 'This exchange has already finished its finale reveal.');
  }

  if (group.status === 'drawn' && group.assignments.length > 0) {
    const remainingIds = group.members.filter((m) => m.userId !== targetUserId).map((m) => m.userId);
    const groupOrders = Object.values(draft.orders).filter((o) => o.groupId === group.id);
    const lockedSet = new Set(groupOrders.map((o) => pairKey(o.santaId, o.recipientId)));

    const currentAssignments: LockedAssignment[] = group.assignments.map((a) => ({
      santaId: a.santaId,
      recipientId: a.recipientId,
      locked: lockedSet.has(pairKey(a.santaId, a.recipientId)),
    }));

    const forbidden = buildForbiddenPairs(draft, remainingIds);
    // Avoid re-counting the dropped/current group's own historical entries when keeping current edges
    const priorHistory = draft.history.filter((h) => h.groupId !== group.id);
    const cleanForbidden = new Set<string>();
    const remainingSet = new Set(remainingIds);
    for (const h of priorHistory) {
      if (remainingSet.has(h.santaId) && remainingSet.has(h.recipientId)) {
        cleanForbidden.add(pairKey(h.santaId, h.recipientId));
      }
    }
    for (const key of forbidden) {
      if (
        !draft.history.some(
          (h) => h.groupId === group.id && pairKey(h.santaId, h.recipientId) === key,
        )
      ) {
        cleanForbidden.add(key);
      }
    }

    const repaired = repairDrawAfterDropout(
      remainingIds,
      targetUserId,
      currentAssignments,
      cleanForbidden,
    );

    if (!repaired.ok) {
      if (repaired.reason === 'gift_already_sent_to_dropout' || repaired.reason === 'dropout_already_sent_gift') {
        throw new HttpError(
          409,
          'A parcel is already on the move, so we kept all sent gifts untouched. Please ask the organiser to add a friend or reach out directly.',
        );
      }
      throw new HttpError(
        409,
        'We could not quietly rebalance the remaining pairs without repeating a past match. Please ask the organiser to add another friend first.',
      );
    }

    const prevMap = new Map(group.assignments.map((a) => [a.santaId, a]));
    const changedSet = new Set(repaired.changedSantaIds);

    group.assignments = repaired.assignments.map((pair) => {
      const prev = prevMap.get(pair.santaId);
      const changed = changedSet.has(pair.santaId) || prev?.recipientId !== pair.recipientId;
      return {
        santaId: pair.santaId,
        recipientId: pair.recipientId,
        revealedAt: changed ? null : (prev?.revealedAt ?? null),
        genderRevealed: changed ? false : Boolean(prev?.genderRevealed),
        repairedQuietly: changed ? true : Boolean(prev?.repairedQuietly),
      };
    });

    // Replace this group's history entries with the repaired pairings
    draft.history = draft.history.filter((h) => h.groupId !== group.id);
    for (const pair of repaired.assignments) {
      draft.history.push({
        santaId: pair.santaId,
        recipientId: pair.recipientId,
        year: group.year,
        groupId: group.id,
      });
    }
  }

  group.members.splice(memberIndex, 1);
  delete group.votes[targetUserId];
  delete group.guesses[targetUserId];

  // Transfer organiser role smoothly if the organiser left and members remain
  if (group.organiserId === targetUserId && group.members.length > 0) {
    group.organiserId = group.members[0].userId;
  }
  if (group.members.length === 0) {
    delete draft.groups[group.id];
    return;
  }
  maybeUnlockFinale(draft, group);
}

const phoneSchema = z
  .string()
  .trim()
  .min(7, 'Please enter a valid phone number.')
  .max(24, 'Please enter a valid phone number.')
  .refine(isValidPhone, 'Please enter a valid phone number.');

const otpSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Please enter the 6-digit code.');

const profileUpdateSchema = z.object({
  username: z.string().trim().min(1, 'Please add a display name.').max(40),
  address: z.string().trim().min(3, 'Please add your delivery address.').max(220),
  gender: z.enum(['female', 'male', 'non_binary', 'prefer_not_to_say']),
});

const wishlistSchema = z.object({
  name: z.string().trim().min(1, 'Give your wish a short name.').max(80),
  price: z.coerce.number().min(1, 'Price must be at least 1.').max(2000),
  note: z.string().trim().max(240).optional().default(''),
  image: z.string().trim().max(500).optional().default('preset:art_book'),
});

const createGroupSchema = z.object({
  name: z.string().trim().min(2, 'Give your group a warm name.').max(60),
  currency: z.enum(['$', '£', '€']).optional().default('$'),
});

const boxStyles: readonly [BoxStyleId, ...BoxStyleId[]] = [
  'midnight_pine',
  'holly_crimson',
  'candle_gold',
  'frost_ivory',
  'deep_plum',
];
const ribbonStyles: readonly [RibbonStyleId, ...RibbonStyleId[]] = [
  'satin_gold',
  'velvet_ruby',
  'pine_emerald',
  'champagne_cream',
];

const createOrderSchema = z.object({
  giftName: z.string().trim().min(1, 'Please choose or enter a gift.').max(90),
  price: z.coerce.number().min(1).max(2000),
  boxStyle: z.enum(boxStyles),
  ribbonStyle: z.enum(ribbonStyles),
  note: z.string().trim().min(1, 'Add a short anonymous note for the card.').max(360),
  clues: z.array(z.string().trim().max(160)).max(3).optional().default([]),
  paymentMethod: z.string().trim().max(60).optional().default(''),
});

const updateCluesSchema = z.object({
  clues: z.array(z.string().trim().max(160)).max(3),
});

export function createApiApp(store: StateStore) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Basic security headers (keep iframe embedding allowed for AI Studio preview)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const allowedOrigin = process.env.ALLOWED_ORIGIN?.trim();
    const origin = req.headers.origin;
    if (allowedOrigin && origin && origin === allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });

  const asyncRoute =
    (handler: (req: AuthedRequest, res: Response) => Promise<void>) =>
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      handler(req, res).catch(next);
    };

  const requireAuth = (req: AuthedRequest, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    const session = getSession(token);
    if (!session || !token) {
      next(new HttpError(401, 'Please sign in to open the workshop.'));
      return;
    }
    req.auth = {
      token,
      userId: session.userId,
      phoneMasked: session.phoneMasked,
      phoneHash: session.phoneHash,
    };
    next();
  };

  // --- Auth Routes ---

  app.get(
    '/api/auth/status',
    asyncRoute(async (_req, res) => {
      const previewSetupRequired = await store.read((s) => isPreviewSetupRequired(s));
      res.json({ previewSetupRequired });
    }),
  );

  // One-time preview setup when DEMO_PHONE / DEMO_OTP are not configured in server env.
  app.post(
    '/api/auth/claim-preview',
    asyncRoute(async (req, res) => {
      const body = z
        .object({ phone: phoneSchema, code: otpSchema })
        .parse(req.body);
      const phone = normalizePhone(body.phone);

      const userProfile = await store.transact((draft) => {
        if (!isPreviewSetupRequired(draft)) {
          throw new HttpError(403, 'Sign-in is already configured. Please use your phone and code.');
        }
        draft.previewClaim = {
          phone,
          otpHash: hashOtp(body.code),
          claimedAt: new Date().toISOString(),
        };
        const user = draft.users[DEMO_USER_ID];
        if (!user) throw new HttpError(500, 'Workshop account could not be found.');
        return toProfileView(user, phone);
      });

      const token = issueSession(DEMO_USER_ID, maskPhone(phone), hashPhone(phone));
      res.status(201).json({ token, user: userProfile });
    }),
  );

  app.post(
    '/api/auth/request-otp',
    asyncRoute(async (req, res) => {
      const { phone: rawPhone } = z.object({ phone: phoneSchema }).parse(req.body);
      const phone = normalizePhone(rawPhone);
      const phoneKey = hashPhone(phone);
      if (!canRequestOtp(phoneKey) || !canRequestOtpGlobal()) {
        throw new HttpError(429, 'Too many code requests. Please wait a few minutes and try again.');
      }
      recordOtpRequest(phoneKey);
      recordOtpRequestGlobal();

      const envDemo = getEnvDemoCredentials();
      const isDemoPhone = Boolean(envDemo && safeEqualText(phone, envDemo.phone));
      if (isDemoPhone) {
        res.json({
          ok: true,
          message: 'Enter your 6-digit verification code.',
          challengeId: null,
          expiresInSeconds: 300,
        });
        return;
      }

      const { challengeId, code, expiresInSeconds } = createOtpChallenge(phone);
      const masked = maskPhone(phone);

      if (isSmsGatewayConfigured()) {
        const sent = await dispatchSmsOtp(phone, code);
        if (!sent) {
          throw new HttpError(502, 'Could not deliver the SMS code right now. Please try again.');
        }
        res.json({
          ok: true,
          message: `Verification code sent to phone ${masked}.`,
          challengeId,
          expiresInSeconds,
        });
        return;
      }

      // Local / review mode without SMS gateway:
      // Never log raw phone numbers or persist them to disk.
      console.info(`[OTP] Issued one-time code for ${masked} (expires in ${expiresInSeconds}s)`);
      const allowPreviewCode =
        process.env.ALLOW_LOCAL_OTP_PREVIEW === 'true' ||
        (process.env.ALLOW_LOCAL_OTP_PREVIEW !== 'false' && process.env.NODE_ENV !== 'production');

      res.json({
        ok: true,
        message: allowPreviewCode
          ? `One-time verification code ready for ${masked}.`
          : `Enter the 6-digit verification code sent for ${masked}.`,
        challengeId,
        expiresInSeconds,
        ...(allowPreviewCode ? { previewCode: code } : {}),
      });
    }),
  );

  app.post(
    '/api/auth/verify-otp',
    asyncRoute(async (req, res) => {
      const body = z
        .object({
          phone: phoneSchema,
          code: otpSchema,
          challengeId: z.string().trim().max(128).nullable().optional(),
        })
        .parse(req.body);
      const phone = normalizePhone(body.phone);
      const phoneKey = hashPhone(phone);
      const code = body.code.trim();

      if (!canAttemptVerify(phoneKey)) {
        throw new HttpError(429, 'Too many tries. Please wait a few minutes before trying again.');
      }

      const envDemo = getEnvDemoCredentials();
      const matched = await store.read((state) => {
        if (envDemo && safeEqualText(phone, envDemo.phone) && safeEqualText(code, envDemo.otp)) {
          return true;
        }
        if (state.previewClaim && safeEqualText(phone, state.previewClaim.phone)) {
          if (verifyHashedOtp(code, state.previewClaim.otpHash)) return true;
        }
        return verifyOtpChallenge(body.challengeId ?? undefined, phone, code);
      });

      if (!matched) {
        recordVerifyFailure(phoneKey);
        throw new HttpError(401, "That phone number and code didn't match. Please try again.");
      }

      clearVerifyFailures(phoneKey);
      const masked = maskPhone(phone);
      const profile = await store.read((state) => {
        const user = state.users[DEMO_USER_ID];
        if (!user) throw new HttpError(500, 'Workshop account could not be found.');
        return toProfileView(user, masked);
      });

      const token = issueSession(DEMO_USER_ID, masked, phoneKey);
      res.json({ token, user: profile });
    }),
  );

  app.post(
    '/api/auth/logout',
    asyncRoute(async (req, res) => {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
      revokeSession(token);
      res.json({ ok: true });
    }),
  );

  // --- Profile & Private Blocks ---

  app.get(
    '/api/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId, phoneMasked } = req.auth!;
      const profile = await store.read((state) => {
        const user = state.users[userId];
        if (!user) throw new HttpError(404, 'Profile not found.');
        return toProfileView(user, phoneMasked);
      });
      res.json(profile);
    }),
  );

  app.put(
    '/api/me',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId, phoneMasked } = req.auth!;
      const input = profileUpdateSchema.parse(req.body);
      const updated = await store.transact((draft) => {
        const user = draft.users[userId];
        if (!user) throw new HttpError(404, 'Profile not found.');
        user.username = input.username;
        user.address = input.address;
        user.gender = input.gender;
        return toProfileView(user, phoneMasked);
      });
      res.json(updated);
    }),
  );

  app.get(
    '/api/blocks',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const items = await store.read((state) =>
        state.blocks
          .filter((b) => b.blockerUserId === userId)
          .map((b) => ({
            id: b.id,
            maskedPhone: maskPhone(b.blockedPhone),
            createdAt: b.createdAt,
          })),
      );
      res.json(items);
    }),
  );

  app.post(
    '/api/blocks',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId, phoneHash: selfPhoneHash } = req.auth!;
      const { phone: raw } = z.object({ phone: phoneSchema }).parse(req.body);
      const target = normalizePhone(raw);
      if (safeEqualText(hashPhone(target), selfPhoneHash)) {
        throw new HttpError(400, "You can't be paired with yourself anyway.");
      }
      const created = await store.transact((draft) => {
        const exists = draft.blocks.find(
          (b) => b.blockerUserId === userId && normalizePhone(b.blockedPhone) === target,
        );
        if (exists) {
          return {
            id: exists.id,
            maskedPhone: maskPhone(exists.blockedPhone),
            createdAt: exists.createdAt,
          };
        }
        const record = {
          id: `blk_${crypto.randomUUID().slice(0, 8)}`,
          blockerUserId: userId,
          blockedPhone: target,
          createdAt: new Date().toISOString(),
        };
        draft.blocks.push(record);
        return {
          id: record.id,
          maskedPhone: maskPhone(record.blockedPhone),
          createdAt: record.createdAt,
        };
      });
      res.status(201).json(created);
    }),
  );

  app.delete(
    '/api/blocks/:blockId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const blockId = String(req.params.blockId);
      await store.transact((draft) => {
        draft.blocks = draft.blocks.filter(
          (b) => !(b.id === blockId && b.blockerUserId === userId),
        );
      });
      res.json({ ok: true });
    }),
  );

  // --- Wishlist ---

  app.get(
    '/api/wishlist/suggestions',
    requireAuth,
    asyncRoute(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '';
      const category = typeof req.query.category === 'string' ? req.query.category.slice(0, 40) : 'trending';
      const limit = Number(req.query.limit) || 12;
      const data = await fetchExternalWishlistSuggestions({ query: q, category, limit });
      res.json(data);
    }),
  );

  app.get(
    '/api/wishlist',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const items = await store.read((state) => state.users[userId]?.wishlist ?? []);
      res.json(items);
    }),
  );

  app.post(
    '/api/wishlist',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const input = wishlistSchema.parse(req.body);
      const image = sanitizeImageRef(input.image);
      const item = await store.transact((draft) => {
        const user = draft.users[userId];
        if (!user) throw new HttpError(404, 'Profile not found.');
        if (user.wishlist.length >= 30) {
          throw new HttpError(400, 'Your wishlist can hold up to 30 wishes.');
        }
        const created = {
          id: `wl_${crypto.randomUUID().slice(0, 8)}`,
          name: input.name,
          price: Math.round(input.price),
          note: input.note,
          image,
          createdAt: new Date().toISOString(),
        };
        user.wishlist.unshift(created);
        return created;
      });
      res.status(201).json(item);
    }),
  );

  app.put(
    '/api/wishlist/:itemId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const itemId = String(req.params.itemId);
      const input = wishlistSchema.parse(req.body);
      const image = sanitizeImageRef(input.image);
      const updated = await store.transact((draft) => {
        const user = draft.users[userId];
        if (!user) throw new HttpError(404, 'Profile not found.');
        const existing = user.wishlist.find((w) => w.id === itemId);
        if (!existing) throw new HttpError(404, 'Wish not found.');
        existing.name = input.name;
        existing.price = Math.round(input.price);
        existing.note = input.note;
        existing.image = image;
        return existing;
      });
      res.json(updated);
    }),
  );

  app.delete(
    '/api/wishlist/:itemId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const itemId = String(req.params.itemId);
      await store.transact((draft) => {
        const user = draft.users[userId];
        if (!user) throw new HttpError(404, 'Profile not found.');
        user.wishlist = user.wishlist.filter((w) => w.id !== itemId);
      });
      res.json({ ok: true });
    }),
  );

  // --- Groups, Budget Voting & Draw ---

  app.get(
    '/api/groups',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const summaries = await store.read((state) =>
        Object.values(state.groups)
          .filter((g) => g.members.some((m) => m.userId === userId))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((g) => toGroupSummary(state, g, userId)),
      );
      res.json(summaries);
    }),
  );

  app.post(
    '/api/groups',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const input = createGroupSchema.parse(req.body);
      const detail = await store.transact((draft) => {
        const existingCodes = new Set(Object.values(draft.groups).map((g) => g.inviteCode));
        let code = generateInviteCode();
        while (existingCodes.has(code)) code = generateInviteCode();

        const now = new Date().toISOString();
        const group: GroupRecord = {
          id: `grp_${crypto.randomUUID().slice(0, 8)}`,
          name: input.name,
          year: new Date().getFullYear(),
          currency: input.currency,
          organiserId: userId,
          inviteCode: code,
          status: 'gathering',
          members: [
            {
              userId,
              alias: generateWinterAlias(new Set()),
              joinedAt: now,
            },
          ],
          votes: {},
          budget: null,
          assignments: [],
          guesses: {},
          finaleClosedByOrganiser: false,
          finaleUnlocked: false,
          createdAt: now,
        };
        draft.groups[group.id] = group;
        return toGroupDetail(draft, group, userId);
      });
      res.status(201).json(detail);
    }),
  );

  app.post(
    '/api/groups/join',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const { code: raw } = z
        .object({ code: z.string().trim().min(3, 'Enter a group invite code.').max(24) })
        .parse(req.body);
      // Also accept pasted full link ending in /join/CODE
      const cleaned = raw.replace(/.*\/join\//i, '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
      const detail = await store.transact((draft) => {
        const group = Object.values(draft.groups).find((g) => g.inviteCode === cleaned);
        if (!group) throw new HttpError(404, 'No group matched that invite code.');
        if (group.members.some((m) => m.userId === userId)) {
          return toGroupDetail(draft, group, userId);
        }
        if (group.status === 'drawn' || group.status === 'finale') {
          throw new HttpError(400, 'This group has already drawn names for this season.');
        }
        const used = new Set(group.members.map((m) => m.alias));
        group.members.push({
          userId,
          alias: generateWinterAlias(used),
          joinedAt: new Date().toISOString(),
        });
        return toGroupDetail(draft, group, userId);
      });
      res.json(detail);
    }),
  );

  app.get(
    '/api/groups/:groupId',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const detail = await store.read((state) => {
        const group = requireGroupMember(state, String(req.params.groupId), userId);
        return toGroupDetail(state, group, userId);
      });
      res.json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/members',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId, phoneHash: selfPhoneHash } = req.auth!;
      const { phone: rawPhone } = z.object({ phone: phoneSchema }).parse(req.body);
      const targetPhone = normalizePhone(rawPhone);
      if (safeEqualText(hashPhone(targetPhone), selfPhoneHash)) {
        throw new HttpError(400, 'You are already in this group.');
      }

      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) {
          throw new HttpError(403, 'Only the organiser can add friends directly.');
        }
        if (group.status === 'drawn' || group.status === 'finale') {
          throw new HttpError(400, 'Friends can only be added before the draw begins.');
        }

        let targetUser = Object.values(draft.users).find(
          (u) => normalizePhone(u.phone) === targetPhone,
        );
        if (!targetUser) {
          const newId = `usr_${crypto.randomUUID().slice(0, 10)}`;
          targetUser = {
            id: newId,
            phone: targetPhone,
            username: `Friend ${maskPhone(targetPhone).slice(-4)}`,
            address: 'Pending address',
            parcelCode: generateParcelCode(),
            gender: 'prefer_not_to_say',
            wishlist: [],
            createdAt: new Date().toISOString(),
          };
          draft.users[newId] = targetUser;
        }

        if (group.members.some((m) => m.userId === targetUser!.id)) {
          throw new HttpError(400, 'That friend is already in the group.');
        }

        const used = new Set(group.members.map((m) => m.alias));
        group.members.push({
          userId: targetUser.id,
          alias: generateWinterAlias(used),
          joinedAt: new Date().toISOString(),
        });

        return toGroupDetail(draft, group, userId);
      });
      res.status(201).json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/voting/open',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) throw new HttpError(403, 'Only the organiser can open voting.');
        if (group.status !== 'gathering') throw new HttpError(400, 'Voting is already underway or finished.');
        if (group.members.length < 2) {
          throw new HttpError(400, 'Add at least one more friend before opening budget voting.');
        }
        group.status = 'voting';
        return toGroupDetail(draft, group, userId);
      });
      res.json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/voting/cast',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const { amount } = z
        .object({ amount: z.coerce.number().min(5, 'Choose at least 5.').max(1000) })
        .parse(req.body);
      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.status !== 'voting' && group.status !== 'gathering') {
          throw new HttpError(400, 'Budget voting is closed for this group.');
        }
        group.votes[userId] = Math.round(amount);
        return toGroupDetail(draft, group, userId);
      });
      res.json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/voting/close',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) throw new HttpError(403, 'Only the organiser can close voting.');
        if (group.status === 'drawn' || group.status === 'finale') {
          throw new HttpError(400, 'The draw has already happened.');
        }
        const values = Object.values(group.votes);
        if (values.length === 0) {
          throw new HttpError(400, 'Wait for at least one secret budget pick before closing voting.');
        }
        group.budget = computeMedianBudget(values);
        group.status = 'gathering'; // Ready to draw
        return toGroupDetail(draft, group, userId);
      });
      res.json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/draw',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) throw new HttpError(403, 'Only the organiser can run the draw.');
        if (group.status === 'drawn' || group.status === 'finale') {
          throw new HttpError(400, 'Names have already been drawn for this group.');
        }
        if (group.members.length < 2) {
          throw new HttpError(400, 'Add at least two friends before running the draw.');
        }

        // If votes exist and budget hasn't been locked yet, settle it via the middle value.
        if (group.budget === null) {
          const votes = Object.values(group.votes);
          if (votes.length === 0) {
            throw new HttpError(400, 'Let the group pick a secret budget before running the draw.');
          }
          group.budget = computeMedianBudget(votes);
        }

        const memberIds = group.members.map((m) => m.userId);
        const forbidden = buildForbiddenPairs(draft, memberIds);
        const pairs = computeValidDraw(memberIds, forbidden);

        if (!pairs) {
          throw new HttpError(
            409,
            "We couldn't find a fresh pairing without repeating a past match or crossing a private preference. Please invite one or two more friends and try again.",
          );
        }

        group.assignments = pairs.map((p) => ({
          santaId: p.santaId,
          recipientId: p.recipientId,
          revealedAt: null,
          genderRevealed: false,
          repairedQuietly: false,
        }));
        group.status = 'drawn';

        for (const p of pairs) {
          draft.history.push({
            santaId: p.santaId,
            recipientId: p.recipientId,
            year: group.year,
            groupId: group.id,
          });
        }

        return toGroupDetail(draft, group, userId);
      });
      res.json(detail);
    }),
  );

  app.post(
    '/api/groups/:groupId/leave',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        performDropout(draft, group, userId);
      });
      res.json({ ok: true, message: 'You have left the group. Any pairings were quietly updated.' });
    }),
  );

  app.post(
    '/api/groups/:groupId/members/:memberId/remove',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const targetOpaqueId = String(req.params.memberId);
      const detail = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) {
          throw new HttpError(403, 'Only the organiser can remove a member.');
        }
        const match = group.members.find(
          (m) => opaqueMemberId(group.id, m.userId) === targetOpaqueId,
        );
        if (!match) throw new HttpError(404, 'Member not found.');
        if (match.userId === userId) {
          throw new HttpError(400, 'Use Leave group if you wish to step out yourself.');
        }
        performDropout(draft, group, match.userId);
        return toGroupDetail(draft, group, userId);
      });
      // Return zero details about who changed during repair.
      res.json(detail);
    }),
  );

  // --- My Santa & Gift Workshop ---

  app.get(
    '/api/santa',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const list = await store.read((state) =>
        Object.values(state.groups)
          .filter(
            (g) =>
              (g.status === 'drawn' || g.status === 'finale') &&
              g.members.some((m) => m.userId === userId),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((g) => toMySantaView(state, g, userId))
          .filter((v): v is NonNullable<typeof v> => v !== null),
      );
      res.json(list);
    }),
  );

  app.post(
    '/api/groups/:groupId/reveal',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const assignment = group.assignments.find((a) => a.santaId === userId);
        if (!assignment) throw new HttpError(400, 'The draw has not been made yet.');
        if (!assignment.revealedAt) {
          assignment.revealedAt = new Date().toISOString();
        }
        return toMySantaView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  app.post(
    '/api/groups/:groupId/recipient-gender',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const assignment = group.assignments.find((a) => a.santaId === userId);
        if (!assignment || !assignment.revealedAt) {
          throw new HttpError(400, 'Pull your cracker first to reveal your recipient.');
        }
        assignment.genderRevealed = true;
        return toMySantaView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  app.post(
    '/api/groups/:groupId/gift-ideas',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const { extraVibe } = z
        .object({ extraVibe: z.string().trim().max(200).optional().default('') })
        .parse(req.body ?? {});

      const payload = await store.read((state) => {
        const group = requireGroupMember(state, String(req.params.groupId), userId);
        const assignment = group.assignments.find((a) => a.santaId === userId);
        if (!assignment || !assignment.revealedAt || group.budget === null) {
          throw new HttpError(400, 'Pull your cracker first to get gift ideas.');
        }
        const recipient = state.users[assignment.recipientId];
        if (!recipient) throw new HttpError(404, 'Recipient not found.');

        // STRICT PRIVACY: never pass phone, address, username, or alias to AI.
        const genderHint =
          assignment.genderRevealed && recipient.gender !== 'prefer_not_to_say'
            ? recipient.gender.replace('_', ' ')
            : null;

        return {
          budget: group.budget,
          currency: group.currency,
          wishlistHints: recipient.wishlist.map((w) => ({
            name: w.name,
            note: w.note,
            price: w.price,
          })),
          genderHint,
          extraVibe,
        };
      });

      try {
        const ideas = await suggestGiftIdeas(payload);
        if (ideas.length === 0) {
          throw new HttpError(502, 'No gift ideas came back this time. Please try again.');
        }
        res.json({ ideas });
      } catch (err) {
        if (err instanceof HttpError) throw err;
        throw new HttpError(
          503,
          'Gift suggestions are resting at the moment. You can pick from their wishlist or type your own gift instead.',
        );
      }
    }),
  );

  app.post(
    '/api/groups/:groupId/order',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const input = createOrderSchema.parse(req.body);

      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const assignment = group.assignments.find((a) => a.santaId === userId);
        if (!assignment || !assignment.revealedAt || group.budget === null) {
          throw new HttpError(400, 'Pull your cracker before wrapping a gift.');
        }
        const existing = Object.values(draft.orders).find(
          (o) =>
            o.groupId === group.id &&
            o.santaId === userId &&
            o.recipientId === assignment.recipientId,
        );
        if (existing) {
          throw new HttpError(400, 'Your gift for this group is already on its way.');
        }

        const now = new Date().toISOString();
        const orderId = `ord_${crypto.randomUUID().slice(0, 8)}`;
        draft.orders[orderId] = {
          id: orderId,
          groupId: group.id,
          santaId: userId,
          recipientId: assignment.recipientId,
          giftName: input.giftName,
          price: Math.round(input.price),
          boxStyle: input.boxStyle,
          ribbonStyle: input.ribbonStyle,
          note: input.note,
          clues: input.clues.map((c) => c.trim()).filter(Boolean).slice(0, 3),
          paymentMethod: input.paymentMethod || null,
          stage: 'placed',
          createdAt: now,
          updatedAt: now,
        };
        return toMySantaView(draft, group, userId);
      });
      res.status(201).json(view);
    }),
  );

  app.put(
    '/api/groups/:groupId/order/clues',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const { clues } = updateCluesSchema.parse(req.body);
      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const order = Object.values(draft.orders).find(
          (o) => o.groupId === group.id && o.santaId === userId,
        );
        if (!order) throw new HttpError(404, 'Send your gift first to save clues.');
        const guess = group.guesses[order.recipientId];
        if (guess && guess.cluesRevealed > 0) {
          throw new HttpError(400, 'Your recipient has already opened a clue, so clues are locked.');
        }
        order.clues = clues.map((c) => c.trim()).filter(Boolean).slice(0, 3);
        order.updatedAt = new Date().toISOString();
        return toMySantaView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  // --- Deliveries ---

  app.get(
    '/api/deliveries',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const result = await store.read((state) => {
        const sending = [];
        const receiving = [];
        for (const order of Object.values(state.orders)) {
          const group = state.groups[order.groupId];
          const recipient = state.users[order.recipientId];
          if (!group || !recipient) continue;
          if (order.santaId === userId) {
            sending.push(toOrderView(order, group, recipient, userId));
          } else if (order.recipientId === userId) {
            receiving.push(toOrderView(order, group, recipient, userId));
          }
        }
        sending.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        receiving.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return { sending, receiving };
      });
      res.json(result);
    }),
  );

  app.post(
    '/api/deliveries/:orderId/advance',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const orderId = String(req.params.orderId);
      const updated = await store.transact((draft) => {
        const order = draft.orders[orderId];
        if (!order) throw new HttpError(404, 'Parcel not found.');
        if (order.santaId !== userId && order.recipientId !== userId) {
          throw new HttpError(403, 'You cannot update this parcel.');
        }
        const currentIdx = DELIVERY_STAGES.indexOf(order.stage);
        // Only "receive" endpoint marks the parcel as Received.
        if (currentIdx === -1 || order.stage === 'delivered' || order.stage === 'received') {
          const group = draft.groups[order.groupId];
          const recipient = draft.users[order.recipientId];
          return toOrderView(order, group, recipient, userId);
        }
        const nextStage: DeliveryStage = DELIVERY_STAGES[currentIdx + 1];
        const now = new Date().toISOString();
        order.stage = nextStage;
        order.updatedAt = now;
        order.stageTimestamps = {
          placed: order.createdAt,
          ...(order.stageTimestamps ?? {}),
          [nextStage]: now,
        };
        const group = draft.groups[order.groupId];
        const recipient = draft.users[order.recipientId];
        return toOrderView(order, group, recipient, userId);
      });
      res.json(updated);
    }),
  );

  app.post(
    '/api/deliveries/:orderId/receive',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const orderId = String(req.params.orderId);
      const updated = await store.transact((draft) => {
        const order = draft.orders[orderId];
        if (!order) throw new HttpError(404, 'Parcel not found.');
        if (order.recipientId !== userId) {
          throw new HttpError(403, 'Only the receiver can mark a gift as received.');
        }
        if (order.stage !== 'delivered' && order.stage !== 'received') {
          throw new HttpError(400, 'This parcel has not arrived on your doorstep yet.');
        }
        const now = new Date().toISOString();
        order.stage = 'received';
        order.updatedAt = now;
        order.stageTimestamps = {
          placed: order.createdAt,
          ...(order.stageTimestamps ?? {}),
          received: order.stageTimestamps?.received ?? now,
        };
        const group = draft.groups[order.groupId];
        maybeUnlockFinale(draft, group);
        const recipient = draft.users[order.recipientId];
        return toOrderView(order, group, recipient, userId);
      });
      res.json(updated);
    }),
  );

  app.post(
    '/api/deliveries/:orderId/expectation',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const orderId = String(req.params.orderId);
      const body = z
        .object({
          category: z.string().trim().max(60).optional().default(''),
          note: z.string().trim().max(180).optional().default(''),
        })
        .parse(req.body);

      const updated = await store.transact((draft) => {
        const order = draft.orders[orderId];
        if (!order) throw new HttpError(404, 'Parcel not found.');
        if (order.recipientId !== userId) {
          throw new HttpError(403, 'Only the receiver can save gift expectations.');
        }
        order.expectedGiftCategory = body.category || null;
        order.expectedGiftGuess = body.note || null;
        order.updatedAt = new Date().toISOString();
        const group = draft.groups[order.groupId];
        const recipient = draft.users[order.recipientId];
        return toOrderView(order, group, recipient, userId);
      });
      res.json(updated);
    }),
  );

  app.post(
    '/api/deliveries/:orderId/santa-guess',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const orderId = String(req.params.orderId);
      const { alias } = z.object({ alias: z.string().trim().min(2).max(16) }).parse(req.body);

      const updated = await store.transact((draft) => {
        const order = draft.orders[orderId];
        if (!order) throw new HttpError(404, 'Parcel not found.');
        if (order.recipientId !== userId) {
          throw new HttpError(403, 'Only the receiver can guess their Secret Santa.');
        }
        const group = draft.groups[order.groupId];
        if (!group) throw new HttpError(404, 'Group not found.');
        const target = group.members.find((m) => m.alias === alias && m.userId !== userId);
        if (!target) {
          throw new HttpError(400, 'Please pick one of the other winter aliases in this group.');
        }
        order.santaGuessAlias = alias;
        order.updatedAt = new Date().toISOString();
        const recipient = draft.users[order.recipientId];
        return toOrderView(order, group, recipient, userId);
      });
      res.json(updated);
    }),
  );

  // --- Guess & Finale ---

  app.get(
    '/api/finale',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const list = await store.read((state) =>
        Object.values(state.groups)
          .filter(
            (g) =>
              (g.status === 'drawn' || g.status === 'finale') &&
              g.members.some((m) => m.userId === userId),
          )
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((g) => toFinaleView(state, g, userId)),
      );
      res.json(list);
    }),
  );

  app.post(
    '/api/groups/:groupId/finale/clue',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const incoming = Object.values(draft.orders).find(
          (o) => o.groupId === group.id && o.recipientId === userId,
        );
        if (!incoming || incoming.stage !== 'received') {
          throw new HttpError(400, 'Open your delivered gift before peeking at clues.');
        }
        const total = incoming.clues.filter((c) => c.trim().length > 0).slice(0, 3).length;
        const current = group.guesses[userId] ?? {
          receiverUserId: userId,
          guessedAlias: '',
          cluesRevealed: 0,
          lockedAt: null,
        };
        if (current.lockedAt) {
          throw new HttpError(400, 'Your guess is already locked in.');
        }
        current.cluesRevealed = Math.min(current.cluesRevealed + 1, total);
        group.guesses[userId] = current;
        return toFinaleView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  app.post(
    '/api/groups/:groupId/finale/guess',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const { alias } = z.object({ alias: z.string().trim().min(2).max(16) }).parse(req.body);

      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        const incoming = Object.values(draft.orders).find(
          (o) => o.groupId === group.id && o.recipientId === userId,
        );
        if (!incoming || incoming.stage !== 'received') {
          throw new HttpError(400, 'Acknowledge your delivered gift before guessing.');
        }
        const existing = group.guesses[userId];
        if (existing?.lockedAt) {
          throw new HttpError(400, 'Your guess is already locked.');
        }
        const target = group.members.find((m) => m.alias === alias && m.userId !== userId);
        if (!target) {
          throw new HttpError(400, 'Please pick one of the other winter aliases in this group.');
        }

        group.guesses[userId] = {
          receiverUserId: userId,
          guessedAlias: alias,
          cluesRevealed: existing?.cluesRevealed ?? 0,
          lockedAt: new Date().toISOString(),
        };
        maybeUnlockFinale(draft, group);
        return toFinaleView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  app.post(
    '/api/groups/:groupId/finale/close',
    requireAuth,
    asyncRoute(async (req, res) => {
      const { userId } = req.auth!;
      const view = await store.transact((draft) => {
        const group = requireGroupMember(draft, String(req.params.groupId), userId);
        if (group.organiserId !== userId) {
          throw new HttpError(403, 'Only the organiser can close guessing early.');
        }
        if (group.status !== 'drawn' && group.status !== 'finale') {
          throw new HttpError(400, 'The draw has not taken place yet.');
        }
        group.finaleClosedByOrganiser = true;
        maybeUnlockFinale(draft, group);
        return toFinaleView(draft, group, userId);
      });
      res.json(view);
    }),
  );

  // Unknown API route
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'That workshop door does not exist.' });
  });

  // Error handler (never leak stack traces or internal identifiers)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    if (err instanceof z.ZodError) {
      const first = err.issues[0]?.message ?? 'Please check the details you entered.';
      res.status(400).json({ error: first });
      return;
    }
    console.error('[server error]', err instanceof Error ? err.message : 'Unknown error');
    res.status(500).json({ error: 'Something went wrong in the workshop. Please try again.' });
  });

  return app;
}
