import { mark } from './mark';

/** Dates and rules of the shift calendar, for the website and the app alike. */
export type Span = 'day' | 'week' | 'month';
export const SPANS = ['day', 'week', 'month'] as const;

export interface PunchEvent {
  id: string;
  eventType: 'start' | 'pause' | 'end';
  occurredAt: string;
  source: 'self' | 'admin';
  addedByAdmin?: boolean;
  outsideBakery?: boolean;
  version?: number;
}
export interface Flag {
  code: string;
  message: string;
  minutes?: number | null;
  action?: string;
  distanceM?: number | null;
}
export interface PlannedShift {
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
}
export interface ShiftDay {
  date: string;
  planned: PlannedShift | null;
  sessions: {
    startedAt: string;
    endedAt: string | null;
    status: 'working' | 'paused' | 'ended';
    events: PunchEvent[];
  }[];
  workedMinutes: number;
  flags: Flag[];
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The first and last day shown: a day, a week from Monday, or a calendar month. */
export function rangeOf(span: Span, anchor: string): { from: string; to: string } {
  if (span === 'day') return { from: anchor, to: anchor };
  if (span === 'week') {
    const wd = new Date(`${anchor}T00:00:00Z`).getUTCDay();
    const from = addDays(anchor, wd === 0 ? -6 : 1 - wd);
    return { from, to: addDays(from, 6) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  return { from, to: addDays(moveBy('month', from, 1), -1) };
}

/** The same place one day, week or month earlier or later. */
export function moveBy(span: Span, anchor: string, step: number): string {
  if (span === 'day') return addDays(anchor, step);
  if (span === 'week') return addDays(anchor, 7 * step);
  const d = new Date(`${anchor.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + step);
  return d.toISOString().slice(0, 10);
}

/** Minutes as "7 h 45": the words to translate and its numbers. */
export const HOURS = mark('{h} h {m}');
export const hoursOf = (min: number) => ({
  h: Math.floor(min / 60),
  m: String(min % 60).padStart(2, '0'),
});

/** A punch time for a date-and-time field, and back. Seoul is UTC+9 with no daylight saving. */
export const toField = (iso: string) =>
  new Date(new Date(iso).getTime() + 9 * 3_600_000).toISOString().slice(0, 16);
export const fromField = (v: string) => new Date(`${v}:00+09:00`).toISOString();

/** A correction's start and end; an end at or before the start is on the next day. */
export function requestTimes(date: string, start: string, end: string) {
  return {
    requestedStart: fromField(`${date}T${start}`),
    requestedEnd: fromField(`${end <= start ? addDays(date, 1) : date}T${end}`),
  };
}

/** What a red mark says: the sentence to translate and its values. */
export function flagWords(f: Flag): { text: string; n: number; away: string | null } {
  const n = f.minutes ?? 0;
  const said = (text: string) => ({ text, n, away: null });
  switch (f.code) {
    case 'OUTSIDE_BAKERY':
      return {
        n: f.distanceM ?? 0,
        away: f.distanceM == null ? mark('position unknown') : mark('about {d} m away'),
        text:
          f.action === 'end'
            ? mark('Ended away from the workplace ({where}).')
            : f.action === 'pause'
              ? mark('Paused away from the workplace ({where}).')
              : mark('Resumed away from the workplace ({where}).'),
      };
    case 'LATE_START':
      return said(mark('Started {n} minutes late.'));
    case 'EARLY_END':
      return said(mark('Ended {n} minutes early.'));
    case 'MISSING_PUNCH':
      return said(mark('Planned shift with no punch.'));
    case 'UNPLANNED':
      return said(mark('Punched with no planned shift.'));
    case 'NOT_ENDED':
      return said(mark('Shift not ended after the planned end.'));
    default:
      return said(f.message);
  }
}

/** The ids of the starts that are a return from a pause (the Resume button). */
export function resumeIds(events: PunchEvent[]): Set<string> {
  const sorted = [...events].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
  return new Set(
    sorted
      .filter((e, i) => e.eventType === 'start' && sorted[i - 1]?.eventType === 'pause')
      .map((e) => e.id),
  );
}

export interface ShiftBoard {
  employees: {
    employee: { id: string; name: string };
    removedOn: string | null;
    color: number;
    days: ShiftDay[];
  }[];
}
/** People's colours; never red, which is kept for differences. */
export const PERSON_COLORS = [
  '#e3ecfb',
  '#e5f4ea',
  '#fdf0d9',
  '#efe6fa',
  '#dff3f5',
  '#fbe7f0',
  '#eceff3',
  '#f3f0dc',
];

/** Marks compare with the plan, so hiding the plan hides them, except "away from the workplace". */
export const flagsShown = (day: ShiftDay | undefined, showPlan: boolean): Flag[] =>
  (day?.flags ?? []).filter((f) => showPlan || f.code === 'OUTSIDE_BAKERY');
/** Whether a day has something to draw: punches, or a plan while plans are shown. */
export const hasShift = (day: ShiftDay | undefined, showPlan: boolean): day is ShiftDay =>
  !!day && (day.sessions.length > 0 || (showPlan && day.planned !== null));

export interface PlanDay {
  weekday: number;
  startTime: string;
  endTime: string;
}
export interface WeekPlan {
  employee: { id: string; name: string };
  days: PlanDay[];
}

/** Weekdays from Monday, as plans number them: 0 is Sunday. */
export const WEEK = [1, 2, 3, 4, 5, 6, 0];
/** A week in as few lines as it takes: the days that share the same times, from Monday. */
export function sameTimes(days: PlanDay[]): { times: string; days: number[] }[] {
  const out: { times: string; days: number[] }[] = [];
  for (const w of WEEK) {
    const d = days.find((x) => x.weekday === w);
    if (!d) continue;
    const times = `${d.startTime}–${d.endTime}`;
    const same = out.find((g) => g.times === times);
    if (same) same.days.push(w);
    else out.push({ times, days: [w] });
  }
  return out;
}

/** A correction someone asked for, waiting for an admin. */
export interface Correction {
  id: string;
  employee: { id: string; name: string };
  shiftDate: string;
  original: { start: string | null; end: string | null };
  requested: { start: string; end: string };
  reason: string | null;
}

export interface Advance {
  id: string;
  amount: number;
  paidOn: string;
  note: string | null;
  cancelledAt: string | null;
}
export interface PersonHours {
  employee: { id: string; name: string };
  removedOn: string | null;
  minutes: number;
  daysWorked: number;
  unfinished: number;
  openSince: string[];
  days: { date: string; minutes: number; shifts: number }[];
  advances: { total: number; items: Advance[] };
  hourlyRate: number | null;
  laborCost: number | null;
}
/** One month's hours of everyone, from ended shifts only (GET /work-hours). */
export interface WorkMonth {
  month: string;
  from: string;
  to: string;
  today: string;
  people: PersonHours[];
  totals: { minutes: number; advances: number };
}
export const monthMoved = (month: string, by: number): string =>
  moveBy('month', `${month}-01`, by).slice(0, 7);
