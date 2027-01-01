import { describe, expect, it } from 'vitest';
import { levelPoints, runOutDay, soonCount, type StatItem, statItems } from './stock-statistics';

const item = (name: string, more: Partial<StatItem>): StatItem =>
  ({
    productId: name,
    name,
    state: 'ok',
    onHand: 10,
    soldLast: 0,
    daysLeft: null,
    ...more,
  }) as StatItem;
const ITEMS = [
  item('Salt', { valueAtCost: 500 }),
  item('Milk', { soldLast: 28, daysLeft: 3, valueAtCost: 900 }),
  item('Tea', { soldLast: 56, daysLeft: 20, valueAtCost: 100 }),
  item('Dates', { onHand: 0, soldLast: 7, daysLeft: 0, state: 'out' }),
  item('Never', { onHand: 0 }),
];
const names = (l: StatItem[]) => l.map((i) => i.name);

describe('Stock Statistics', () => {
  it('orders the products, and leaves out what is not in stock and does not sell', () => {
    expect(names(statItems(ITEMS, 'first', null))).toEqual(['Milk', 'Tea', 'Dates', 'Salt']);
    expect(names(statItems(ITEMS, 'worth', null))).toEqual(['Milk', 'Salt', 'Tea', 'Dates']);
    expect(names(statItems(ITEMS, 'fast', null))).toEqual(['Tea', 'Milk', 'Dates', 'Salt']);
  });
  it('counts and lists what runs out soon, not what is already out', () => {
    expect([7, 30].map((d) => soonCount(ITEMS, d))).toEqual([1, 2]);
    expect(names(statItems(ITEMS, 'first', 7))).toEqual(['Milk']);
  });
  it('gives the day an item runs out', () => {
    expect(runOutDay('2026-12-30', ITEMS[1]!)).toBe('2027-01-02');
    expect(runOutDay('2026-12-30', ITEMS[0]!)).toBeNull();
    expect(runOutDay('2026-12-30', ITEMS[3]!)).toBeNull();
  });
  it('draws the level from 0 to the most', () => {
    const d = (onHand: number) => ({ date: '', received: 0, sold: 0, other: 0, onHand });
    expect(levelPoints([d(0), d(10), d(5)], 100, 40)).toEqual([
      [0, 40],
      [50, 0],
      [100, 20],
    ]);
    expect(levelPoints([d(0)], 100, 40)).toEqual([[0, 40]]);
  });
});
