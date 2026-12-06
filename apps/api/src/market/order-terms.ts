/**
 * Store plan (decided 2026-12-06, docs/store/DECISIONS.md): a distributor delivers to each store on
 * chosen weekdays, and an order for a day closes `cutoffDaysBefore` days earlier at the cut-off
 * time, in the distributor's time zone. Pure functions, so the rules are tested on their own.
 */
export interface OrderTerms {
  /** 0 = Sunday ... 6 = Saturday; empty means every day. */
  deliveryWeekdays: number[];
  cutoffDaysBefore: number;
  /** HH:MM in the seller's time zone. */
  cutoffTime: string;
}

export interface DeliveryDay {
  date: string;
  /** The last moment to order, as the seller's local date and time. */
  orderBy: { date: string; time: string };
  open: boolean;
}

const DAY = 86_400_000;
const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/** Whether an order for `date` may still be placed at local `today` `now` (HH:MM). */
export function dayOpen(terms: OrderTerms, date: string, today: string, now: string): boolean {
  if (terms.deliveryWeekdays.length && !terms.deliveryWeekdays.includes(weekday(date)))
    return false;
  const last = addDays(date, -terms.cutoffDaysBefore);
  if (today < last) return true;
  return today === last && now < terms.cutoffTime;
}

/** Why a day cannot be ordered, or null when it can. */
export function dayProblem(
  terms: OrderTerms,
  date: string,
  today: string,
  now: string,
): string | null {
  if (terms.deliveryWeekdays.length && !terms.deliveryWeekdays.includes(weekday(date)))
    return 'This supplier does not deliver to you on that day.';
  if (!dayOpen(terms, date, today, now))
    return 'Orders for that day are closed. Choose a later delivery day.';
  return null;
}

/** The next delivery days from today, each with its cut-off, up to `count` days ahead. */
export function deliveryDays(
  terms: OrderTerms,
  today: string,
  now: string,
  count = 14,
): DeliveryDay[] {
  const out: DeliveryDay[] = [];
  for (let i = 0; i <= count; i++) {
    const date = addDays(today, i);
    if (terms.deliveryWeekdays.length && !terms.deliveryWeekdays.includes(weekday(date))) continue;
    out.push({
      date,
      orderBy: { date: addDays(date, -terms.cutoffDaysBefore), time: terms.cutoffTime },
      open: dayOpen(terms, date, today, now),
    });
  }
  return out;
}

/** Local date (YYYY-MM-DD) and time (HH:MM) in a time zone. */
export function localNow(timeZone: string, at = new Date()): { today: string; now: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return {
    today: `${get('year')}-${get('month')}-${get('day')}`,
    now: `${get('hour')}:${get('minute')}`,
  };
}
