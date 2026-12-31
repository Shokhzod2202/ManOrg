import { describe, expect, it } from 'vitest';
import {
  currentPeriod,
  monthRange,
  type Payment,
  payStatus,
  type Period,
  periodDates,
  splitPayment,
  toConfirm,
} from './finance-rules';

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

describe('which dates the money page opens on', () => {
  it('starts on the period running now, or this month when the supplier has none', () => {
    const now = monthRange(0);
    const open = period(now.from, now.to);
    expect(periodDates([open], null).choice).toBe('period');
    expect(periodDates([open], 'last')).toMatchObject({ choice: 'last', range: monthRange(1) });
    const none = periodDates([], 'period');
    expect(none.choice).toBe('month');
    expect(none.options.map(([c]) => c)).toEqual(['month', 'last', 'quarter']);
  });
});

describe('payments', () => {
  const unpaid = [
    { id: 'new', deliveryDate: '2026-12-20', remainingValue: 5000 },
    { id: 'old', deliveryDate: '2026-12-01', remainingValue: 3000 },
    { id: 'done', deliveryDate: '2026-11-01', remainingValue: 0 },
  ];
  it('pays the oldest delivery first and tells what is too much', () => {
    expect(splitPayment(4000, unpaid)).toEqual({
      allocations: [
        { deliveryId: 'old', amount: 3000 },
        { deliveryId: 'new', amount: 1000 },
      ],
      left: 0,
    });
    expect(splitPayment(9000, unpaid).left).toBe(1000);
  });

  it('asks the side that has to answer', () => {
    const p = (o: Partial<Payment>) => ({ status: 'pending', ...o }) as Payment;
    const sent = p({ origin: 'contractor' });
    const logged = p({ origin: 'provider' });
    expect(payStatus(sent, true)[0]).toBe('To check');
    expect(payStatus(sent, false)[0]).toBe('Waiting for supplier');
    expect(payStatus(logged, false)[0]).toBe('Please confirm');
    expect([sent, logged, p({ origin: 'provider', status: 'approved' })].map(toConfirm)).toEqual([
      false,
      true,
      false,
    ]);
  });
});
