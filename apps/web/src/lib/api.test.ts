import { describe, expect, it } from 'vitest';
import { formatDate, formatDay, formatMinutes, today } from './api';

describe('web helpers', () => {
  it('formats worked minutes', () => {
    expect(formatMinutes(5)).toBe('5 min');
    expect(formatMinutes(125)).toBe('2 h 5 min');
  });

  it('gives the calendar date in the organization time zone', () => {
    expect(today('Asia/Seoul')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const a = new Date(`${today('Asia/Seoul')}T00:00:00Z`).getTime();
    const b = new Date(`${today('Asia/Seoul', 1)}T00:00:00Z`).getTime();
    expect(b - a).toBe(86_400_000);
  });
});

describe('formatDay (decided 2026-12-04)', () => {
  it('gives the Seoul day of a moment, not the UTC day', () => {
    // 06:58 on 4 Dec in Seoul is still 3 Dec in UTC.
    expect(formatDay('2026-12-03T21:58:00.000Z')).toBe(formatDate('2026-12-04'));
    expect(formatDay('2026-12-04T03:00:00.000Z')).toBe(formatDate('2026-12-04'));
  });
});
