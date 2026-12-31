import { describe, expect, it } from 'vitest';
import type { Order } from '../components/order-process';
import { forJob, historyByStore, nextStep } from './seller-rules';
import { byDue, type Customer, inStoreSet, isOpen, openByStore, storeMatches } from './stores';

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

describe('a distributor’s orders', () => {
  const at = (o: Partial<Order>) => order('x', 'a', '2026-12-18', o);

  it('names one next step at a time, and none when it is over', () => {
    expect(nextStep(at({}))).toBe('process');
    expect(nextStep(at({ processingAt: 'x' }))).toBe('confirm');
    expect(nextStep(at({ processingAt: 'x', confirmedAt: 'x' }))).toBe('complete');
    expect(nextStep(at({ delivery: { id: 'd', status: 'completed' } }))).toBeNull();
    expect(nextStep(at({ status: 'cancelled' }))).toBeNull();
  });

  it('keeps delivered and cancelled orders by store for the week’s history', () => {
    const done = { delivery: { id: 'd', status: 'confirmed' } };
    const list = [
      order('1', 'b', '2026-12-18', done),
      order('2', 'a', '2026-12-18', { status: 'cancelled' }),
      order('3', 'b', '2026-12-19', done),
      order('4', 'a', '2026-12-19'),
    ];
    expect(historyByStore(list).map(([s, o]) => [s, o.map((x) => x.id)])).toEqual([
      ['a', ['2']],
      ['b', ['1', '3']],
    ]);
  });

  it('puts people marked for a job first, then by name', () => {
    const who = (name: string, ...workRoles: string[]) => ({
      displayName: null,
      workRoles,
      user: { id: name, name },
    });
    const all = [who('Zafar', 'driver'), who('Aziz'), who('Mina', 'driver')];
    expect(forJob(all, 'driver').map((m) => m.user.name)).toEqual(['Mina', 'Zafar', 'Aziz']);
  });
});

describe('the Stores list', () => {
  const store = (id: string, tier?: string) =>
    ({
      organization: { id, name: id },
      tier: tier ? { id: tier, name: tier, discountPercent: 5 } : null,
    }) as Customer;

  it('puts the store whose order is due first on top, and stores with none last', () => {
    const due = openByStore([order('1', 'b', '2026-12-19'), order('2', 'c', '2026-12-18')]);
    const list = [store('a'), store('b'), store('c'), store('0')].sort(byDue(due));
    expect(list.map((x) => x.organization.id)).toEqual(['c', 'b', '0', 'a']);
  });

  it('keeps a price tier or a store group', () => {
    const groups = [{ id: 'g', name: 'Busan', archived: false, storeIds: ['a'] }];
    expect(inStoreSet(store('a', 'gold'), 'tier:gold', groups)).toBe(true);
    expect(inStoreSet(store('a'), 'tier:gold', groups)).toBe(false);
    expect(inStoreSet(store('a'), 'group:g', groups)).toBe(true);
    expect(inStoreSet(store('b'), 'group:g', groups)).toBe(false);
    expect(inStoreSet(store('b'), '', groups)).toBe(true);
  });
});
