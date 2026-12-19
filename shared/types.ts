export type GenderOption = 'female' | 'male' | 'non_binary' | 'prefer_not_to_say';

export type GroupStatus = 'gathering' | 'voting' | 'drawn' | 'finale';

export type DeliveryStage = 'placed' | 'wrapped' | 'on_sleigh' | 'delivered' | 'received';

export type BoxStyleId = 'midnight_pine' | 'holly_crimson' | 'candle_gold' | 'frost_ivory' | 'deep_plum';

export type RibbonStyleId = 'satin_gold' | 'velvet_ruby' | 'pine_emerald' | 'champagne_cream';

export type GiftPresetId =
  | 'photo_mug'
  | 'photo_scarf'
  | 'photo_candle'
  | 'photo_teapot'
  | 'art_book'
  | 'art_journal'
  | 'art_cocoa'
  | 'art_vinyl';

export interface WishlistItem {
  id: string;
  name: string;
  price: number;
  note: string;
  image: string; // preset:<id> | /src/assets/images/... | https://...
  createdAt: string;
}

export interface UserProfileView {
  id: string;
  username: string;
  phoneMasked: string;
  phone: string;
  address: string;
  parcelCode: string;
  gender: GenderOption;
  wishlistCount: number;
}

export interface PrivateBlockView {
  id: string;
  maskedPhone: string;
  createdAt: string;
}

export interface GroupMemberView {
  memberId: string;
  isSelf: boolean;
  /** Always "You" when isSelf is true; never reveals the user's own winter alias. */
  displayLabel: string;
  isOrganiser: boolean;
  hasVoted: boolean;
  hasSentGift: boolean;
  hasReceivedGift: boolean;
  hasLockedGuess: boolean;
  joinedAt: string;
}

export interface GroupSummaryView {
  id: string;
  name: string;
  year: number;
  currency: string;
  status: GroupStatus;
  inviteCode: string;
  memberCount: number;
  isOrganiser: boolean;
  budget: number | null;
  voteCount: number;
  myVote: number | null;
  hasRevealedRecipient: boolean;
  hasSentGift: boolean;
  incomingStage: DeliveryStage | null;
  hasLockedGuess: boolean;
  finaleUnlocked: boolean;
  readyForFinaleCount: number;
}

export interface GroupDetailView extends GroupSummaryView {
  members: GroupMemberView[];
  /** Number of members who have started/completed receipt & guess. */
  receivedCount: number;
  guessedCount: number;
  createdAt: string;
}

export interface GiftIdea {
  title: string;
  estimatedPrice: number;
  reason: string;
  imageUrl?: string;
  buyUrl?: string;
  sourceLabel?: string;
  category?: string;
  rating?: number;
}

export interface ExternalWishSuggestion {
  id: string;
  title: string;
  price: number;
  note: string;
  imageUrl: string;
  buyUrl: string;
  sourceLabel: string;
  category: string;
  rating?: number;
}

export interface OrderView {
  id: string;
  groupId: string;
  groupName: string;
  currency: string;
  direction: 'sending' | 'receiving';
  /** For sending: recipient alias. For receiving: "Your Secret Santa" until finale unlocks. */
  counterpartyLabel: string;
  parcelCode: string;
  /** Hidden (null) for receiving parcels until the receiver taps "I got it!" */
  giftName: string | null;
  price: number | null;
  boxStyle: BoxStyleId;
  ribbonStyle: RibbonStyleId;
  /** Hidden (null) for receiving parcels until unwrapped. */
  note: string | null;
  stage: DeliveryStage;
  cluesCount: number;
  createdAt: string;
  updatedAt: string;
  /** Estimated arrival ISO date string for the Flipkart/Amazon-style delivery tracker. */
  expectedDeliveryDate?: string;
  /** Recorded ISO timestamps for each milestone reached. */
  stageTimestamps?: Partial<Record<DeliveryStage, string>>;
  /** Receiver-only prediction from the Wrapped -> On the Sleigh popup. */
  expectedGiftCategory?: string | null;
  expectedGiftGuess?: string | null;
  /** Receiver-only candidate winter aliases (never self) for guessing Santa. */
  candidateAliases?: string[];
  /** Receiver-only alias guessed for this parcel's Santa. */
  santaGuessAlias?: string | null;
  /**
   * Receiver-only verdict strictly limited to true/false once stage === 'received'.
   * Never reveals the actual Santa's alias or name.
   */
  santaGuessCorrect?: boolean | null;
  /** Optional non-sensitive payment method label chosen during demo checkout (never card numbers/CVV). */
  paymentMethod?: string | null;
}

export interface MySantaAssignmentView {
  groupId: string;
  groupName: string;
  currency: string;
  budget: number;
  revealed: boolean;
  recipientAlias: string | null;
  recipientParcelCode: string | null;
  recipientWishlist: WishlistItem[];
  genderRevealed: boolean;
  recipientGenderLabel: string | null;
  order: OrderView | null;
  clues: string[];
  cluesLockedByReceiver: boolean;
  repairedQuietly: boolean;
}

export interface FinaleClueView {
  index: number;
  text: string;
}

export interface FinalePairView {
  orderIndex: number;
  santaIsSelf: boolean;
  santaLabel: string; // "You (Maya)" or "WN612 (Hannah)"
  recipientIsSelf: boolean;
  recipientLabel: string;
  giftName: string | null;
  guessedLabel: string | null;
  guessedCorrectly: boolean;
  boxStyle: BoxStyleId | null;
  ribbonStyle: RibbonStyleId | null;
}

export interface FinaleStateView {
  groupId: string;
  groupName: string;
  status: GroupStatus;
  isOrganiser: boolean;
  hasReceivedGift: boolean;
  hasLockedGuess: boolean;
  myGuessAlias: string | null;
  totalCluesAvailable: number;
  revealedClues: FinaleClueView[];
  candidateAliases: string[]; // Never includes the caller's own alias
  receivedCount: number;
  guessedCount: number;
  memberCount: number;
  finaleUnlocked: boolean;
  pairs: FinalePairView[] | null; // Strictly null until finaleUnlocked === true
  myResult: {
    guessedCorrectly: boolean;
    santaLabel: string;
  } | null;
  /** Pure aggregate count of members in this group who guessed their Santa right (no identities). */
  correctGuessesCount?: number;
  /** Viewer's own guess outcome without revealing their Santa's identity. */
  myGuessStatus?: 'correct' | 'incorrect' | 'pending';
  /** Anonymous summary about the gift the viewer sent in this group (no receiver identity). */
  outgoingSummary?: {
    hasSentGift: boolean;
    receiverGuessedMe: boolean | null;
    deliveryDate: string | null;
    delivered: boolean;
    expectedGiftStatus: 'matched' | 'surprise' | 'none';
  };
}

export interface AuthBootstrapStatus {
  previewSetupRequired: boolean;
}

export const DELIVERY_STAGES: DeliveryStage[] = [
  'placed',
  'wrapped',
  'on_sleigh',
  'delivered',
  'received',
];

export const DELIVERY_STAGE_LABELS: Record<DeliveryStage, string> = {
  placed: 'Placed',
  wrapped: 'Wrapped',
  on_sleigh: 'On the Sleigh',
  delivered: 'Delivered',
  received: 'Received',
};

export const GIFT_IMAGES: Record<string, string> = {
  photo_mug: '/src/assets/images/gift_ceramic_mug_1797527079500.jpg',
  photo_scarf: '/src/assets/images/gift_wool_scarf_1797527081120.jpg',
  photo_candle: '/src/assets/images/gift_amber_candle_1797527081754.jpg',
  photo_teapot: '/src/assets/images/gift_cast_teapot_1797527082262.jpg',
};
