import { intl, t } from './i18n';

/** Dates and words for the shift calendar (the Bakery app's, decided 2026-12-26, owner). */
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

/** Minutes as "7 h 45". */
export const hoursText = (min: number) =>
  `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;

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

/** What a red mark says, in the person's language. */
export function flagText(f: Flag): string {
  const n = f.minutes ?? 0;
  switch (f.code) {
    case 'OUTSIDE_BAKERY': {
      const where =
        f.distanceM == null ? t('position unknown') : t('about {d} m away', { d: f.distanceM });
      return f.action === 'end'
        ? t('Ended away from the workplace ({where}).', { where })
        : f.action === 'pause'
          ? t('Paused away from the workplace ({where}).', { where })
          : t('Resumed away from the workplace ({where}).', { where });
    }
    case 'LATE_START':
      return t('Started {n} minutes late.', { n });
    case 'EARLY_END':
      return t('Ended {n} minutes early.', { n });
    case 'MISSING_PUNCH':
      return t('Planned shift with no punch.');
    case 'UNPLANNED':
      return t('Punched with no planned shift.');
    case 'NOT_ENDED':
      return t('Shift not ended after the planned end.');
    default:
      return f.message;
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
