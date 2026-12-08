import { describe, expect, it } from 'vitest';
import { uzbekDate } from './dates';

describe('Uzbek dates without browser data (decided 2026-12-08)', () => {
  const d = new Date('2026-12-08T01:30:00Z'); // Tue 8 Dec, 10:30 in Seoul
  it('writes weekday, day and month the Uzbek way', () => {
    expect(
      uzbekDate(d, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Seoul' }),
    ).toBe('Sesh, 8-dek');
  });
  it('writes month and year, and date with time', () => {
    expect(uzbekDate(d, { month: 'long', year: 'numeric', timeZone: 'UTC' })).toBe('dekabr 2026');
    expect(uzbekDate(d, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })).toBe(
      '8-dek, 2026',
    );
    expect(
      uzbekDate(d, {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Seoul',
      }),
    ).toBe('8-dek, 10:30');
    expect(uzbekDate(new Date(Date.UTC(2023, 0, 2)), { weekday: 'short', timeZone: 'UTC' })).toBe(
      'Dush',
    );
  });
});
