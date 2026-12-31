import { intl, localDate } from '@manorg/app-native';

const name = (day: string, weekday: 'short' | 'narrow') =>
  localDate(new Date(`${day.slice(0, 10)}T00:00:00Z`), intl(), { timeZone: 'UTC', weekday });

/** "Wed" for a day. */
export const weekdayText = (day: string): string => name(day, 'short');
/** "W" for a day, under a small bar. */
export const weekdayLetter = (day: string): string => name(day, 'narrow').slice(0, 2);
