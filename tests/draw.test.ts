import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMedianBudget,
  computeValidDraw,
  generateWinterAlias,
  pairKey,
  publicMemberLabel,
  repairDrawAfterDropout,
  type LockedAssignment,
} from '../server/engine/draw.ts';

function seededRng(seed: number) {
  let state = seed >>> 0;
  return (maxExclusive: number): number => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state % maxExclusive;
  };
}

describe('Secret Santa draw engine', () => {
  it('creates a valid bijection with no self-draws for various group sizes', () => {
    for (const size of [2, 3, 5, 12, 28]) {
      const members = Array.from({ length: size }, (_, i) => `u${i + 1}`);
      const draw = computeValidDraw(members, new Set(), seededRng(size * 97));
      assert.ok(draw, `Expected valid draw for size ${size}`);
      assert.equal(draw.length, size);

      const santas = new Set(draw.map((p) => p.santaId));
      const recipients = new Set(draw.map((p) => p.recipientId));
      assert.equal(santas.size, size);
      assert.equal(recipients.size, size);
      for (const pair of draw) {
        assert.notEqual(pair.santaId, pair.recipientId, 'Self-draw occurred');
      }
    }
  });

  it('returns null for fewer than 2 members', () => {
    assert.equal(computeValidDraw([], new Set()), null);
    assert.equal(computeValidDraw(['only-one'], new Set()), null);
  });

  it('prevents cross-year repeats across a 3-person group and fails cleanly on year 3', () => {
    const members = ['A', 'B', 'C'];
    const forbidden = new Set<string>();

    const year1 = computeValidDraw(members, forbidden, seededRng(11));
    assert.ok(year1);
    for (const p of year1) forbidden.add(pairKey(p.santaId, p.recipientId));

    const year2 = computeValidDraw(members, forbidden, seededRng(22));
    assert.ok(year2);
    for (const p of year2) {
      assert.equal(forbidden.has(pairKey(p.santaId, p.recipientId)), false, 'Repeated pair in year 2');
      forbidden.add(pairKey(p.santaId, p.recipientId));
    }

    const year3 = computeValidDraw(members, forbidden, seededRng(33));
    assert.equal(year3, null, 'Year 3 should be impossible for 3 people without repeats');
  });

  it('prevents repeats across different groups and respects private blocks', () => {
    const members = ['A', 'B', 'C', 'D'];
    // A gifted B last year in another group; A privately blocked C (both directions).
    const forbidden = new Set<string>([pairKey('A', 'B'), pairKey('A', 'C'), pairKey('C', 'A')]);

    for (let s = 1; s <= 15; s += 1) {
      const draw = computeValidDraw(members, forbidden, seededRng(s * 13));
      assert.ok(draw);
      for (const p of draw) {
        assert.equal(forbidden.has(pairKey(p.santaId, p.recipientId)), false);
      }
      const aPair = draw.find((p) => p.santaId === 'A');
      assert.equal(aPair?.recipientId, 'D');
    }
  });

  it('detects impossible draws caused by private blocks (Hall condition)', () => {
    const members = ['A', 'B', 'C'];
    // A blocks both B and C
    const forbidden = new Set<string>([
      pairKey('A', 'B'),
      pairKey('B', 'A'),
      pairKey('A', 'C'),
      pairKey('C', 'A'),
    ]);
    assert.equal(computeValidDraw(members, forbidden, seededRng(7)), null);
  });

  it('repairs a dropout with a single stitch when A -> B is allowed', () => {
    const current: LockedAssignment[] = [
      { santaId: 'A', recipientId: 'D', locked: false },
      { santaId: 'D', recipientId: 'B', locked: false },
      { santaId: 'B', recipientId: 'C', locked: true }, // sent gift!
      { santaId: 'C', recipientId: 'A', locked: false },
    ];
    const remaining = ['A', 'B', 'C'];
    const repaired = repairDrawAfterDropout(remaining, 'D', current, new Set(), seededRng(5));
    assert.equal(repaired.ok, true);
    if (repaired.ok) {
      assert.deepEqual(repaired.changedSantaIds, ['A']);
      const map = new Map(repaired.assignments.map((p) => [p.santaId, p.recipientId]));
      assert.equal(map.get('A'), 'B');
      assert.equal(map.get('B'), 'C'); // untouched locked gift
      assert.equal(map.get('C'), 'A'); // untouched unlocked gift
    }
  });

  it('repairs a dropout with minimal swap when A -> B is forbidden, keeping locked gifts intact', () => {
    const current: LockedAssignment[] = [
      { santaId: 'A', recipientId: 'E', locked: false },
      { santaId: 'E', recipientId: 'B', locked: false },
      { santaId: 'B', recipientId: 'C', locked: true }, // locked sent gift
      { santaId: 'C', recipientId: 'D', locked: false },
      { santaId: 'D', recipientId: 'A', locked: false },
    ];
    const forbidden = new Set<string>([pairKey('A', 'B')]);
    const remaining = ['A', 'B', 'C', 'D'];
    const repaired = repairDrawAfterDropout(remaining, 'E', current, forbidden, seededRng(19));
    assert.equal(repaired.ok, true);
    if (repaired.ok) {
      const map = new Map(repaired.assignments.map((p) => [p.santaId, p.recipientId]));
      assert.equal(map.get('B'), 'C', 'Locked sent gift must never change');
      assert.notEqual(map.get('A'), 'B', 'Forbidden repeat must not be assigned');
      assert.equal(repaired.changedSantaIds.length, 2, 'Should swap minimally with only 2 changes');
      assert.equal(new Set(map.values()).size, 4);
      for (const [s, r] of map.entries()) {
        assert.notEqual(s, r);
      }
    }
  });

  it('refuses to overwrite a sent gift when repairing a dropout', () => {
    // Only way to avoid A -> B is changing C -> A, which is locked.
    const current: LockedAssignment[] = [
      { santaId: 'A', recipientId: 'D', locked: false },
      { santaId: 'D', recipientId: 'B', locked: false },
      { santaId: 'B', recipientId: 'C', locked: true },
      { santaId: 'C', recipientId: 'A', locked: true },
    ];
    const forbidden = new Set<string>([pairKey('A', 'B')]);
    const repaired = repairDrawAfterDropout(['A', 'B', 'C'], 'D', current, forbidden, seededRng(3));
    assert.equal(repaired.ok, false);
    if (!repaired.ok) {
      assert.equal(repaired.reason, 'no_valid_repair');
    }
  });

  it('never alters a gift already sent to or by the dropped member', () => {
    const sentToDropout: LockedAssignment[] = [
      { santaId: 'A', recipientId: 'D', locked: true },
      { santaId: 'D', recipientId: 'B', locked: false },
      { santaId: 'B', recipientId: 'A', locked: false },
    ];
    const res1 = repairDrawAfterDropout(['A', 'B'], 'D', sentToDropout, new Set());
    assert.equal(res1.ok, false);
    if (!res1.ok) assert.equal(res1.reason, 'gift_already_sent_to_dropout');

    const sentByDropout: LockedAssignment[] = [
      { santaId: 'A', recipientId: 'D', locked: false },
      { santaId: 'D', recipientId: 'B', locked: true },
      { santaId: 'B', recipientId: 'A', locked: false },
    ];
    const res2 = repairDrawAfterDropout(['A', 'B'], 'D', sentByDropout, new Set());
    assert.equal(res2.ok, false);
    if (!res2.ok) assert.equal(res2.reason, 'dropout_already_sent_gift');
  });

  it('computes fair median budget for odd and even counts', () => {
    assert.equal(computeMedianBudget([50, 20, 35]), 35);
    assert.equal(computeMedianBudget([10, 20, 30, 100]), 25);
    assert.equal(computeMedianBudget([45]), 45);
    assert.equal(computeMedianBudget([15, 20]), 18);
  });

  it('generates unique winter aliases and hides a member alias from themselves', () => {
    const used = new Set<string>();
    const rng = seededRng(101);
    for (let i = 0; i < 40; i += 1) {
      const alias = generateWinterAlias(used, rng);
      assert.match(alias, /^[A-Z]{2}\d{3}$/);
      assert.equal(used.has(alias), false);
      used.add(alias);
    }
    assert.equal(publicMemberLabel('u1', 'PS145', 'u1'), 'You');
    assert.equal(publicMemberLabel('u1', 'PS145', 'u2'), 'PS145');
  });
});
