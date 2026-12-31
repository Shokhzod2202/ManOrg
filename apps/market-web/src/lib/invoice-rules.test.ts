import { describe, expect, it } from 'vitest';
import {
  type Invoice,
  invoiceNumber,
  newestFirst,
  openOrders,
  type Order,
  orderStage,
  payState,
} from './invoice-rules';

const invoice = (o: Partial<Invoice> = {}): Invoice => ({
  id: 'abcd1234',
  deliveryDate: '2026-12-26',
  status: 'confirmed',
  totalValue: 1000,
  paidValue: 0,
  remainingValue: 1000,
  lines: [],
  supplier: { id: 's1', name: 'Example Wholesale' },
  ...o,
});
const order = (o: Partial<Order> = {}): Order => ({
  id: 'o1',
  provider: { id: 's1', name: 'Example Wholesale' },
  deliveryDate: '2026-12-26',
  status: 'placed',
  lines: [],
  ...o,
});

describe('invoices of a store', () => {
  it('says where an invoice stands, and nothing about money to who may not see it', () => {
    const say = (o: Partial<Invoice>) => payState(invoice(o))[0];
    expect(say({})).toBe('Unpaid');
    expect(say({ paidValue: 400, remainingValue: 600 })).toBe('Part paid');
    expect(say({ paidValue: 1000, remainingValue: 0 })).toBe('Paid');
    expect(say({ totalValue: 0, remainingValue: 0 })).toBe('No charge');
    expect(say({ paidValue: null, remainingValue: null })).toBe('Delivered');
    // What the store still has to do comes before the money.
    expect(say({ status: 'completed', paidValue: 1000, remainingValue: 0 })).toBe('To approve');
    expect(say({ status: 'change_requested' })).toBe('Correction asked');
  });

  it('numbers an invoice by its day and lists the newest first', () => {
    expect(invoiceNumber(invoice())).toBe('INV-20261226-ABCD');
    const list = [invoice(), invoice({ id: 'b', deliveryDate: '2026-12-30' })];
    expect(newestFirst(list).map((i) => i.id)).toEqual(['b', 'abcd1234']);
  });

  it('keeps an order open until its supplier delivered on its day', () => {
    const orders = [
      order(),
      order({ id: 'o2', deliveryDate: '2026-12-31' }),
      order({ id: 'o3', provider: { id: 's2', name: 'Example Bakery' } }),
      order({ id: 'o4', deliveryDate: '2026-12-31', status: 'cancelled' }),
    ];
    expect(openOrders(orders, [invoice()]).map((o) => o.id)).toEqual(['o2', 'o3']);
    expect(orderStage(order(), false)[0]).toBe('Sent');
    expect(orderStage(order({ confirmedAt: 'x' }), false)[0]).toBe('Confirmed');
    expect(orderStage(order({ confirmedAt: 'x' }), true)[0]).toBe('Delivered');
  });
});
