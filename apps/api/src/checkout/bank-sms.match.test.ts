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
      level: 'normal',
      flag: [],
    });
  });

  const full = 'Shokhzod Khaydarov Murodjon Ugli';

  it('at high, approves a bank-truncated prefix and rejects a shorter client name', () => {
    const client = row('full', 6100, 'Shokhzod Khaydarov', 1);
    const cut = decide(6100, 'SHOKHZODKHAYDA', [client], 'high');
    expect(cut).toMatchObject({
      result: 'approved',
      matchKind: 'truncated',
      match: { id: 'full' },
    });
    const spaced = decide(6100, 'SHOKHZOD KHAYDAROV', [client], 'high');
    expect(spaced.matchKind).toBe('exact');
    const partial = decide(6100, full, [row('short', 6100, 'Shokhzod', 1)], 'high');
    expect(partial.result).toBe('ambiguous');
    expect(partial.match).toBeNull();
    expect(partial.matchKind).toBeNull();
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

  it('at low, approves the one amount even when the name differs, and marks it', () => {
    const d = decide(50000, '김철수', [one], 'low');
    expect(d).toMatchObject({
      result: 'approved',
      matchKind: 'name_mismatch',
      level: 'low',
      match: { id: 'p1' },
      flag: [],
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
