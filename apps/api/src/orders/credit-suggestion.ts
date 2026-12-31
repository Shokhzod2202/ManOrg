/** The days looked back on for a suggested credit limit. */
export const CREDIT_DAYS = 90;
/** Fewer deliveries or payments than this say too little about how a store pays. */
const ENOUGH = 3;
const ROUND_TO = 10_000;

export interface CreditHistory {
  /** Owed before the first day. */
  opening: number;
  /** In whole won, one entry per delivery or payment, with its day as YYYY-MM-DD. */
  deliveries: { day: string; amount: number }[];
  payments: { day: string; amount: number }[];
}
export interface CreditSuggestion {
  days: number;
  /** The most the store owed at the end of a day and then paid back. */
  paidBack: number | null;
  /** The middle one of its deliveries by value. */
  usualDelivery: number | null;
  /** Whole won, rounded up to 10,000; null with too little to go by, or nothing paid back yet. */
  suggested: number | null;
}

/**
 * Decided 2026-12-31: what a store has shown it pays back, plus one usual delivery. A debt that
 * grew and was not paid never raises it: a day's balance counts only once the payments after that
 * day cover it.
 */
export function suggestCredit(h: CreditHistory): CreditSuggestion {
  const none = { days: CREDIT_DAYS, paidBack: null, usualDelivery: null, suggested: null };
  if (h.deliveries.length < ENOUGH || h.payments.length < ENOUGH) return none;
  const change = new Map<string, { in: number; paid: number }>();
  const at = (day: string) => {
    const was = change.get(day) ?? { in: 0, paid: 0 };
    change.set(day, was);
    return was;
  };
  for (const d of h.deliveries) at(d.day).in += d.amount;
  for (const p of h.payments) at(p.day).paid += p.amount;
  let owed = h.opening;
  let toCome = h.payments.reduce((sum, p) => sum + p.amount, 0);
  let most = Math.max(0, owed);
  let paidBack = toCome >= owed ? most : 0;
  for (const [, c] of [...change].sort(([a], [b]) => a.localeCompare(b))) {
    owed += c.in - c.paid;
    toCome -= c.paid;
    most = Math.max(most, owed);
    if (toCome >= owed) paidBack = Math.max(paidBack, owed);
  }
  const values = h.deliveries.map((d) => d.amount).sort((a, b) => a - b);
  const usualDelivery = values[Math.floor((values.length - 1) / 2)]!;
  // It owed something and never paid all of it back: that is no ground for more credit.
  const suggested =
    most && !paidBack ? null : Math.ceil((paidBack + usualDelivery) / ROUND_TO) * ROUND_TO;
  return { days: CREDIT_DAYS, paidBack, usualDelivery, suggested };
}
