import { nameSimilarity, scorePasses, type NameKind } from './bank-sms.parse';

/**
 * Decided 2026-12-11: a deposit approves a pending bank transfer only when exactly one candidate
 * inside the window is close enough. Nothing here rejects a transfer.
 *
 * Decided 2026-12-11 (follow-up): the store picks how close the name must be, as a percent of
 * the client's name (see nameSimilarity). Low is 20, Normal 50, High 80.
 * Normal and High also require the exact amount. Low allows 90% to 110% of the order total,
 * inclusive, in integer tenths (sms * 10 against total * 9 and total * 11). An inexact Low
 * approval is marked amount differs. Two pending orders inside that band stay for a person.
 */

export type NameLevel = 'low' | 'normal' | 'high';
export type MatchKind = NameKind | 'name_mismatch';

export const NAME_LEVELS = ['low', 'normal', 'high'] as const;

/** Inclusive percent of the client's name the SMS must cover. */
export const NAME_THRESHOLD: Record<NameLevel, number> = { low: 20, normal: 50, high: 80 };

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
  /** Rounded 0–100 coverage of the approved name. Null when nothing was approved. */
  matchScore: number | null;
  /** True when Low approved a deposit inside the band that is not the exact total. */
  amountDiffers: boolean;
  level: NameLevel;
  /** Pending transfers a person should see marked "SMS received". */
  flag: TransferCandidate[];
}

const amountSafe = (n: number) => Number.isSafeInteger(n) && n > 0;

/**
 * Exact on every level. On Low, also 90%–110% of the order total, inclusive.
 * BigInt so the boundary is exact for any won amount that fits a safe integer.
 */
export function amountWithinBand(
  orderAmount: number,
  smsAmount: number,
  level: NameLevel,
): boolean {
  if (!amountSafe(orderAmount) || !amountSafe(smsAmount)) return false;
  if (smsAmount === orderAmount) return true;
  if (level !== 'low') return false;
  const paid = BigInt(smsAmount);
  const total = BigInt(orderAmount);
  return paid * 10n >= total * 9n && paid * 10n <= total * 11n;
}

const scored = (candidate: TransferCandidate, depositor: string) => {
  if (!candidate.senderName || !depositor.trim()) return null;
  const score = nameSimilarity(depositor, candidate.senderName);
  if (!score.kind || score.covered <= 0) return null;
  return score;
};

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
    matchScore: null,
    amountDiffers: false,
    level,
    flag: [],
  });
  if (input.amount === null || !input.depositor?.trim()) return none('unparsed');
  const { amount } = input;
  const depositor = input.depositor;
  const since = input.now.getTime() - input.windowMs;
  const inWindow = (c: TransferCandidate) => c.sentAt.getTime() >= since;
  const threshold = NAME_THRESHOLD[level];
  const open = input.candidates.filter(inWindow);
  const inBand = open.filter((c) => amountWithinBand(c.amount, amount, level));
  // Low: two pending orders inside the band are ambiguous even when only one name passes.
  if (level === 'low' && inBand.length > 1) {
    return {
      result: 'ambiguous',
      match: null,
      matchKind: null,
      matchScore: null,
      amountDiffers: false,
      level,
      flag: inBand,
    };
  }
  const hits = inBand.flatMap((c) => {
    const score = scored(c, depositor);
    if (!score || !scorePasses(score.covered, score.total, threshold)) return [];
    return [{ c, matchKind: score.kind, matchScore: score.percent }];
  });
  if (hits.length === 1) {
    const hit = hits[0]!;
    return {
      result: 'approved',
      match: hit.c,
      matchKind: hit.matchKind,
      matchScore: hit.matchScore,
      amountDiffers: hit.c.amount !== amount,
      level,
      flag: [],
    };
  }
  if (hits.length > 1) {
    return {
      result: 'ambiguous',
      match: null,
      matchKind: null,
      matchScore: null,
      amountDiffers: false,
      level,
      flag: hits.map((h) => h.c),
    };
  }
  // No unique in-window match. Flag the same band, or a related name, for a person.
  const flag = input.candidates.filter((c) => {
    const related = scored(c, depositor) !== null;
    const close = amountWithinBand(c.amount, amount, level);
    if (inWindow(c) && (close || related)) return true;
    return !inWindow(c) && c.amount === amount && (related || level === 'low');
  });
  return {
    result: flag.length ? 'ambiguous' : 'unmatched',
    match: null,
    matchKind: null,
    matchScore: null,
    amountDiffers: false,
    level,
    flag,
  };
}
