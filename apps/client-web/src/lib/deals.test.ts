import { describe, expect, it } from 'vitest';
import { countingPrice, dealsOf, slideAt } from './deals';
import type { Card } from './types';

const card = (name: string, more: Partial<Card>): Card =>
  ({ productId: name, name, priceSource: 'app', price: 800, was: 1000, ...more }) as Card;

describe('app-only sales in the top bar', () => {
  it('keeps only app prices below the shelf price, biggest cut first', () => {
    const d = dealsOf([
      card('a', {}),
      card('b', { price: 500 }),
      card('member', { priceSource: 'member' }),
      card('same', { price: 1000 }),
      card('no shelf price', { was: null }),
    ]);
    expect(d.map((x) => [x.name, x.percent, x.save])).toEqual([
      ['b', 50, 500],
      ['a', 20, 200],
    ]);
    // 199 of 1000 is 19.9%: never said as 20%.
    expect(dealsOf([card('a', { price: 801 })])[0]!.percent).toBe(19);
  });
  it('greets first, then one product at a time, and greets again after four', () => {
    const turn = (n: number, steps: number) =>
      Array.from({ length: steps }, (_, i) => slideAt(i, n));
    expect(turn(0, 3)).toEqual([null, null, null]);
    expect(turn(2, 5)).toEqual([null, 0, 1, null, 0]);
    expect(turn(5, 8)).toEqual([null, 0, 1, 2, 3, null, 4, null]);
  });
  it('counts the price down from the old one to the exact new one', () => {
    const d = { was: 4500, price: 3455 };
    expect(countingPrice(d, 0)).toBe(4500);
    expect(countingPrice(d, 0.5)).toBeLessThan(4000);
    expect(countingPrice(d, 1)).toBe(3455);
  });
});
