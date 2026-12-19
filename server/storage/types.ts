import type {
  BoxStyleId,
  DeliveryStage,
  GenderOption,
  GroupStatus,
  RibbonStyleId,
  WishlistItem,
} from '../../shared/types.ts';

export interface UserRecord {
  id: string;
  phone: string; // normalized E.164-like (+...)
  username: string;
  address: string;
  parcelCode: string;
  gender: GenderOption;
  wishlist: WishlistItem[];
  createdAt: string;
  isDemoOwner?: boolean;
}

export interface BlockRecord {
  id: string;
  blockerUserId: string;
  blockedPhone: string;
  createdAt: string;
}

export interface GroupMemberRecord {
  userId: string;
  alias: string; // Never exposed to this member
  joinedAt: string;
}

export interface AssignmentRecord {
  santaId: string;
  recipientId: string;
  revealedAt: string | null;
  genderRevealed: boolean;
  repairedQuietly: boolean;
}

export interface OrderRecord {
  id: string;
  groupId: string;
  santaId: string;
  recipientId: string;
  giftName: string;
  price: number;
  boxStyle: BoxStyleId;
  ribbonStyle: RibbonStyleId;
  note: string;
  clues: string[];
  stage: DeliveryStage;
  createdAt: string;
  updatedAt: string;
  stageTimestamps?: Partial<Record<DeliveryStage, string>>;
  expectedGiftCategory?: string | null;
  expectedGiftGuess?: string | null;
  santaGuessAlias?: string | null;
  paymentMethod?: string | null;
}

export interface GuessRecord {
  receiverUserId: string;
  guessedAlias: string;
  cluesRevealed: number; // 0..3
  lockedAt: string | null;
}

export interface GroupRecord {
  id: string;
  name: string;
  year: number;
  currency: string;
  organiserId: string;
  inviteCode: string;
  status: GroupStatus;
  members: GroupMemberRecord[];
  votes: Record<string, number>; // userId -> secret amount
  budget: number | null;
  assignments: AssignmentRecord[];
  guesses: Record<string, GuessRecord>; // receiverUserId -> record
  finaleClosedByOrganiser: boolean;
  finaleUnlocked: boolean;
  createdAt: string;
}

export interface PairHistoryRecord {
  santaId: string;
  recipientId: string;
  year: number;
  groupId: string;
}

export interface PreviewClaimRecord {
  phone: string;
  otpHash: string; // scrypt salt:hash
  claimedAt: string;
}

export interface DatabaseState {
  version: number;
  users: Record<string, UserRecord>;
  groups: Record<string, GroupRecord>;
  orders: Record<string, OrderRecord>;
  blocks: BlockRecord[];
  history: PairHistoryRecord[];
  previewClaim: PreviewClaimRecord | null;
}
