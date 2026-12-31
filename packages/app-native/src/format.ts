import { localDate } from './dates';
import { intl } from './i18n';

/** Whole won, the way people in Korea read prices. Grouped here, the same on every phone. */
export function won(n: number | null | undefined): string {
  if (n === null || n === undefined) return '—';
  return `${n < 0 ? '−' : ''}₩${grouped(Math.abs(n))}`;
}

/** 12500 → "12,500". */
export function grouped(n: number): string {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+$)/g, ',');
  return n < 0 ? `-${s}` : s;
}

/** 5 → "5", 2.5 → "2.5": a percent without trailing zeros. */
export const pct = (n: number): string => String(Math.round(n * 100) / 100);

const show = (iso: string, opts: Intl.DateTimeFormatOptions) =>
  localDate(new Date(iso), intl(), { ...opts, timeZone: 'Asia/Seoul' });

/** "29 Dec" */
export const dayMonth = (iso: string) => show(iso, { day: 'numeric', month: 'short' });
/** "29 Dec 2026" */
export const day = (iso: string) => show(iso, { day: 'numeric', month: 'short', year: 'numeric' });
/** "29 Dec, 14:05" */
export const when = (iso: string | null | undefined) =>
  iso ? show(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** A running clock in Seoul time, "14:05:09". Korea has no summer time: always UTC+9. */
export function seoulClock(at: number): string {
  return new Date(at + 9 * 3_600_000).toISOString().slice(11, 19);
}

/** 125 → "2:05" */
export function minutes(seconds: number): { m: number; s: string } {
  const left = Math.max(0, Math.round(seconds));
  return { m: Math.floor(left / 60), s: String(left % 60).padStart(2, '0') };
}
