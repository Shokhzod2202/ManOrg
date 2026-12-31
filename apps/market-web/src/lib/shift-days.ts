import { intl, t } from './i18n';
import { type Flag, flagWords, HOURS, hoursOf } from './shift-rules';

export * from './shift-rules';

/** Dates and words for the shift calendar (the Bakery app's, decided 2026-12-26, owner). */
/** 09:02, in the store's time (Seoul). */
export const hm = (iso: string) =>
  new Date(iso).toLocaleTimeString(intl(), {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });

/** "Sat 26 Dec" in the chosen language. */
export const dayLabel = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString(intl(), {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

/** "December 2026" in the chosen language. */
export const monthLabel = (iso: string) =>
  new Date(`${iso.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString(intl(), {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  });

/** Minutes as "7 h 45", in the person's language. */
export const hoursText = (min: number) => t(HOURS, hoursOf(min));

/** What a red mark says, in the person's language. */
export function flagText(f: Flag): string {
  const w = flagWords(f);
  return t(w.text, { n: w.n, where: w.away ? t(w.away, { d: w.n }) : '' });
}
