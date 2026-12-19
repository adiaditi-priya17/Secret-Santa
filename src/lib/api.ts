import type {
  AuthBootstrapStatus,
  BoxStyleId,
  ExternalWishSuggestion,
  FinaleStateView,
  GenderOption,
  GiftIdea,
  GroupDetailView,
  GroupSummaryView,
  MySantaAssignmentView,
  OrderView,
  PrivateBlockView,
  RibbonStyleId,
  UserProfileView,
  WishlistItem,
} from '../../shared/types.ts';

let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : 'Something went wrong. Please try again.';
    throw new ApiError(res.status, message);
  }

  return data as T;
}

export const api = {
  authStatus: () => request<AuthBootstrapStatus>('/api/auth/status'),
  claimPreview: (phone: string, code: string) =>
    request<{ token: string; user: UserProfileView }>('/api/auth/claim-preview', {
      method: 'POST',
      body: JSON.stringify({ phone, code }),
    }),
  requestOtp: (phone: string) =>
    request<{
      ok: boolean;
      message: string;
      challengeId?: string | null;
      expiresInSeconds?: number;
      previewCode?: string;
    }>('/api/auth/request-otp', {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  verifyOtp: (phone: string, code: string, challengeId?: string | null) =>
    request<{ token: string; user: UserProfileView }>('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ phone, code, challengeId: challengeId ?? null }),
    }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getMe: () => request<UserProfileView>('/api/me'),
  updateMe: (payload: { username: string; address: string; gender: GenderOption }) =>
    request<UserProfileView>('/api/me', { method: 'PUT', body: JSON.stringify(payload) }),

  getBlocks: () => request<PrivateBlockView[]>('/api/blocks'),
  addBlock: (phone: string) =>
    request<PrivateBlockView>('/api/blocks', { method: 'POST', body: JSON.stringify({ phone }) }),
  removeBlock: (blockId: string) =>
    request<{ ok: boolean }>(`/api/blocks/${encodeURIComponent(blockId)}`, { method: 'DELETE' }),

  getWishlist: () => request<WishlistItem[]>('/api/wishlist'),
  getWishlistSuggestions: (params: { q?: string; category?: string; limit?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.q?.trim()) sp.set('q', params.q.trim());
    if (params.category?.trim()) sp.set('category', params.category.trim());
    if (params.limit) sp.set('limit', String(params.limit));
    const qs = sp.toString();
    return request<{ suggestions: ExternalWishSuggestion[]; sourcesUsed: string[] }>(
      `/api/wishlist/suggestions${qs ? `?${qs}` : ''}`,
    );
  },
  addWish: (payload: { name: string; price: number; note: string; image: string }) =>
    request<WishlistItem>('/api/wishlist', { method: 'POST', body: JSON.stringify(payload) }),
  updateWish: (id: string, payload: { name: string; price: number; note: string; image: string }) =>
    request<WishlistItem>(`/api/wishlist/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteWish: (id: string) =>
    request<{ ok: boolean }>(`/api/wishlist/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  getGroups: () => request<GroupSummaryView[]>('/api/groups'),
  createGroup: (name: string, currency: '$' | '£' | '€') =>
    request<GroupDetailView>('/api/groups', {
      method: 'POST',
      body: JSON.stringify({ name, currency }),
    }),
  joinGroup: (code: string) =>
    request<GroupDetailView>('/api/groups/join', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  getGroup: (groupId: string) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}`),
  addMemberByPhone: (groupId: string, phone: string) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}/members`, {
      method: 'POST',
      body: JSON.stringify({ phone }),
    }),
  openVoting: (groupId: string) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}/voting/open`, {
      method: 'POST',
    }),
  castVote: (groupId: string, amount: number) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}/voting/cast`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),
  closeVoting: (groupId: string) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}/voting/close`, {
      method: 'POST',
    }),
  runDraw: (groupId: string) =>
    request<GroupDetailView>(`/api/groups/${encodeURIComponent(groupId)}/draw`, {
      method: 'POST',
    }),
  leaveGroup: (groupId: string) =>
    request<{ ok: boolean; message: string }>(`/api/groups/${encodeURIComponent(groupId)}/leave`, {
      method: 'POST',
    }),
  removeMember: (groupId: string, memberId: string) =>
    request<GroupDetailView>(
      `/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(memberId)}/remove`,
      { method: 'POST' },
    ),

  getSantaAssignments: () => request<MySantaAssignmentView[]>('/api/santa'),
  revealRecipient: (groupId: string) =>
    request<MySantaAssignmentView>(`/api/groups/${encodeURIComponent(groupId)}/reveal`, {
      method: 'POST',
    }),
  revealRecipientGender: (groupId: string) =>
    request<MySantaAssignmentView>(`/api/groups/${encodeURIComponent(groupId)}/recipient-gender`, {
      method: 'POST',
    }),
  suggestGiftIdeas: (groupId: string, extraVibe: string) =>
    request<{ ideas: GiftIdea[] }>(`/api/groups/${encodeURIComponent(groupId)}/gift-ideas`, {
      method: 'POST',
      body: JSON.stringify({ extraVibe }),
    }),
  placeOrder: (
    groupId: string,
    payload: {
      giftName: string;
      price: number;
      boxStyle: BoxStyleId;
      ribbonStyle: RibbonStyleId;
      note: string;
      clues: string[];
      paymentMethod?: string;
    },
  ) =>
    request<MySantaAssignmentView>(`/api/groups/${encodeURIComponent(groupId)}/order`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateClues: (groupId: string, clues: string[]) =>
    request<MySantaAssignmentView>(`/api/groups/${encodeURIComponent(groupId)}/order/clues`, {
      method: 'PUT',
      body: JSON.stringify({ clues }),
    }),

  getDeliveries: () => request<{ sending: OrderView[]; receiving: OrderView[] }>('/api/deliveries'),
  advanceDelivery: (orderId: string) =>
    request<OrderView>(`/api/deliveries/${encodeURIComponent(orderId)}/advance`, {
      method: 'POST',
    }),
  receiveDelivery: (orderId: string) =>
    request<OrderView>(`/api/deliveries/${encodeURIComponent(orderId)}/receive`, {
      method: 'POST',
    }),
  saveDeliveryExpectation: (orderId: string, payload: { category: string; note: string }) =>
    request<OrderView>(`/api/deliveries/${encodeURIComponent(orderId)}/expectation`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveDeliverySantaGuess: (orderId: string, alias: string) =>
    request<OrderView>(`/api/deliveries/${encodeURIComponent(orderId)}/santa-guess`, {
      method: 'POST',
      body: JSON.stringify({ alias }),
    }),

  getFinaleList: () => request<FinaleStateView[]>('/api/finale'),
  revealClue: (groupId: string) =>
    request<FinaleStateView>(`/api/groups/${encodeURIComponent(groupId)}/finale/clue`, {
      method: 'POST',
    }),
  lockGuess: (groupId: string, alias: string) =>
    request<FinaleStateView>(`/api/groups/${encodeURIComponent(groupId)}/finale/guess`, {
      method: 'POST',
      body: JSON.stringify({ alias }),
    }),
  closeGuessing: (groupId: string) =>
    request<FinaleStateView>(`/api/groups/${encodeURIComponent(groupId)}/finale/close`, {
      method: 'POST',
    }),
};
