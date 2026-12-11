import { describe, expect, it } from 'vitest';
import { decideMatch, type NameLevel, type TransferCandidate } from './bank-sms.match';

const NOW = new Date('2026-12-11T05:23:00.000Z');
const HOUR = 3_600_000;
const WINDOW = 48 * HOUR;

function row(
  id: string,
  amount: number,
  senderName: string,
  hoursAgo: number,
  kind: TransferCandidate['kind'] = 'purchase',
): TransferCandidate {
  return {
    kind,
    id,
    amount,
    senderName,
    sentAt: new Date(NOW.getTime() - hoursAgo * HOUR),
  };
}

function decide(
  amount: number | null,
  depositor: string | null,
  candidates: TransferCandidate[],
  level: NameLevel = 'normal',
) {
  return decideMatch({ amount, depositor, now: NOW, windowMs: WINDOW, level, candidates });
}

describe('bank SMS matching', () => {
  const one = row('p1', 50000, '홍길동', 1);

  it('approves the one pending transfer with the same amount and sender name', () => {
    const d = decide(50000, '홍길동님', [one, row('p2', 30000, '김철수', 2)]);
    expect(d.result).toBe('approved');
    expect(d.match?.id).toBe('p1');
    expect(d.matchKind).toBe('exact');
    expect(d.level).toBe('normal');
    expect(d.flag).toEqual([]);
  });

  it('does not approve when the amount differs, and flags the same name', () => {
    const d = decide(30000, '홍길동', [one]);
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.flag.map((c) => c.id)).toEqual(['p1']);
  });

  it('does not approve when the name differs, and flags the same amount', () => {
    const d = decide(50000, '김철수', [one]);
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.flag.map((c) => c.id)).toEqual(['p1']);
  });

  it('does not approve when two transfers match, and flags both', () => {
    const other = row('c1', 50000, '홍길동', 3, 'coupon');
    const d = decide(50000, '홍길동', [one, other]);
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.flag.map((c) => c.id).sort()).toEqual(['c1', 'p1']);
  });

  it('does not approve a match older than the window, and flags it', () => {
    const old = row('old', 50000, '홍길동', 49);
    const d = decide(50000, '홍길동', [old]);
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.flag.map((c) => c.id)).toEqual(['old']);
  });

  it('leaves an unrelated deposit unmatched and flags nothing', () => {
    const d = decide(12000, 'PARK MIN', [one]);
    expect(d).toEqual({
      result: 'unmatched',
      match: null,
      matchKind: null,
      matchScore: null,
      amountDiffers: false,
      level: 'normal',
      flag: [],
    });
  });

  const full = 'Shokhzod Khaydarov Murodjon Ugli';

  it('at high, approves a bank-truncated prefix and not a family name alone', () => {
    const client = row('full', 6100, 'Shokhzod Khaydarov', 1);
    const cut = decide(6100, 'SHOKHZODKHAYDA', [client], 'high');
    expect(cut).toMatchObject({
      result: 'approved',
      matchKind: 'truncated',
      matchScore: 100,
      amountDiffers: false,
      match: { id: 'full' },
    });
    const spaced = decide(6100, 'SHOKHZOD KHAYDAROV', [client], 'high');
    expect(spaced.matchKind).toBe('exact');
    const family = decide(6100, 'KHAYDAROV', [client], 'high');
    expect(family.result).toBe('ambiguous');
    expect(family.match).toBeNull();
    const normal = decide(6100, 'KHAYDAROV', [client], 'normal');
    expect(normal).toMatchObject({
      result: 'approved',
      matchKind: 'partial',
      matchScore: 53,
      match: { id: 'full' },
    });
    const low = decide(6100, 'KHAYDAROV', [client], 'low');
    expect(low.result).toBe('approved');
  });

  it('at normal, approves a first name and a cut-off bank name', () => {
    const first = decide(6100, full, [row('short', 6100, 'Shokhzod', 1)], 'normal');
    expect(first).toMatchObject({
      result: 'approved',
      matchKind: 'partial',
      match: { id: 'short' },
    });
    const cut = decide(
      6100,
      'SHOKHZODKHAYDA',
      [row('full', 6100, 'Shokhzod Khaydarov', 1)],
      'normal',
    );
    expect(cut).toMatchObject({ result: 'approved', matchKind: 'truncated' });
  });

  it('at low, does not approve a name below 20%, and flags the same amount', () => {
    const d = decide(50000, '김철수', [one], 'low');
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.amountDiffers).toBe(false);
    expect(d.flag.map((c) => c.id)).toEqual(['p1']);
  });

  it('at low, approves a deposit within 10% and marks that the amount differs', () => {
    const same = (total: number, paid: number) =>
      decide(paid, '홍길동', [row('p', total, '홍길동', 1)], 'low');
    expect(same(5900, 5500)).toMatchObject({
      result: 'approved',
      amountDiffers: true,
      matchScore: 100,
      match: { id: 'p', amount: 5900 },
    });
    expect(same(5550, 5500).result).toBe('approved');
    expect(same(10000, 9000)).toMatchObject({ result: 'approved', amountDiffers: true });
    expect(same(10000, 11000)).toMatchObject({ result: 'approved', amountDiffers: true });
    expect(same(10000, 10000).amountDiffers).toBe(false);
    expect(same(10000, 8900).match).toBeNull();
    expect(same(10000, 8999).match).toBeNull();
    expect(same(10000, 11001).match).toBeNull();
    expect(decide(5500, '홍길동', [row('p', 5900, '홍길동', 1)], 'normal').match).toBeNull();
    expect(decide(5500, '홍길동', [row('p', 5900, '홍길동', 1)], 'high').match).toBeNull();
  });

  it('at low, leaves two orders inside the band for a person', () => {
    const a = row('a', 10000, '홍길동', 1);
    const b = row('b', 10500, '김철수', 1);
    const d = decide(10000, '홍길동', [a, b], 'low');
    expect(d.result).toBe('ambiguous');
    expect(d.match).toBeNull();
    expect(d.flag.map((c) => c.id).sort()).toEqual(['a', 'b']);
    expect(decide(10000, '홍길동', [a, b], 'normal')).toMatchObject({
      result: 'approved',
      match: { id: 'a' },
      amountDiffers: false,
    });
  });

  it('does not approve a name mismatch at high or normal', () => {
    expect(decide(50000, '김철수', [one], 'high').match).toBeNull();
    expect(decide(50000, '김철수', [one], 'normal').result).toBe('ambiguous');
    expect(decide(50000, '김철수', [one], 'normal').matchKind).toBeNull();
  });

  it('does not approve when two transfers match at the chosen level', () => {
    const a = row('a', 6100, 'Shokhzod Khaydarov', 1);
    const b = row('b', 6100, 'Shokhzod Karimov', 2);
    const normal = decide(6100, 'SHOKHZOD KHAYDAROV MURODJON', [a, b], 'normal');
    expect(normal.result).toBe('ambiguous');
    expect(normal.match).toBeNull();
    expect(normal.flag.map((c) => c.id).sort()).toEqual(['a', 'b']);
    const low = decide(6100, 'OTHER PERSON', [a, b], 'low');
    expect(low.result).toBe('ambiguous');
    expect(low.flag.map((c) => c.id).sort()).toEqual(['a', 'b']);
    const high = decide(6100, 'SHOKHZOD KHAYDAROV', [a, row('other', 6100, 'Kim Park', 1)], 'high');
    expect(high).toMatchObject({ result: 'approved', matchKind: 'exact', match: { id: 'a' } });
  });

  it('does not treat a two-letter cut as a truncation', () => {
    const d = decide(6100, 'SH', [row('full', 6100, 'Shokhzod Khaydarov', 1)], 'high');
    expect(d.match).toBeNull();
  });

  it('does not match a message with no amount or no name', () => {
    expect(decide(null, '홍길동', [one]).result).toBe('unparsed');
    expect(decide(50000, null, [one]).result).toBe('unparsed');
    expect(decide(50000, '   ', [one]).flag).toEqual([]);
  });
});
