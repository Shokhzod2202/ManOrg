import { C, intl, localDate, t } from '@manorg/app-native';
import { type Flag, flagWords, HOURS, hoursOf, PERSON_COLORS } from '../shared';
import { seoulTime } from './days';

/** "December 2026" in the chosen language. */
export const monthName = (iso: string): string =>
  localDate(new Date(`${iso.slice(0, 7)}-01T00:00:00Z`), intl(), {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  });

/** "Sun" for 0, as week plans count, to "Sat" for 6. */
export const weekdayName = (n: number): string =>
  localDate(new Date(Date.UTC(2026, 0, 4 + n)), intl(), { timeZone: 'UTC', weekday: 'short' });

/** A person's colour in the calendar: pale on light looks, a dark tint at night. */
export const personColor = (n: number): string =>
  `${PERSON_COLORS[n % PERSON_COLORS.length]!}${C.dark ? '24' : ''}`;

/** Minutes as "7 h 45", in the person's language. */
export const hoursText = (min: number): string => t(HOURS, hoursOf(min));

/** What a red mark says, in the person's language. */
export function flagLine(f: Flag): string {
  const w = flagWords(f);
  return t(w.text, { n: w.n, where: w.away ? t(w.away, { d: w.n }) : '' });
}

/** "09:02–18:05", or "09:02–?" while the end is not known. */
export const punchTimes = (start: string | null, end: string | null): string =>
  start ? `${seoulTime(start)}–${end ? seoulTime(end) : '?'}` : t('no punch');
