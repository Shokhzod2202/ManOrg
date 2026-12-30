import { countKey, intl, t } from './i18n';
import { localDate } from './dates';

/** Whole won, the way people in Korea read prices. */
export function won(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `₩${n.toLocaleString('ko-KR')}`;
}

/** Today's date in Seoul (the default time zone), YYYY-MM-DD, moved by some days. */
export function seoulDate(offsetDays = 0): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() + offsetDays * 86_400_000));
}

/**
 * A calendar date ("2026-12-26") as it is; a moment as its day in Seoul (issue 147: someone who
 * joined at 2:25 in the morning showed the day before).
 */
export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const day = iso.length === 10;
  const d = day ? new Date(`${iso}T00:00:00Z`) : new Date(iso);
  return localDate(d, intl(), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: day ? 'UTC' : 'Asia/Seoul',
  });
}

/** Days from today (Seoul) to a date; negative when it has passed. */
export function daysUntil(iso: string): number {
  return Math.round(
    (Date.parse(`${iso}T00:00:00Z`) - Date.parse(`${seoulDate()}T00:00:00Z`)) / 86_400_000,
  );
}

/**
 * "1 item", "3 items", in the chosen language. The keys are "{n} item" and "{n} items" for each
 * word used (the language test reads them from the count() calls).
 */
export function count(n: number, word: string): string {
  return t(countKey(n, word), { n });
}

/** "1 item in stock", "3 items in stock, 1,240 units" (issue 142: 1 no longer reads "1 items"). */
export function inStockLine(items: number, units?: number): string {
  const line = t(countKey(items, 'item in stock', 'items in stock'), { n: items.toLocaleString() });
  if (units === undefined) return line;
  return `${line}, ${t(countKey(units, 'unit'), { n: units.toLocaleString() })}`;
}

/** The short weekday name in the chosen language; 0 is Sunday. */
export function weekday(i: number): string {
  // 1 January 2023 was a Sunday.
  return localDate(new Date(Date.UTC(2023, 0, 1 + i)), intl(), {
    weekday: 'short',
    timeZone: 'UTC',
  });
}

/** A day soon, without the year: "31 Dec" (Pay later, decided 2026-12-30). */
export function dayMonth(day: string): string {
  return localDate(new Date(`${day}T00:00:00Z`), intl(), {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}
