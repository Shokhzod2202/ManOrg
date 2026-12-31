import { describe, expect, it } from 'vitest';
import { boardOf, anyDelivered, type DueNext, madePct } from './order-board';

const line = (
  productId: string,
  quantity: number,
  madeQuantity = 0,
  unitPrice: number | null = 100,
) => ({
  productId,
  productName: productId,
  sortOrder: productId === 'b' ? 0 : 1,
  typeName: null,
  quantity,
  madeQuantity,
  unitPrice,
  amount: unitPrice === null ? null : quantity * unitPrice,
});
const order = (
  id: string,
  store: string,
  start: string | null,
  lines: ReturnType<typeof line>[],
) => ({
  orderId: id,
  contractor: { id: store, name: store },
  deliveryDate: '2026-12-31',
  approxTime: start ? { start, end: start } : null,
  deliveryStatus: 'not_started',
  lines,
  amount: lines.reduce((n, l) => n + (l.amount ?? 0), 0),
});
const data = {
  orders: [
    order('1', 'Late Mart', '12:00', [line('a', 4, 4), line('b', 2, 1)]),
    order('2', 'Early Mart', '08:00', [line('a', 6)]),
    order('3', 'No time Mart', null, [line('b', 3, 0, null)]),
  ],
  totals: [
    { ...line('a', 10, 4), done: false },
    { ...line('b', 5, 1), done: false },
  ],
  amount: 1200,
  unpriced: 1,
} as unknown as DueNext;

describe('the production board', () => {
  it('lists stores by time, products in the person’s order, and counts what is made', () => {
    const b = boardOf(data, '', 'custom');
    expect(b.orders.map((o) => o.contractor.name)).toEqual([
      'Early Mart',
      'Late Mart',
      'No time Mart',
    ]);
    expect(b.totals.map((x) => x.productId)).toEqual(['b', 'a']);
    expect(boardOf(data, '', 'name').totals.map((x) => x.productId)).toEqual(['a', 'b']);
    expect([b.units, b.done, b.value, b.dates]).toEqual([15, 0, 1200, ['2026-12-31']]);
  });

  it('counts only the picked store', () => {
    const b = boardOf(data, 'Late Mart', 'custom');
    expect(b.totals.map((x) => [x.productId, x.quantity, x.madeQuantity, x.done])).toEqual([
      ['b', 2, 1, false],
      ['a', 4, 4, true],
    ]);
    expect([b.units, b.done, b.value]).toEqual([6, 1, 600]);
  });

  it('forgets a picked store with no order now, and hides money from who may not see it', () => {
    expect(boardOf(data, 'Gone', 'custom').orders).toHaveLength(3);
    expect(boardOf({ ...data, amount: null }, '', 'custom').value).toBeNull();
  });

  it('says how much is made, and when the day’s value is no longer the final one', () => {
    expect(madePct({ quantity: 3, madeQuantity: 1 })).toBe(33);
    expect(madePct({ quantity: 0, madeQuantity: 0 })).toBe(0);
    expect(anyDelivered(data.orders)).toBe(false);
    expect(anyDelivered([{ ...data.orders[0]!, deliveryStatus: 'completed' }])).toBe(true);
  });
});
