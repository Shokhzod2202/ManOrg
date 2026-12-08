import { describe, expect, it } from 'vitest';
import { parseDay } from './date-field';

describe('typed dates (decided 2026-12-08)', () => {
  it('reads the usual ways of writing a day', () => {
    expect(parseDay('2026-12-31')).toBe('2026-12-31');
    expect(parseDay('2026.12.31')).toBe('2026-12-31');
    expect(parseDay('2026/1/5')).toBe('2026-01-05');
    expect(parseDay('20261231')).toBe('2026-12-31');
    expect(parseDay(' 2026-12-31 ')).toBe('2026-12-31');
  });

  it('refuses days that do not exist and half-typed dates', () => {
    expect(parseDay('2026-02-30')).toBeNull();
    expect(parseDay('2026-13-01')).toBeNull();
    expect(parseDay('2026-12')).toBeNull();
    expect(parseDay('31/12/2026')).toBeNull();
    expect(parseDay('')).toBeNull();
  });
});
