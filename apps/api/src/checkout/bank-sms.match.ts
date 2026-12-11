import { classifyName, type NameKind } from './bank-sms.parse';

/**
 * Decided 2026-12-11: a deposit approves a pending bank transfer only when the amount is exact
 * and exactly one pending transfer inside the window matches. Nothing here rejects a transfer.
 *
 * Decided 2026-12-11 (follow-up): the store picks how close the name must be.
 * high: the full name, or the SMS cut off as a prefix of it.
 * normal: that, or any word of the client's name inside the SMS.
 * low: the amount and a single candidate are enough. A different name is still approved, and marked.
 */

export type NameLevel = 'low' | 'normal' | 'high';
export type MatchKind = NameKind | 'name_mismatch';

export const NAME_LEVELS = ['low', 'normal', 'high'] as const;

export function isNameLevel(value: string): value is NameLevel {
  return (NAME_LEVELS as readonly string[]).includes(value);
}

const MATCH_KINDS = ['exact', 'truncated', 'partial', 'name_mismatch'] as const;

export function isMatchKind(value: string | null | undefined): value is MatchKind {
  return !!value && (MATCH_KINDS as readonly string[]).includes(value);
}

export interface TransferCandidate {
  kind: 'purchase' | 'coupon';
  id: string;
  amount: number;
  senderName: string | null;
  sentAt: Date;
}

export interface MatchDecision {
  /** approved only when exactly one candidate inside the window matches at this level. */
  result: 'approved' | 'ambiguous' | 'unmatched' | 'unparsed';
  match: TransferCandidate | null;
  /** Set when a transfer is approved. */
  matchKind: MatchKind | null;
  level: NameLevel;
  /** Pending transfers a person should see marked "SMS received". */
  flag: TransferCandidate[];
}

const kindFor = (candidate: TransferCandidate, depositor: string): NameKind | null => {
  if (!candidate.senderName || !depositor.trim()) return null;
  return classifyName(depositor, candidate.senderName);
};

/** What this level will approve for one candidate. Null means the candidate does not match. */
function accepted(kind: NameKind | null, level: NameLevel): MatchKind | null {
  if (kind === 'exact' || kind === 'truncated') return kind;
  if (kind === 'partial' && level !== 'high') return 'partial';
  if (level === 'low') return 'name_mismatch';
  return null;
}

export function decideMatch(input: {
  amount: number | null;
  depositor: string | null;
  now: Date;
  windowMs: number;
  level: NameLevel;
  candidates: TransferCandidate[];
}): MatchDecision {
  const level = input.level;
  const none = (result: MatchDecision['result']): MatchDecision => ({
    result,
    match: null,
    matchKind: null,
    level,
    flag: [],
  });
  if (input.amount === null) return none('unparsed');
  // High and Normal need a name to compare. Low may approve on the amount alone.
  if (level !== 'low' && !input.depositor?.trim()) return none('unparsed');
  const { amount } = input;
  const depositor = input.depositor ?? '';
  const since = input.now.getTime() - input.windowMs;
  const inWindow = (c: TransferCandidate) => c.sentAt.getTime() >= since;
  const hits = input.candidates.flatMap((c) => {
    if (!inWindow(c) || c.amount !== amount) return [];
    const matchKind = accepted(kindFor(c, depositor), level);
    return matchKind ? [{ c, matchKind }] : [];
  });
  if (hits.length === 1) {
    return {
      result: 'approved',
      match: hits[0]!.c,
      matchKind: hits[0]!.matchKind,
      level,
      flag: [],
    };
  }
  if (hits.length > 1) {
    return {
      result: 'ambiguous',
      match: null,
      matchKind: null,
      level,
      flag: hits.map((h) => h.c),
    };
  }
  // No unique in-window match. Flag what a person should look at: the same amount or a related
  // name inside the window, and an amount with a related name that is only too old.
  const flag = input.candidates.filter((c) => {
    const related = kindFor(c, depositor) !== null;
    if (inWindow(c) && (c.amount === amount || related)) return true;
    return !inWindow(c) && c.amount === amount && (related || level === 'low');
  });
  return {
    result: flag.length ? 'ambiguous' : 'unmatched',
    match: null,
    matchKind: null,
    level,
    flag,
  };
}
