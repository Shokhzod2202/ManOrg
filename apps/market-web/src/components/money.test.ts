import { describe, expect, it } from 'vitest';
import { currentPeriod, monthRange, type Period } from './money';

const period = (startDate: string, endDate: string, status: Period['status'] = 'open'): Period => ({
  id: startDate,
  startDate,
  endDate,
  kind: 'custom',
  status,
  openingBalance: 0,
  deliveredValue: 0,
  approvedPayments: 0,
  adjustments: 0,
  closingBalance: 0,
  closedAt: null,
});

describe('money dates (decided 2026-12-08)', () => {
  it('takes the whole month, so a delivery due later this month is in it', () => {
    expect(monthRange(0, '2026-12-08')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('goes back across a year and knows short months', () => {
    expect(monthRange(1, '2026-01-15')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(monthRange(1, '2028-03-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange(2, '2026-12-08').from).toBe('2026-10-01');
  });

  it('finds the settlement period that today falls in', () => {
    const items = [
      period('2026-11-01', '2026-11-12', 'closed'),
      period('2026-11-13', '2026-11-28', 'closed'),
      period('2026-11-29', '2026-12-12'),
      period('2026-12-13', '2026-12-28'),
    ];
    expect(currentPeriod(items, '2026-12-08')?.startDate).toBe('2026-11-29');
    expect(currentPeriod(items, '2026-12-12')?.startDate).toBe('2026-11-29');
    expect(currentPeriod(items, '2027-01-02')).toBeNull();
    expect(currentPeriod([], '2026-12-08')).toBeNull();
  });
});
