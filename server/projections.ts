import crypto from 'node:crypto';
import type {
  FinalePairView,
  FinaleStateView,
  GenderOption,
  GroupDetailView,
  GroupMemberView,
  GroupSummaryView,
  MySantaAssignmentView,
  OrderView,
  UserProfileView,
} from '../shared/types.ts';
import type { DatabaseState, GroupRecord, OrderRecord, UserRecord } from './storage/types.ts';
import { maskPhone, publicMemberLabel } from './engine/draw.ts';
import { opaqueMemberId } from './auth.ts';

export function formatGenderHint(gender: GenderOption): string {
  switch (gender) {
    case 'female':
      return 'Female';
    case 'male':
      return 'Male';
    case 'non_binary':
      return 'Non-binary';
    default:
      return "They'd rather keep that a surprise.";
  }
}

export function toProfileView(user: UserRecord, sessionPhoneMasked?: string): UserProfileView {
  const masked = sessionPhoneMasked?.startsWith('Ending in ')
    ? sessionPhoneMasked
    : maskPhone(sessionPhoneMasked || user.phone);
  return {
    id: opaqueMemberId('self', user.id),
    username: user.username,
    phone: masked,
    phoneMasked: masked,
    address: user.address,
    parcelCode: user.parcelCode,
    gender: user.gender,
    wishlistCount: user.wishlist.length,
  };
}

export function findGroupOrders(state: Readonly<DatabaseState>, groupId: string): OrderRecord[] {
  return Object.values(state.orders).filter((o) => o.groupId === groupId);
}

export function getMemberAlias(group: GroupRecord, userId: string): string {
  return group.members.find((m) => m.userId === userId)?.alias ?? '???';
}

function computeExpectedDeliveryIso(order: OrderRecord): string {
  const baseMs = Date.parse(order.createdAt);
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  let hash = 0;
  for (let i = 0; i < order.id.length; i += 1) {
    hash = (hash * 31 + order.id.charCodeAt(i)) >>> 0;
  }
  const daysToAdd = 3 + (hash % 3); // 3-5 snowy days after order placed
  return new Date(safeBase + daysToAdd * 24 * 60 * 60 * 1000).toISOString();
}

function opaqueTrackingCode(orderId: string): string {
  const digest = crypto.createHash('sha256').update(`npx-track:${orderId}`).digest('hex').toUpperCase();
  return `NPX-${digest.slice(0, 6)}`;
}

export function toOrderView(
  order: OrderRecord,
  group: GroupRecord,
  _recipientUser: UserRecord,
  viewerUserId: string,
): OrderView {
  const direction = order.santaId === viewerUserId ? 'sending' : 'receiving';
  const isUnwrapped = order.stage === 'received';

  // Strict secrecy: never expose sender name/alias to receiver, or receiver name/alias/initials to sender.
  const counterpartyLabel =
    direction === 'sending' ? 'Secret Recipient' : 'Your Secret Santa';

  const candidateAliases =
    direction === 'receiving'
      ? group.members
          .filter((m) => m.userId !== viewerUserId)
          .map((m) => m.alias)
          .sort((a, b) => a.localeCompare(b))
      : [];

  const santaGuessAlias =
    direction === 'receiving'
      ? (order.santaGuessAlias?.trim() || group.guesses[viewerUserId]?.guessedAlias?.trim() || null)
      : null;

  // Strictly reveal ONLY boolean correctness once the parcel is received — never the Santa's identity.
  const santaGuessCorrect =
    direction === 'receiving' && isUnwrapped && santaGuessAlias
      ? santaGuessAlias === getMemberAlias(group, order.santaId)
      : null;

  const stageTimestamps = {
    placed: order.createdAt,
    ...(order.stageTimestamps ?? {}),
  };

  return {
    id: order.id,
    groupId: group.id,
    groupName: group.name,
    currency: group.currency,
    direction,
    counterpartyLabel,
    parcelCode: opaqueTrackingCode(order.id),
    giftName: direction === 'sending' || isUnwrapped ? order.giftName : null,
    price: direction === 'sending' ? order.price : null,
    boxStyle: order.boxStyle,
    ribbonStyle: order.ribbonStyle,
    note: direction === 'sending' || isUnwrapped ? order.note : null,
    stage: order.stage,
    cluesCount: order.clues.filter((c) => c.trim().length > 0).length,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    expectedDeliveryDate: computeExpectedDeliveryIso(order),
    stageTimestamps,
    expectedGiftCategory: direction === 'receiving' ? (order.expectedGiftCategory ?? null) : null,
    expectedGiftGuess: direction === 'receiving' ? (order.expectedGiftGuess ?? null) : null,
    candidateAliases,
    santaGuessAlias,
    santaGuessCorrect,
    paymentMethod: direction === 'sending' ? (order.paymentMethod ?? null) : null,
  };
}

export function computeGroupReadiness(state: Readonly<DatabaseState>, group: GroupRecord) {
  const orders = findGroupOrders(state, group.id);
  const receivedSet = new Set(orders.filter((o) => o.stage === 'received').map((o) => o.recipientId));
  let receivedCount = 0;
  let guessedCount = 0;
  let readyCount = 0;

  for (const m of group.members) {
    const rec = receivedSet.has(m.userId);
    const guess = Boolean(group.guesses[m.userId]?.lockedAt);
    if (rec) receivedCount += 1;
    if (guess) guessedCount += 1;
    if (rec && guess) readyCount += 1;
  }

  return { receivedCount, guessedCount, readyCount };
}

export function toGroupSummary(
  state: Readonly<DatabaseState>,
  group: GroupRecord,
  viewerUserId: string,
): GroupSummaryView {
  const orders = findGroupOrders(state, group.id);
  const myAssignment = group.assignments.find((a) => a.santaId === viewerUserId);
  const myOutgoing = orders.find((o) => o.santaId === viewerUserId);
  const myIncoming = orders.find((o) => o.recipientId === viewerUserId);
  const { readyCount } = computeGroupReadiness(state, group);

  return {
    id: group.id,
    name: group.name,
    year: group.year,
    currency: group.currency,
    status: group.status,
    inviteCode: group.inviteCode,
    memberCount: group.members.length,
    isOrganiser: group.organiserId === viewerUserId,
    budget: group.budget,
    voteCount: Object.keys(group.votes).length,
    myVote: Object.prototype.hasOwnProperty.call(group.votes, viewerUserId)
      ? group.votes[viewerUserId]
      : null,
    hasRevealedRecipient: Boolean(myAssignment?.revealedAt),
    hasSentGift: Boolean(myOutgoing),
    incomingStage: myIncoming?.stage ?? null,
    hasLockedGuess: Boolean(group.guesses[viewerUserId]?.lockedAt),
    finaleUnlocked: group.finaleUnlocked,
    readyForFinaleCount: readyCount,
  };
}

export function toGroupDetail(
  state: Readonly<DatabaseState>,
  group: GroupRecord,
  viewerUserId: string,
): GroupDetailView {
  const summary = toGroupSummary(state, group, viewerUserId);
  const orders = findGroupOrders(state, group.id);
  const sentBy = new Set(orders.map((o) => o.santaId));
  const receivedBy = new Set(orders.filter((o) => o.stage === 'received').map((o) => o.recipientId));
  const { receivedCount, guessedCount } = computeGroupReadiness(state, group);

  const members: GroupMemberView[] = group.members.map((m) => ({
    memberId: opaqueMemberId(group.id, m.userId),
    isSelf: m.userId === viewerUserId,
    // Strictly hides the viewer's own alias on every response.
    displayLabel: publicMemberLabel(m.userId, m.alias, viewerUserId),
    isOrganiser: m.userId === group.organiserId,
    hasVoted: Object.prototype.hasOwnProperty.call(group.votes, m.userId),
    hasSentGift: sentBy.has(m.userId),
    hasReceivedGift: receivedBy.has(m.userId),
    hasLockedGuess: Boolean(group.guesses[m.userId]?.lockedAt),
    joinedAt: m.joinedAt,
  }));

  // Keep "You" first for clear orientation, rest sorted alphabetically by alias (never by real name)
  members.sort((a, b) => {
    if (a.isSelf) return -1;
    if (b.isSelf) return 1;
    return a.displayLabel.localeCompare(b.displayLabel);
  });

  return {
    ...summary,
    members,
    receivedCount,
    guessedCount,
    createdAt: group.createdAt,
  };
}

export function toMySantaView(
  state: Readonly<DatabaseState>,
  group: GroupRecord,
  viewerUserId: string,
): MySantaAssignmentView | null {
  const assignment = group.assignments.find((a) => a.santaId === viewerUserId);
  if (!assignment || group.budget === null) return null;

  const recipient = state.users[assignment.recipientId];
  if (!recipient) return null;

  const revealed = Boolean(assignment.revealedAt);
  const order = Object.values(state.orders).find(
    (o) => o.groupId === group.id && o.santaId === viewerUserId && o.recipientId === recipient.id,
  );
  const recipientGuess = group.guesses[recipient.id];

  return {
    groupId: group.id,
    groupName: group.name,
    currency: group.currency,
    budget: group.budget,
    revealed,
    recipientAlias: revealed
      ? publicMemberLabel(recipient.id, getMemberAlias(group, recipient.id), viewerUserId)
      : null,
    recipientParcelCode: revealed ? recipient.parcelCode : null,
    recipientWishlist: revealed ? recipient.wishlist : [],
    genderRevealed: assignment.genderRevealed,
    recipientGenderLabel:
      revealed && assignment.genderRevealed ? formatGenderHint(recipient.gender) : null,
    order: revealed && order ? toOrderView(order, group, recipient, viewerUserId) : null,
    clues: order ? order.clues : [],
    cluesLockedByReceiver: Boolean(recipientGuess && recipientGuess.cluesRevealed > 0),
    repairedQuietly: assignment.repairedQuietly,
  };
}

function didExpectationMatchGift(order: OrderRecord): 'matched' | 'surprise' | 'none' {
  const cat = (order.expectedGiftCategory ?? '').trim().toLowerCase();
  const note = (order.expectedGiftGuess ?? '').trim().toLowerCase();
  if (!cat && !note) return 'none';
  const gift = order.giftName.toLowerCase();

  // Check direct keyword overlap from the recipient's note
  const words = note.split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  if (words.some((w) => gift.includes(w))) return 'matched';

  // Check cozy category vibe match
  const catKeywords: Record<string, string[]> = {
    cozy: ['scarf', 'wool', 'knit', 'blanket', 'sock', 'sweater', 'gloves', 'beanie'],
    scented: ['candle', 'scent', 'perfume', 'pine', 'amber', 'beeswax', 'fragrance', 'mist'],
    treat: ['cocoa', 'chocolate', 'biscuit', 'tea', 'coffee', 'sweet', 'snack', 'candy'],
    book: ['book', 'essay', 'novel', 'journal', 'notebook', 'diary', 'read'],
    mug: ['mug', 'cup', 'teapot', 'kettle', 'ceramic', 'stoneware', 'glass'],
    music: ['vinyl', 'record', 'lp', 'music', 'jazz', 'headphone', 'speaker'],
  };
  for (const [key, kws] of Object.entries(catKeywords)) {
    if (cat.includes(key) && kws.some((kw) => gift.includes(kw))) return 'matched';
  }
  return 'surprise';
}

export function toFinaleView(
  state: Readonly<DatabaseState>,
  group: GroupRecord,
  viewerUserId: string,
): FinaleStateView {
  const orders = findGroupOrders(state, group.id);
  const incomingOrder = orders.find((o) => o.recipientId === viewerUserId);
  const outgoingOrder = orders.find((o) => o.santaId === viewerUserId);
  const hasReceivedGift = incomingOrder?.stage === 'received';
  const myGuess = group.guesses[viewerUserId];
  const { receivedCount, guessedCount } = computeGroupReadiness(state, group);

  const nonEmptyClues = incomingOrder
    ? incomingOrder.clues.map((c) => c.trim()).filter(Boolean).slice(0, 3)
    : [];
  const revealedCount = hasReceivedGift ? Math.min(myGuess?.cluesRevealed ?? 0, nonEmptyClues.length) : 0;

  const candidateAliases = group.members
    .filter((m) => m.userId !== viewerUserId)
    .map((m) => m.alias)
    .sort((a, b) => a.localeCompare(b));

  // Pure aggregate count: how many members in this group guessed their Santa correctly (no names!).
  let correctGuessesCount = 0;
  for (const member of group.members) {
    const assignment = group.assignments.find((a) => a.recipientId === member.userId);
    if (!assignment) continue;
    const santaAlias = getMemberAlias(group, assignment.santaId);
    const memberOrder = orders.find((o) => o.recipientId === member.userId);
    const lockedGuess = group.guesses[member.userId]?.lockedAt
      ? group.guesses[member.userId].guessedAlias
      : null;
    const chosenAlias = lockedGuess || memberOrder?.santaGuessAlias?.trim() || null;
    if (chosenAlias && chosenAlias === santaAlias) {
      correctGuessesCount += 1;
    }
  }

  // Viewer's own guess status — strictly keeps the actual Santa's identity hidden!
  let myGuessStatus: 'correct' | 'incorrect' | 'pending' = 'pending';
  const myLockedOrDeliveryGuess =
    (myGuess?.lockedAt ? myGuess.guessedAlias : null) ||
    incomingOrder?.santaGuessAlias?.trim() ||
    null;
  if (myLockedOrDeliveryGuess && incomingOrder) {
    const actualSantaAlias = getMemberAlias(group, incomingOrder.santaId);
    myGuessStatus = myLockedOrDeliveryGuess === actualSantaAlias ? 'correct' : 'incorrect';
  }

  // Anonymous summary of the gift the viewer sent (never exposes recipient identity!)
  const myAlias = getMemberAlias(group, viewerUserId);
  let outgoingSummary: FinaleStateView['outgoingSummary'] = {
    hasSentGift: false,
    receiverGuessedMe: null,
    deliveryDate: null,
    delivered: false,
    expectedGiftStatus: 'none',
  };
  if (outgoingOrder) {
    const recipientGuessAlias =
      (group.guesses[outgoingOrder.recipientId]?.lockedAt
        ? group.guesses[outgoingOrder.recipientId].guessedAlias
        : null) ||
      outgoingOrder.santaGuessAlias?.trim() ||
      null;
    const delivered = outgoingOrder.stage === 'delivered' || outgoingOrder.stage === 'received';
    const deliveryDate =
      outgoingOrder.stageTimestamps?.delivered ??
      outgoingOrder.stageTimestamps?.received ??
      (delivered ? outgoingOrder.updatedAt : computeExpectedDeliveryIso(outgoingOrder));
    outgoingSummary = {
      hasSentGift: true,
      receiverGuessedMe: recipientGuessAlias ? recipientGuessAlias === myAlias : null,
      deliveryDate,
      delivered,
      expectedGiftStatus: didExpectationMatchGift(outgoingOrder),
    };
  }

  let pairs: FinalePairView[] | null = null;
  let myResult: FinaleStateView['myResult'] = null;

  if (group.finaleUnlocked) {
    pairs = group.assignments.map((assignment, idx) => {
      const santaAlias = getMemberAlias(group, assignment.santaId);
      const order = orders.find(
        (o) => o.santaId === assignment.santaId && o.recipientId === assignment.recipientId,
      );
      const guess = group.guesses[assignment.recipientId];
      const guessedCorrectly = Boolean(guess?.lockedAt && guess.guessedAlias === santaAlias);

      const santaIsSelf = assignment.santaId === viewerUserId;
      const recipientIsSelf = assignment.recipientId === viewerUserId;

      // Strict system-only secrecy: never expose real names or link sender <-> receiver pairs.
      const santaLabel = santaIsSelf ? 'You' : 'Your Secret Santa';
      const recipientLabel = recipientIsSelf ? 'You' : 'Secret Recipient';

      if (recipientIsSelf) {
        myResult = { guessedCorrectly, santaLabel: 'Your Secret Santa' };
      }

      const viewerAlias = getMemberAlias(group, viewerUserId);
      const guessedLabel = guess?.lockedAt
        ? guess.guessedAlias === viewerAlias
          ? 'You'
          : guess.guessedAlias
        : null;

      return {
        orderIndex: idx,
        santaIsSelf,
        santaLabel,
        recipientIsSelf,
        recipientLabel,
        giftName: order?.giftName ?? null,
        guessedLabel,
        guessedCorrectly,
        boxStyle: order?.boxStyle ?? null,
        ribbonStyle: order?.ribbonStyle ?? null,
      };
    });
  }

  return {
    groupId: group.id,
    groupName: group.name,
    status: group.status,
    isOrganiser: group.organiserId === viewerUserId,
    hasReceivedGift,
    hasLockedGuess: Boolean(myGuess?.lockedAt),
    myGuessAlias: myGuess?.lockedAt ? myGuess.guessedAlias : null,
    totalCluesAvailable: hasReceivedGift ? nonEmptyClues.length : 0,
    revealedClues: nonEmptyClues.slice(0, revealedCount).map((text, index) => ({
      index: index + 1,
      text,
    })),
    candidateAliases,
    receivedCount,
    guessedCount,
    memberCount: group.members.length,
    finaleUnlocked: group.finaleUnlocked,
    pairs,
    myResult,
    correctGuessesCount,
    myGuessStatus,
    outgoingSummary,
  };
}
