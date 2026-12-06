import { describe, expect, it } from 'vitest';
import { dayOpen, dayProblem, deliveryDays, localNow } from './order-terms';

// 2026-12-06 is a Sunday.
const terms = { deliveryWeekdays: [2, 5], cutoffDaysBefore: 2, cutoffTime: '15:00' };

describe('order terms (decided 2026-12-06)', () => {
  it('lists only delivery weekdays, each with its cut-off', () => {
    const days = deliveryDays(terms, '2026-12-06', '10:00', 7);
    expect(days.map((d) => d.date)).toEqual(['2026-12-08', '2026-12-11']);
    expect(days[0]).toEqual({
      date: '2026-12-08',
      orderBy: { date: '2026-12-06', time: '15:00' },
      open: true,
    });
  });

  it('closes a day at the cut-off time', () => {
    expect(dayOpen(terms, '2026-12-08', '2026-12-06', '14:59')).toBe(true);
    expect(dayOpen(terms, '2026-12-08', '2026-12-06', '15:00')).toBe(false);
    expect(dayOpen(terms, '2026-12-08', '2026-12-07', '09:00')).toBe(false);
  });

  it('explains why a day cannot be ordered', () => {
    expect(dayProblem(terms, '2026-12-09', '2026-12-06', '10:00')).toMatch(/does not deliver/);
    expect(dayProblem(terms, '2026-12-08', '2026-12-07', '10:00')).toMatch(/closed/);
    expect(dayProblem(terms, '2026-12-11', '2026-12-06', '10:00')).toBeNull();
  });

  it('treats no weekdays as every day', () => {
    const any = { deliveryWeekdays: [], cutoffDaysBefore: 1, cutoffTime: '20:00' };
    expect(deliveryDays(any, '2026-12-06', '21:00', 2).map((d) => [d.date, d.open])).toEqual([
      ['2026-12-06', false],
      ['2026-12-07', false],
      ['2026-12-08', true],
    ]);
  });

  it('reads the local date and time in a time zone', () => {
    expect(localNow('Asia/Seoul', new Date('2026-12-06T06:30:00Z'))).toEqual({
      today: '2026-12-06',
      now: '15:30',
    });
  });
});
