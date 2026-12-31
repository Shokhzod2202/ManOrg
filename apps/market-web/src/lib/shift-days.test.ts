import { describe, expect, it } from 'vitest';
import {
  type Flag,
  flagsShown,
  flagText,
  fromField,
  hasShift,
  moveBy,
  type PunchEvent,
  rangeOf,
  requestTimes,
  resumeIds,
  sameTimes,
  type ShiftDay,
  toField,
} from './shift-days';

describe('shift calendar dates', () => {
  it('shows a day, a week from Monday, and a whole month', () => {
    expect(rangeOf('day', '2026-12-26')).toEqual({ from: '2026-12-26', to: '2026-12-26' });
    expect(rangeOf('week', '2026-12-27')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(rangeOf('week', '2026-12-21')).toEqual({ from: '2026-12-21', to: '2026-12-27' });
    expect(rangeOf('month', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('moves by the span, over month and year ends', () => {
    expect(moveBy('day', '2026-12-31', 1)).toBe('2027-01-01');
    expect(moveBy('week', '2027-01-03', -1)).toBe('2026-12-27');
    expect(moveBy('month', '2026-01-31', 1)).toBe('2026-02-01');
  });

  it('writes times in Seoul, and a night shift ends the next day', () => {
    expect(fromField('2026-12-26T09:00')).toBe('2026-12-26T00:00:00.000Z');
    expect(toField('2026-12-25T23:30:00.000Z')).toBe('2026-12-26T08:30');
    expect(requestTimes('2026-12-26', '22:00', '06:00')).toEqual({
      requestedStart: '2026-12-26T13:00:00.000Z',
      requestedEnd: '2026-12-26T21:00:00.000Z',
    });
  });

  it('knows a return from a pause from a new start', () => {
    const e = (id: string, eventType: PunchEvent['eventType'], h: number): PunchEvent => ({
      id,
      eventType,
      occurredAt: `2026-12-26T0${h}:00:00.000Z`,
      source: 'self',
    });
    expect([...resumeIds([e('c', 'start', 4), e('a', 'start', 1), e('b', 'pause', 3)])]).toEqual([
      'c',
    ]);
  });
});

describe('what a day of the calendar shows', () => {
  const away: Flag = { code: 'OUTSIDE_BAKERY', message: '', action: 'end', distanceM: 250 };
  const day: ShiftDay = {
    date: '2026-12-29',
    planned: {
      startDate: '2026-12-29',
      endDate: '2026-12-29',
      startTime: '09:00',
      endTime: '18:00',
    },
    sessions: [],
    workedMinutes: 0,
    flags: [{ code: 'MISSING_PUNCH', message: '' }, away],
  };

  it('hides the plan and its marks together, but never "away from the workplace"', () => {
    expect(flagsShown(day, true)).toHaveLength(2);
    expect(flagsShown(day, false)).toEqual([away]);
    expect(hasShift(day, true)).toBe(true);
    expect(hasShift(day, false)).toBe(false);
    expect(hasShift(undefined, true)).toBe(false);
  });

  it('says each mark with its numbers', () => {
    expect(flagText(away)).toBe('Ended away from the workplace (about 250 m away).');
    expect(flagText({ code: 'LATE_START', message: '', minutes: 7 })).toBe(
      'Started 7 minutes late.',
    );
    expect(flagText({ code: 'NEW_ONE', message: 'From the server.' })).toBe('From the server.');
  });
});

it('says a week in as few lines as it takes, from Monday', () => {
  const d = (weekday: number, startTime: string) => ({ weekday, startTime, endTime: '18:00' });
  expect(sameTimes([d(0, '10:00'), d(1, '09:00'), d(2, '09:00'), d(6, '10:00')])).toEqual([
    { times: '09:00–18:00', days: [1, 2] },
    { times: '10:00–18:00', days: [6, 0] },
  ]);
  expect(sameTimes([])).toEqual([]);
});
