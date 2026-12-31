/**
 * Today's date in Seoul (the default time zone), YYYY-MM-DD, moved by some days. Korea has no
 * summer time: always UTC+9.
 */
export const seoulDate = (offsetDays = 0): string =>
  new Date(Date.now() + 9 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
