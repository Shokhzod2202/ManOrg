import { addDays, localDate, zonedToUtc } from '../common/time';

/**
 * Decided 2026-12-10 (owner): a sale can be recorded for an earlier day and time, so a store's
 * history can be moved in from its POS (for now by AI agents, with no POS API). The time is read in
 * the store's time zone unless it names its own offset:
 *
 * - `2026-12-01` (only the day): counted on that day, left out of the by-hour report;
 * - `2026-12-01 14:30`, `2026-12-01T14:30` or with seconds: that time in the store's time zone;
 * - `2026-12-01T05:30:00Z` or `…+09:00`: that exact moment.
 *
 * Not in the future (a minute of clock difference is allowed) and at most 5 years back.
 */
export const SALE_TIME_HELP =
  'YYYY-MM-DD (day only), YYYY-MM-DD HH:MM in the store’s time zone, or an ISO time with Z or an offset.';
const MAX_YEARS_BACK = 5;
const DAY = /^(\d{4}-\d{2}-\d{2})$/;
const LOCAL = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/;
const ZONED = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:?\d{2})$/;

export interface SaleTime {
  at: Date;
  timeKnown: boolean;
}

const realDate = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
};

/** The moment a sale happened, or an error message saying what is wrong with the text. */
export function parseSaleTime(
  text: string,
  timeZone: string,
  now: Date = new Date(),
): SaleTime | { error: string } {
  const v = text.trim();
  let out: SaleTime | null = null;
  const day = DAY.exec(v);
  const local = LOCAL.exec(v);
  if (day) {
    if (!realDate(day[1]!)) return { error: 'Not a real date.' };
    // Day only: stored at noon so it stays on that day whatever the clock change.
    out = { at: zonedToUtc(day[1]!, '12:00', timeZone), timeKnown: false };
  } else if (local) {
    const [, d, hh, mm, ss] = local;
    if (!realDate(d!) || Number(hh) > 23 || Number(mm) > 59 || Number(ss ?? 0) > 59)
      return { error: 'Not a real date and time.' };
    const at = zonedToUtc(d!, `${hh}:${mm}`, timeZone);
    out = { at: new Date(at.getTime() + Number(ss ?? 0) * 1000), timeKnown: true };
  } else if (ZONED.test(v)) {
    const at = new Date(v);
    if (Number.isNaN(at.getTime())) return { error: 'Not a real date and time.' };
    out = { at, timeKnown: true };
  }
  if (!out) return { error: `Use ${SALE_TIME_HELP}` };
  // A day-only sale for today is fine even before noon: it is placed now.
  if (!out.timeKnown && out.at > now && localDate(timeZone, out.at) === localDate(timeZone, now))
    out = { ...out, at: now };
  if (out.at.getTime() > now.getTime() + 60_000)
    return { error: 'A sale cannot be in the future.' };
  const oldest = zonedToUtc(
    addDays(localDate(timeZone, now), -365 * MAX_YEARS_BACK),
    '00:00',
    timeZone,
  );
  if (out.at < oldest) return { error: `At most ${MAX_YEARS_BACK} years back.` };
  return out;
}
