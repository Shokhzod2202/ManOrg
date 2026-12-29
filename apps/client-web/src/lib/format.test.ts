import { describe, expect, it } from 'vitest';
import { shortDate } from './format';

/** Issue 147: a moment shows its day in Seoul, not the UTC day. */
describe('shortDate', () => {
  it('gives the Seoul day of a moment', () => {
    // 02:25 on 26 December in Seoul is still 25 December in UTC.
    expect(shortDate('2026-12-25T17:25:00.000Z')).toContain('26');
    expect(shortDate('2026-12-25T17:25:00.000Z')).toBe(shortDate('2026-12-26'));
    expect(shortDate('2026-12-26T14:59:00.000Z')).toBe(shortDate('2026-12-26'));
  });

  it('keeps a calendar date as it is', () => {
    expect(shortDate('2026-12-26')).toContain('26');
    expect(shortDate('2026-12-26T00:00:00.000Z')).toBe(shortDate('2026-12-26'));
    expect(shortDate(null)).toBe('—');
  });
});
