import { describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', () => ({}));
vi.mock('./truck', () => ({}));

import { linesOf, openingDay } from './order-draft';
import type { Supplier } from './suppliers';

const day = (date: string, open: boolean) => ({ date, open, orderBy: { date, time: '20:00' } });
const supplier = (type: string, days: [string, boolean][]) =>
  ({
    organization: { type },
    nextDeliveryDays: days.map(([d, o]) => day(d, o)),
  }) as unknown as Supplier;

describe('the day an order opens on', () => {
  const s = supplier('distributor', [
    ['2027-01-02', false],
    ['2027-01-05', true],
    ['2027-01-07', true],
  ]);
  it('keeps the saved day while it is still open', () => {
    expect(openingDay(s, '2027-01-07', '2027-01-01', '2027-01-02')).toBe('2027-01-07');
  });
  it('moves to the next open day once the saved one closed', () => {
    expect(openingDay(s, '2027-01-02', '2027-01-01', '2027-01-02')).toBe('2027-01-05');
    expect(openingDay(supplier('distributor', []), null, '2027-01-01', '2027-01-02')).toBe('');
  });
  it('lets a bakery take any day from today on', () => {
    const b = supplier('provider', []);
    expect(openingDay(b, '2027-01-01', '2027-01-01', '2027-01-02')).toBe('2027-01-01');
    expect(openingDay(b, '2026-12-30', '2027-01-01', '2027-01-02')).toBe('2027-01-02');
  });
});

it('counts only lines with a quantity', () => {
  expect(linesOf({ a: 2, b: 0 })).toEqual([['a', 2]]);
});
