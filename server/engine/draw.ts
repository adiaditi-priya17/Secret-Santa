import crypto from 'node:crypto';

export type RandomIntFn = (maxExclusive: number) => number;

const defaultRandomInt: RandomIntFn = (maxExclusive) => {
  if (maxExclusive <= 1) return 0;
  return crypto.randomInt(0, maxExclusive);
};

const WINTER_PREFIXES = [
  'PS', // Pine Star
  'SN', // Snow
  'FR', // Frost
  'IC', // Ice
  'WN', // Winter
  'GL', // Glow
  'BR', // Birch
  'EV', // Evergreen
  'SL', // Sleigh
  'HT', // Hearth
  'NL', // North Light
  'CR', // Cedar
  'TW', // Twilight
  'AL', // Alpine
  'MT', // Mistletoe
  'HL', // Holly
  'NR', // Nordic
  'CY', // Cozy
];

export function pairKey(santaId: string, recipientId: string): string {
  return `${santaId}->${recipientId}`;
}

export function normalizePhone(raw: string): string {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return '';
  return hasPlus ? `+${digits}` : `+${digits}`;
}

export function isValidPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 7 && digits.length <= 15;
}

export function maskPhone(normalized: string): string {
  const digits = normalized.replace(/\D/g, '');
  const last4 = digits.slice(-4).padStart(4, '•');
  return `Ending in ${last4}`;
}

export function generateParcelCode(randomInt: RandomIntFn = defaultRandomInt): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pick = (len: number) => {
    let out = '';
    for (let i = 0; i < len; i += 1) {
      out += alphabet[randomInt(alphabet.length)];
    }
    return out;
  };
  return `PCL-${pick(4)}-${pick(3)}`;
}

export function generateInviteCode(randomInt: RandomIntFn = defaultRandomInt): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i += 1) {
    out += alphabet[randomInt(alphabet.length)];
  }
  return out;
}

export function generateWinterAlias(
  existingAliases: ReadonlySet<string>,
  randomInt: RandomIntFn = defaultRandomInt,
): string {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const prefix = WINTER_PREFIXES[randomInt(WINTER_PREFIXES.length)];
    const num = 100 + randomInt(900);
    const candidate = `${prefix}${num}`;
    if (!existingAliases.has(candidate)) {
      return candidate;
    }
  }
  // Guaranteed deterministic fallback if namespace is crowded
  let n = 1000;
  while (existingAliases.has(`WN${n}`)) {
    n += 1;
  }
  return `WN${n}`;
}

export function computeMedianBudget(votes: readonly number[]): number {
  if (votes.length === 0) {
    throw new Error('At least one vote is required to compute a budget.');
  }
  const sorted = [...votes].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return Math.round(sorted[mid]);
  }
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function shuffleInPlace<T>(items: T[], randomInt: RandomIntFn): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

export interface DrawPair {
  santaId: string;
  recipientId: string;
}

/**
 * Exact bipartite perfect matching using randomized Kuhn's augmenting paths.
 * Guarantees:
 * - Every member gives to exactly one member and receives from exactly one member.
 * - No self-draws.
 * - No edge listed in `forbiddenPairs` (prior years across all groups + private blocks).
 * - Returns null if and only if no valid draw exists.
 */
export function computeValidDraw(
  memberIds: readonly string[],
  forbiddenPairs: ReadonlySet<string>,
  randomInt: RandomIntFn = defaultRandomInt,
): DrawPair[] | null {
  const unique = Array.from(new Set(memberIds));
  const n = unique.length;
  if (n < 2) return null;

  const order = shuffleInPlace([...unique], randomInt);
  const adjacency = new Map<string, string[]>();

  for (const santa of order) {
    const allowed: string[] = [];
    for (const recipient of unique) {
      if (recipient === santa) continue;
      if (forbiddenPairs.has(pairKey(santa, recipient))) continue;
      allowed.push(recipient);
    }
    if (allowed.length === 0) return null;
    shuffleInPlace(allowed, randomInt);
    adjacency.set(santa, allowed);
  }

  // matchRecipient[recipientId] = santaId
  const matchRecipient = new Map<string, string>();

  const tryAugment = (santa: string, visited: Set<string>): boolean => {
    const neighbors = adjacency.get(santa) ?? [];
    for (const recipient of neighbors) {
      if (visited.has(recipient)) continue;
      visited.add(recipient);
      const currentSanta = matchRecipient.get(recipient);
      if (!currentSanta || tryAugment(currentSanta, visited)) {
        matchRecipient.set(recipient, santa);
        return true;
      }
    }
    return false;
  };

  for (const santa of order) {
    const visited = new Set<string>();
    if (!tryAugment(santa, visited)) {
      return null;
    }
  }

  const result: DrawPair[] = [];
  for (const [recipientId, santaId] of matchRecipient.entries()) {
    result.push({ santaId, recipientId });
  }
  return result;
}

export interface LockedAssignment {
  santaId: string;
  recipientId: string;
  /** True once a gift has been placed/sent — must never be altered on repair. */
  locked: boolean;
}

export type RepairFailureReason =
  | 'too_few_members'
  | 'gift_already_sent_to_dropout'
  | 'dropout_already_sent_gift'
  | 'no_valid_repair';

export type RepairResult =
  | {
      ok: true;
      assignments: DrawPair[];
      changedSantaIds: string[];
    }
  | {
      ok: false;
      reason: RepairFailureReason;
    };

interface FlowEdge {
  to: number;
  rev: number;
  cap: number;
  cost: number;
}

/**
 * Exact minimum-cost maximum bipartite matching (SPFA successive shortest paths)
 * for repairing a draw after a member drops out.
 *
 * - Never changes any locked (already-sent) gift.
 * - Never introduces a self-draw or forbidden pair (prior repeat or private block).
 * - Minimizes the exact number of Santa assignments that change.
 */
export function repairDrawAfterDropout(
  remainingMemberIds: readonly string[],
  droppedMemberId: string,
  currentAssignments: readonly LockedAssignment[],
  forbiddenPairs: ReadonlySet<string>,
  randomInt: RandomIntFn = defaultRandomInt,
): RepairResult {
  const remaining = Array.from(new Set(remainingMemberIds)).filter((id) => id !== droppedMemberId);
  const remainingSet = new Set(remaining);

  if (remaining.length < 2) {
    return { ok: false, reason: 'too_few_members' };
  }

  for (const item of currentAssignments) {
    if (item.locked && item.recipientId === droppedMemberId) {
      return { ok: false, reason: 'gift_already_sent_to_dropout' };
    }
    if (item.locked && item.santaId === droppedMemberId) {
      return { ok: false, reason: 'dropout_already_sent_gift' };
    }
  }

  const lockedPairs: DrawPair[] = [];
  const lockedSantas = new Set<string>();
  const lockedRecipients = new Set<string>();
  const previousRecipientBySanta = new Map<string, string>();

  for (const item of currentAssignments) {
    if (!remainingSet.has(item.santaId) || !remainingSet.has(item.recipientId)) {
      continue;
    }
    previousRecipientBySanta.set(item.santaId, item.recipientId);
    if (item.locked) {
      lockedPairs.push({ santaId: item.santaId, recipientId: item.recipientId });
      lockedSantas.add(item.santaId);
      lockedRecipients.add(item.recipientId);
    }
  }

  const freeSantas = shuffleInPlace(
    remaining.filter((id) => !lockedSantas.has(id)),
    randomInt,
  );
  const freeRecipients = shuffleInPlace(
    remaining.filter((id) => !lockedRecipients.has(id)),
    randomInt,
  );

  const k = freeSantas.length;
  if (k !== freeRecipients.length) {
    return { ok: false, reason: 'no_valid_repair' };
  }

  if (k === 0) {
    return { ok: true, assignments: lockedPairs, changedSantaIds: [] };
  }

  const source = 0;
  const santaOffset = 1;
  const recipientOffset = 1 + k;
  const sink = 1 + 2 * k;
  const nodeCount = sink + 1;

  const graph: FlowEdge[][] = Array.from({ length: nodeCount }, () => []);
  const addEdge = (from: number, to: number, cap: number, cost: number) => {
    const fwd: FlowEdge = { to, rev: graph[to].length, cap, cost };
    const bwd: FlowEdge = { to: from, rev: graph[from].length, cap: 0, cost: -cost };
    graph[from].push(fwd);
    graph[to].push(bwd);
  };

  for (let i = 0; i < k; i += 1) {
    addEdge(source, santaOffset + i, 1, 0);
    addEdge(recipientOffset + i, sink, 1, 0);
  }

  for (let i = 0; i < k; i += 1) {
    const santa = freeSantas[i];
    const prevRecipient = previousRecipientBySanta.get(santa);
    for (let j = 0; j < k; j += 1) {
      const recipient = freeRecipients[j];
      if (santa === recipient) continue;
      if (forbiddenPairs.has(pairKey(santa, recipient))) continue;
      const cost = prevRecipient === recipient ? 0 : 1;
      addEdge(santaOffset + i, recipientOffset + j, 1, cost);
    }
  }

  let flow = 0;
  const INF = 1e9;

  while (flow < k) {
    const dist = new Array<number>(nodeCount).fill(INF);
    const inQueue = new Array<boolean>(nodeCount).fill(false);
    const prevNode = new Array<number>(nodeCount).fill(-1);
    const prevEdge = new Array<number>(nodeCount).fill(-1);
    const queue: number[] = [source];
    dist[source] = 0;
    inQueue[source] = true;

    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      inQueue[u] = false;
      for (let ei = 0; ei < graph[u].length; ei += 1) {
        const edge = graph[u][ei];
        if (edge.cap > 0 && dist[u] + edge.cost < dist[edge.to]) {
          dist[edge.to] = dist[u] + edge.cost;
          prevNode[edge.to] = u;
          prevEdge[edge.to] = ei;
          if (!inQueue[edge.to]) {
            queue.push(edge.to);
            inQueue[edge.to] = true;
          }
        }
      }
    }

    if (dist[sink] === INF) {
      return { ok: false, reason: 'no_valid_repair' };
    }

    let cur = sink;
    while (cur !== source) {
      const u = prevNode[cur];
      const ei = prevEdge[cur];
      const edge = graph[u][ei];
      edge.cap -= 1;
      graph[cur][edge.rev].cap += 1;
      cur = u;
    }
    flow += 1;
  }

  const assignments: DrawPair[] = [...lockedPairs];
  const changedSantaIds: string[] = [];

  for (let i = 0; i < k; i += 1) {
    const santa = freeSantas[i];
    const u = santaOffset + i;
    for (const edge of graph[u]) {
      if (edge.to >= recipientOffset && edge.to < sink && edge.cap === 0) {
        const recipient = freeRecipients[edge.to - recipientOffset];
        assignments.push({ santaId: santa, recipientId: recipient });
        const prev = currentAssignments.find((a) => a.santaId === santa)?.recipientId;
        if (prev !== recipient) {
          changedSantaIds.push(santa);
        }
        break;
      }
    }
  }

  return { ok: true, assignments, changedSantaIds };
}

/**
 * Masks the caller's own winter alias so no API payload ever leaks it.
 */
export function publicMemberLabel(memberUserId: string, alias: string, viewerUserId: string): string {
  return memberUserId === viewerUserId ? 'You' : alias;
}
