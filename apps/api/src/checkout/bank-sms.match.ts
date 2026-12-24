import {
  nameSimilarity,
  type NameKind,
  type NameScore,
  normalizeDepositor,
  scorePasses,
} from './bank-sms.parse';

/**
 * Decided 2026-12-11: a deposit approves a pending bank transfer only when exactly one candidate
 * is close enough. Nothing here rejects a transfer.
 *
 * Decided 2026-12-24 (owner): each level is three limits, all inclusive.
 *   Low:    name 0% (not needed), amount 95%, within 5 minutes.
 *   Normal: name 30%,             amount 95%, within 2 minutes.
 *   High:   name 50%,             amount 100% (exact), within 1 minute.
 * The amount is the share of the transfer total the deposit must reach, read as a band either
 * side (95% allows 95% to 105%), in integer maths. The time is between the bank message
 * arriving and the client marking the transfer sent, in either order. An inexact approval is
 * marked amount differs. When several candidates pass, the only one with the exact amount wins;
 * otherwise they stay for a person (on Low, every candidate inside the amount and time does).
 * Pending transfers up to the window (48 hours) are still flagged for a person.
 */

export type NameLevel = 'low' | 'normal' | 'high';
/** by_hand: a person approved the transfer and the waiting message was linked to it. */
export type MatchKind = NameKind | 'name_mismatch' | 'by_hand';

export const NAME_LEVELS = ['low', 'normal', 'high'] as const;

export interface LevelRule {
  /** Inclusive percent of the client's name the SMS must cover. 0: the name is not needed. */
  name: number;
  /** Inclusive percent of the transfer total; 100 is the exact amount. */
  amount: number;
  /** Inclusive minutes between the deposit and the transfer being marked sent. */
  minutes: number;
}

export const LEVEL_RULES: Record<NameLevel, LevelRule> = {
  low: { name: 0, amount: 95, minutes: 5 },
  normal: { name: 30, amount: 95, minutes: 2 },
  high: { name: 50, amount: 100, minutes: 1 },
};

/** Inclusive percent of the client's name the SMS must cover. */
export const NAME_THRESHOLD: Record<NameLevel, number> = {
  low: LEVEL_RULES.low.name,
  normal: LEVEL_RULES.normal.name,
  high: LEVEL_RULES.high.name,
};

export function isNameLevel(value: string): value is NameLevel {
  return (NAME_LEVELS as readonly string[]).includes(value);
}

const MATCH_KINDS = ['exact', 'truncated', 'partial', 'name_mismatch', 'by_hand'] as const;

export function isMatchKind(value: string | null | undefined): value is MatchKind {
  return !!value && (MATCH_KINDS as readonly string[]).includes(value);
}

export interface TransferCandidate {
  kind: 'purchase' | 'coupon';
  id: string;
  amount: number;
  senderName: string | null;
  sentAt: Date;
  /**
   * Bank names the store remembers for this client (normalized), saved when a person approved a
   * transfer whose deposit name did not match (decided 2026-12-24, owner decision 2).
   */
  knownNames?: string[];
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
  /** The deposit name is one the store remembered for this client. */
  knownName?: boolean;
  level: NameLevel;
  /** Pending transfers a person should see marked "SMS received". */
  flag: TransferCandidate[];
}

const amountSafe = (n: number) => Number.isSafeInteger(n) && n > 0;

/**
 * Exact on every level; otherwise inside the level's band either side of the total.
 * BigInt so the boundary is exact for any won amount that fits a safe integer.
 */
export function amountWithinBand(
  orderAmount: number,
  smsAmount: number,
  level: NameLevel,
): boolean {
  if (!amountSafe(orderAmount) || !amountSafe(smsAmount)) return false;
  if (smsAmount === orderAmount) return true;
  const pct = BigInt(LEVEL_RULES[level].amount);
  if (pct >= 100n) return false;
  const paid = BigInt(smsAmount) * 100n;
  const total = BigInt(orderAmount);
  return paid >= total * pct && paid <= total * (200n - pct);
}

/** Inside the level's minutes, either way round. */
export function withinTime(sentAt: Date, at: Date, level: NameLevel): boolean {
  return Math.abs(sentAt.getTime() - at.getTime()) <= LEVEL_RULES[level].minutes * 60_000;
}

/**
 * Decided 2026-12-24 (owner): a one-letter typo in a word of 6 letters or more still counts, but
 * only when the deposit is the exact amount.
 */
const scored = (
  candidate: TransferCandidate,
  depositor: string,
  exact = false,
): (NameScore & { known?: boolean }) | null => {
  if (!depositor.trim()) return null;
  // A name the store remembered for this client is the same bank account: a full match.
  const normalized = normalizeDepositor(depositor);
  if (normalized && candidate.knownNames?.includes(normalized)) {
    return { covered: 1, total: 1, kind: 'exact', percent: 100, known: true };
  }
  if (!candidate.senderName) return null;
  const score = nameSimilarity(depositor, candidate.senderName, { typos: exact });
  if (!score.kind || score.covered <= 0) return null;
  return score;
};

export function decideMatch(input: {
  amount: number | null;
  depositor: string | null;
  now: Date;
  /** When the deposit message arrived. Defaults to now. */
  at?: Date;
  windowMs: number;
  level: NameLevel;
  candidates: TransferCandidate[];
}): MatchDecision {
  const level = input.level;
  const rule = LEVEL_RULES[level];
  const none = (
    result: MatchDecision['result'],
    flag: TransferCandidate[] = [],
  ): MatchDecision => ({
    result,
    match: null,
    matchKind: null,
    matchScore: null,
    amountDiffers: false,
    level,
    flag,
  });
  if (input.amount === null || !input.depositor?.trim()) return none('unparsed');
  const { amount } = input;
  const depositor = input.depositor;
  const at = input.at ?? input.now;
  const since = input.now.getTime() - input.windowMs;
  const inWindow = (c: TransferCandidate) => c.sentAt.getTime() >= since;
  const open = input.candidates.filter(inWindow);
  const close = open.filter(
    (c) => amountWithinBand(c.amount, amount, level) && withinTime(c.sentAt, at, level),
  );
  const judged = close.map((c) => {
    const score = scored(c, depositor, c.amount === amount);
    const passes =
      rule.name === 0 || (!!score && scorePasses(score.covered, score.total, rule.name));
    return {
      c,
      passes,
      matchKind: (score?.kind ?? 'name_mismatch') as MatchKind,
      matchScore: score?.percent ?? 0,
      known: !!score?.known,
    };
  });
  const passing = judged.filter((j) => j.passes);
  // When several pass, the one with the exact amount wins, if there is only one; then the only
  // one from a bank name the store remembered for the client.
  const exact = passing.filter((j) => j.c.amount === amount);
  const byAmount = passing.length > 1 && exact.length === 1 ? exact : passing;
  const known = byAmount.filter((j) => j.known);
  const hits = byAmount.length > 1 && known.length === 1 ? known : byAmount;
  // Low does not use the name, so two candidates in the amount and time are for a person,
  // unless only one of them is the exact amount or a remembered name.
  if (
    hits.length === 1 &&
    (rule.name > 0 || close.length === 1 || exact.length === 1 || known.length === 1)
  ) {
    const hit = hits[0]!;
    return {
      result: 'approved',
      match: hit.c,
      matchKind: hit.matchKind,
      matchScore: hit.matchScore,
      amountDiffers: hit.c.amount !== amount,
      knownName: hit.known,
      level,
      flag: [],
    };
  }
  if (hits.length > 1) {
    return none('ambiguous', rule.name === 0 ? close : hits.map((h) => h.c));
  }
  // No unique match. Flag the same band, or a related name, for a person.
  const flag = input.candidates.filter((c) => {
    const related = scored(c, depositor, c.amount === amount) !== null;
    const near = amountWithinBand(c.amount, amount, level);
    if (inWindow(c) && (near || related)) return true;
    return !inWindow(c) && c.amount === amount && (related || level === 'low');
  });
  return none(flag.length ? 'ambiguous' : 'unmatched', flag);
}
