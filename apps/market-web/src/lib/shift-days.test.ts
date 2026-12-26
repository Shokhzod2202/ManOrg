import { describe, expect, it } from 'vitest';
import {
  fromField,
  moveBy,
  type PunchEvent,
  rangeOf,
  requestTimes,
  resumeIds,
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
