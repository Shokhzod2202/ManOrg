import { normalizeDepositor } from './bank-sms.parse';

/**
 * Decided 2026-12-11: a deposit approves a pending bank transfer only when the amount is exact,
 * the depositor is the sender name the shopper typed, and that pair matches exactly one pending
 * transfer inside the window. Anything else stays for a person. Nothing here rejects.
 */

export interface TransferCandidate {
  kind: 'purchase' | 'coupon';
  id: string;
  amount: number;
  senderName: string | null;
  sentAt: Date;
}

export interface MatchDecision {
  /** approved only when there is exactly one exact match inside the window. */
  result: 'approved' | 'ambiguous' | 'unmatched' | 'unparsed';
  match: TransferCandidate | null;
  /** Pending transfers a person should see marked "SMS received". */
  flag: TransferCandidate[];
}

const sameName = (candidate: TransferCandidate, depositor: string) => {
  const want = normalizeDepositor(depositor);
  if (!want || !candidate.senderName) return false;
  return normalizeDepositor(candidate.senderName) === want;
};

export function decideMatch(input: {
  amount: number | null;
  depositor: string | null;
  now: Date;
  windowMs: number;
  candidates: TransferCandidate[];
}): MatchDecision {
  if (input.amount === null || !input.depositor?.trim()) {
    return { result: 'unparsed', match: null, flag: [] };
  }
  const { amount, depositor } = input;
  const since = input.now.getTime() - input.windowMs;
  const inWindow = (c: TransferCandidate) => c.sentAt.getTime() >= since;
  const exact = (c: TransferCandidate) => c.amount === amount && sameName(c, depositor);
  const exactIn = input.candidates.filter((c) => inWindow(c) && exact(c));
  if (exactIn.length === 1) {
    return { result: 'approved', match: exactIn[0]!, flag: [] };
  }
  if (exactIn.length > 1) {
    return { result: 'ambiguous', match: null, flag: exactIn };
  }
  // No unique in-window match. Flag what a person should look at: the same amount or the same
  // name inside the window, and an exact pair that is only too old.
  const flag = input.candidates.filter((c) => {
    if (inWindow(c) && (c.amount === amount || sameName(c, depositor))) return true;
    return !inWindow(c) && exact(c);
  });
  return { result: flag.length ? 'ambiguous' : 'unmatched', match: null, flag };
}
