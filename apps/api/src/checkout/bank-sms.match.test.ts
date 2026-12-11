import { describe, expect, it } from 'vitest';
import { decideMatch, type TransferCandidate } from './bank-sms.match';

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

function decide(amount: number | null, depositor: string | null, candidates: TransferCandidate[]) {
  return decideMatch({ amount, depositor, now: NOW, windowMs: WINDOW, candidates });
}

describe('bank SMS matching', () => {
  const one = row('p1', 50000, '홍길동', 1);

  it('approves the one pending transfer with the same amount and sender name', () => {
    const d = decide(50000, '홍길동님', [one, row('p2', 30000, '김철수', 2)]);
    expect(d.result).toBe('approved');
    expect(d.match?.id).toBe('p1');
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
    expect(d).toEqual({ result: 'unmatched', match: null, flag: [] });
  });

  it('does not match a message with no amount or no name', () => {
    expect(decide(null, '홍길동', [one]).result).toBe('unparsed');
    expect(decide(50000, null, [one]).result).toBe('unparsed');
    expect(decide(50000, '   ', [one]).flag).toEqual([]);
  });
});
