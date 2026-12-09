/**
 * Decided 2026-12-08: dates in Uzbek. Some browsers (Chrome on Android and Linux among them) say
 * they support Uzbek but carry no Uzbek month or weekday names, and print "M12 8, Tue". When that
 * happens the names come from this file instead, in the usual Uzbek order ("Sesh, 8-dek").
 */
const MONTHS = [
  'yanvar',
  'fevral',
  'mart',
  'aprel',
  'may',
  'iyun',
  'iyul',
  'avgust',
  'sentabr',
  'oktabr',
  'noyabr',
  'dekabr',
];
const MONTHS_SHORT = [
  'yan',
  'fev',
  'mar',
  'apr',
  'may',
  'iyn',
  'iyl',
  'avg',
  'sen',
  'okt',
  'noy',
  'dek',
];
const DAYS = ['yakshanba', 'dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba'];
const DAYS_SHORT = ['Yak', 'Dush', 'Sesh', 'Chor', 'Pay', 'Jum', 'Shan'];

let uzWorks: boolean | undefined;
/** Whether this browser has real Uzbek month names. */
export function browserHasUzbek(): boolean {
  if (uzWorks === undefined) {
    try {
      uzWorks = new Intl.DateTimeFormat('uz-Latn-UZ', { month: 'long', timeZone: 'UTC' })
        .format(new Date(Date.UTC(2023, 0, 15)))
        .toLowerCase()
        .includes('yanvar');
    } catch {
      uzWorks = false;
    }
  }
  return uzWorks;
}

/** The Uzbek text for a date, built by hand; used only when the browser lacks Uzbek names. */
export function uzbekDate(d: Date, opts: Intl.DateTimeFormatOptions): string {
  // The numbers (day, month, year, hours) in the right time zone, from a locale every browser has.
  const parts: Record<string, string> = {};
  const numeric: Intl.DateTimeFormatOptions = { timeZone: opts.timeZone, hourCycle: 'h23' };
  if (opts.year) numeric.year = 'numeric';
  if (opts.month || opts.weekday || opts.day) {
    numeric.month = 'numeric';
    numeric.day = 'numeric';
    numeric.year = 'numeric';
  }
  if (opts.hour) numeric.hour = '2-digit';
  if (opts.minute) numeric.minute = '2-digit';
  for (const p of new Intl.DateTimeFormat('en-US', numeric).formatToParts(d))
    parts[p.type] = p.value;
  const y = Number(parts.year);
  const m = Number(parts.month) - 1;
  const day = Number(parts.day);
  const weekday = new Date(Date.UTC(y, m, day)).getUTCDay();
  const out: string[] = [];
  const wd = opts.weekday ? (opts.weekday === 'long' ? DAYS[weekday]! : DAYS_SHORT[weekday]!) : '';
  const month = opts.month
    ? opts.month === 'long'
      ? MONTHS[m]!
      : opts.month === 'short' || opts.month === 'narrow'
        ? MONTHS_SHORT[m]!
        : String(m + 1).padStart(2, '0')
    : '';
  let date = '';
  if (opts.day && month) date = `${day}-${month}`;
  else if (opts.day) date = String(day);
  else if (month) date = month;
  if (opts.year) date = date ? (opts.day ? `${date}, ${y}` : `${date} ${y}`) : String(y);
  if (wd && date) out.push(`${wd}, ${date}`);
  else if (wd) out.push(wd);
  else if (date) out.push(date);
  if (opts.hour && opts.minute)
    out.push(`${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`);
  return out.join(', ');
}

/** A date in the given language, with Uzbek names even where the browser has none. */
export function localDate(d: Date, locale: string, opts: Intl.DateTimeFormatOptions): string {
  if (locale.startsWith('uz') && !browserHasUzbek()) return uzbekDate(d, opts);
  return d.toLocaleString(locale, opts);
}
