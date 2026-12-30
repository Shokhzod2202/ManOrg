import { describe, expect, it } from 'vitest';
import { taxPeriod } from './tax-period';

describe('taxPeriod', () => {
  it('finds the calendar quarter, half year and year', () => {
    expect(taxPeriod('2026-12-29', 'quarter')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(taxPeriod('2026-06-30', 'half')).toEqual({ from: '2026-01-01', to: '2026-06-30' });
    expect(taxPeriod('2026-07-01', 'half')).toEqual({ from: '2026-07-01', to: '2026-12-31' });
    expect(taxPeriod('2026-07-01', 'year')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
  });
  it('goes back over a year end', () => {
    expect(taxPeriod('2027-01-02', 'half', 1)).toEqual({ from: '2026-07-01', to: '2026-12-31' });
    expect(taxPeriod('2027-01-02', 'quarter', 5)).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(taxPeriod('2024-05-01', 'quarter', 1)).toEqual({ from: '2024-01-01', to: '2024-03-31' });
  });
});
