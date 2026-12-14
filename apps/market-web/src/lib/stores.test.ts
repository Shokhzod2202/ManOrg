import { describe, expect, it } from 'vitest';
import type { Order } from '../components/order-process';
import { isOpen, openByStore, storeMatches } from './stores';

const order = (id: string, store: string, date: string, extra: Partial<Order> = {}): Order => ({
  id,
  provider: { id: 'p', name: 'COREATIVE' },
  contractor: { id: store, name: store },
  deliveryDate: date,
  status: 'placed',
  lines: [],
  version: 1,
  ...extra,
});

describe('openByStore (decided 2026-12-14)', () => {
  it('puts the order due next first and counts the orders for that day', () => {
    const m = openByStore([
      order('c', 'a', '2026-12-20'),
      order('a', 'a', '2026-12-18'),
      order('b', 'a', '2026-12-18'),
      order('d', 'b', '2026-12-19'),
    ]);
    expect(m.get('a')?.due.id).toBe('a');
    expect(m.get('a')?.dueCount).toBe(2);
    expect(m.get('a')?.open.map((o) => o.id)).toEqual(['a', 'b', 'c']);
    expect(m.get('b')?.dueCount).toBe(1);
  });

  it('leaves out delivered and cancelled orders, so an older undelivered one stays due', () => {
    const m = openByStore([
      order('old', 'a', '2026-12-10'),
      order('done', 'a', '2026-12-08', { delivery: { id: 'd', status: 'completed' } }),
      order('gone', 'b', '2026-12-18', { status: 'cancelled' }),
    ]);
    expect(m.get('a')?.due.id).toBe('old');
    expect(m.has('b')).toBe(false);
    expect(isOpen(order('x', 'a', '2026-12-18', { delivery: { id: 'd', status: 'draft' } }))).toBe(
      true,
    );
  });

  it('filters stores by whether an order is due', () => {
    expect(storeMatches('all', false)).toBe(true);
    expect(storeMatches('due', true)).toBe(true);
    expect(storeMatches('due', false)).toBe(false);
    expect(storeMatches('none', false)).toBe(true);
  });
});
