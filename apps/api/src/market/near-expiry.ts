/** Decided 2026-12-15: a store that has not chosen a window uses 7 days. */
export const DEFAULT_NEAR_EXPIRY_DAYS = 7;

export function nearExpiryWindow(days: number | null | undefined): number {
  return days ?? DEFAULT_NEAR_EXPIRY_DAYS;
}

/** Whole days from `today` (YYYY-MM-DD) to a lot's expiry. Negative when it has passed. */
export function daysUntilExpiry(expiresOn: Date, today: string): number {
  return Math.round((expiresOn.getTime() - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}
