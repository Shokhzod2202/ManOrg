import { day, dayMonth } from '@manorg/app-native';

/** Today's date in Seoul, YYYY-MM-DD, moved by some days. Korea has no summer time: always UTC+9. */
export const seoulDate = (offsetDays = 0): string =>
  new Date(Date.now() + 9 * 3_600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** The Seoul day a moment falls on. */
export const seoulDay = (iso: string): string =>
  new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);

/** "14:05" in Seoul. */
export const seoulTime = (iso: string): string =>
  new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(11, 16);

/** "29 Dec 2026" for a date or a moment. */
export const dayText = (iso: string): string => day(iso.length === 10 ? `${iso}T03:00:00Z` : iso);

/** The same without the year when it is this year's, for narrow places. */
export const recentDay = (iso: string): string =>
  seoulDay(iso).slice(0, 4) === seoulDate().slice(0, 4) ? dayMonth(iso) : dayText(iso);
