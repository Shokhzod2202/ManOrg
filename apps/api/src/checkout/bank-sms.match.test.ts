import { describe, expect, it } from 'vitest';
import { decideMatch, type NameLevel, type TransferCandidate } from './bank-sms.match';

const NOW = new Date('2026-12-24T08:18:00.000Z');
const MINUTE = 60_000;
const WINDOW = 48 * 60 * MINUTE;

/** A transfer marked sent this many minutes before the deposit (negative: after it). */
function row(
  id: string,
  amount: number,
  senderName: string,
  minutesAgo = 0.5,
  kind: TransferCandidate['kind'] = 'purchase',
): TransferCandidate {
  return { kind, id, amount, senderName, sentAt: new Date(NOW.getTime() - minutesAgo * MINUTE) };
}

function decide(
  amount: number | null,
  depositor: string | null,
  candidates: TransferCandidate[],
  level: NameLevel = 'normal',
) {
  return decideMatch({ amount, depositor, now: NOW, windowMs: WINDOW, level, candidates });
}

/**
 * Decided 2026-12-24 (owner): Low name 0%, amount 95%, 5 minutes; Normal name 30%, amount 95%,
 * 2 minutes; High name 50%, exact amount, 1 minute.
 */
describe('bank SMS matching', () => {
  const one = row('p1', 50000, '홍길동');

  it('matches a bank name the store remembered for the client (owner decision 2)', () => {
    const known = { ...row('p1', 50000, 'Kim Jisoo'), knownNames: ['LEEBANKNAME'] };
    const d = decide(50000, 'LEE BANKNAME', [known], 'high');
    expect(d).toMatchObject({ result: 'approved', matchKind: 'exact', knownName: true });
    expect(d.match?.id).toBe('p1');
    // Without the remembered name it is for a person.
    expect(decide(50000, 'LEE BANKNAME', [row('p1', 50000, 'Kim Jisoo')], 'high').result).toBe(
      'ambiguous',
    );
    // On Low, a remembered name breaks a tie between two transfers in the amount and time.
    const other = row('p2', 50000, 'Park Min');
    const low = decide(50000, 'LEE BANKNAME', [known, other], 'low');
    expect(low).toMatchObject({ result: 'approved', knownName: true });
    expect(low.match?.id).toBe('p1');
  });

  it('approves the one pending transfer with the same amount and sender name', () => {
    const d = decide(50000, '홍길동님', [one, row('p2', 30000, '김철수')]);
    expect(d).toMatchObject({ result: 'approved', match: { id: 'p1' }, matchKind: 'exact' });
    expect(d.level).toBe('normal');
    expect(d.flag).toEqual([]);
  });

  it("approves the 24 Dec transfer: a typo in the client's name and a 10-letter bank name", () => {
    const t = row('t', 6555, 'Tsshtemirov Javokhir');
    for (const level of ['low', 'normal', 'high'] as const) {
      expect(decide(6555, 'TASHTEMIRO', [t], level)).toMatchObject({
        result: 'approved',
        match: { id: 't' },
        amountDiffers: false,
      });
    }
    expect(decide(6555, 'TASHTEMIRO', [t], 'normal').matchKind).toBe('truncated');
  });

  it('allows a typo only with the exact amount', () => {
    const t = row('t', 10000, 'Tsshtemirov Javokhir');
    expect(decide(9800, 'TASHTEMIRO', [t], 'normal').match).toBeNull();
    // Low does not need the name at all.
    expect(decide(9800, 'TASHTEMIRO', [t], 'low')).toMatchObject({
      result: 'approved',
      amountDiffers: true,
      matchKind: 'name_mismatch',
    });
  });

  it('does not count a typo in a short word, or two typos', () => {
    expect(decide(5000, 'KIMM', [row('a', 5000, 'Kima Lee')], 'normal').match).toBeNull();
    expect(decide(5000, 'TOSHTAMIROV', [row('a', 5000, 'Tashtemirov')], 'high').match).toBeNull();
  });

  it('keeps each level inside its minutes, either way round', () => {
    const at = (minutes: number, level: NameLevel) =>
      decide(50000, '홍길동', [row('p', 50000, '홍길동', minutes)], level).result;
    expect(at(5, 'low')).toBe('approved');
    expect(at(-5, 'low')).toBe('approved');
    expect(at(5.1, 'low')).toBe('ambiguous');
    expect(at(2, 'normal')).toBe('approved');
    expect(at(-2, 'normal')).toBe('approved');
    expect(at(2.1, 'normal')).toBe('ambiguous');
    expect(at(1, 'high')).toBe('approved');
    expect(at(1.1, 'high')).toBe('ambiguous');
  });

  it('uses the time the message arrived, not the time it is matched', () => {
    const d = decideMatch({
      amount: 50000,
      depositor: '홍길동',
      now: new Date(NOW.getTime() + 30 * MINUTE),
      at: NOW,
      windowMs: WINDOW,
      level: 'high',
      candidates: [row('p', 50000, '홍길동', -0.5)],
    });
    expect(d.result).toBe('approved');
  });

  it('allows 95% to 105% on Low and Normal, and only the exact amount on High', () => {
    const paid = (total: number, sms: number, level: NameLevel) =>
      decide(sms, '홍길동', [row('p', total, '홍길동')], level);
    for (const level of ['low', 'normal'] as const) {
      expect(paid(10000, 9500, level)).toMatchObject({ result: 'approved', amountDiffers: true });
      expect(paid(10000, 10500, level)).toMatchObject({ result: 'approved', amountDiffers: true });
      expect(paid(10000, 9499, level).match).toBeNull();
      expect(paid(10000, 10501, level).match).toBeNull();
      expect(paid(10000, 10000, level).amountDiffers).toBe(false);
    }
    expect(paid(10000, 9999, 'high').match).toBeNull();
    expect(paid(10000, 10000, 'high').result).toBe('approved');
  });

  it('needs the name share of each level', () => {
    const client = row('full', 6100, 'Shokhzod Khaydarov');
    // KHAYDAROV is 9 of 17 letters: 53%.
    expect(decide(6100, 'KHAYDAROV', [client], 'high').result).toBe('approved');
    expect(decide(6100, 'KHAYDAROV', [client], 'normal').matchScore).toBe(53);
    // SHOKHZOD is 8 of 26 letters: 31%.
    const long = row('long', 6100, 'Shokhzod Khaydarov Murodjon');
    expect(decide(6100, 'SHOKHZOD', [long], 'normal').result).toBe('approved');
    expect(decide(6100, 'SHOKHZOD', [long], 'high').match).toBeNull();
    expect(decide(6100, 'SHOKHZODKHAYDA', [client], 'high')).toMatchObject({
      result: 'approved',
      matchKind: 'truncated',
      matchScore: 100,
    });
  });

  it('on Low, approves with no name match, and flags a different name on Normal and High', () => {
    expect(decide(50000, '김철수', [one], 'low')).toMatchObject({
      result: 'approved',
      matchKind: 'name_mismatch',
      matchScore: 0,
    });
    for (const level of ['normal', 'high'] as const) {
      const d = decide(50000, '김철수', [one], level);
      expect(d.result).toBe('ambiguous');
      expect(d.flag.map((c) => c.id)).toEqual(['p1']);
    }
  });

  it('leaves two candidates for a person', () => {
    const a = row('a', 10000, '홍길동');
    const b = row('b', 10000, '김철수', 1);
    // Low does not use the name, so both are possible.
    const low = decide(10000, '홍길동', [a, b], 'low');
    expect(low.result).toBe('ambiguous');
    expect(low.flag.map((c) => c.id).sort()).toEqual(['a', 'b']);
    // Normal and High approve the one whose name passes.
    expect(decide(10000, '홍길동', [a, b], 'normal')).toMatchObject({ match: { id: 'a' } });
    const twins = decide(10000, '홍길동', [a, row('c', 10000, '홍길동', 1)], 'high');
    expect(twins.result).toBe('ambiguous');
    expect(twins.flag.map((c) => c.id).sort()).toEqual(['a', 'c']);
  });

  it('picks the only exact amount when several pass', () => {
    const a = row('a', 10000, '홍길동');
    const b = row('b', 10200, '홍길동', 1);
    for (const level of ['low', 'normal'] as const) {
      expect(decide(10000, '홍길동', [a, b], level)).toMatchObject({
        result: 'approved',
        match: { id: 'a' },
        amountDiffers: false,
      });
      expect(decide(10100, '홍길동', [a, b], level).result).toBe('ambiguous');
    }
  });

  it('flags a match older than the window, and an unrelated deposit flags nothing', () => {
    const old = decide(50000, '홍길동', [row('old', 50000, '홍길동', 49 * 60)]);
    expect(old.result).toBe('ambiguous');
    expect(old.flag.map((c) => c.id)).toEqual(['old']);
    expect(decide(12000, 'PARK MIN', [one])).toEqual({
      result: 'unmatched',
      match: null,
      matchKind: null,
      matchScore: null,
      amountDiffers: false,
      level: 'normal',
      flag: [],
    });
  });

  it('does not treat a two-letter cut as a truncation', () => {
    expect(decide(6100, 'SH', [row('f', 6100, 'Shokhzod Khaydarov')], 'high').match).toBeNull();
  });

  it('does not match a message with no amount or no name', () => {
    expect(decide(null, '홍길동', [one]).result).toBe('unparsed');
    expect(decide(50000, null, [one]).result).toBe('unparsed');
    expect(decide(50000, '   ', [one]).flag).toEqual([]);
  });
});
