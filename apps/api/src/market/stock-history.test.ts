import { describe, expect, it } from 'vitest';
import { levels } from './stock-history.service';

const day = (d: string, received: number, sold: number, other = 0) => ({
  day: d,
  received,
  sold,
  other,
});

describe('the stock at the end of each day', () => {
  it('walks back from what is there now', () => {
    expect(
      levels('2027-01-03', 12, 3, [day('2027-01-03', 10, 4), day('2027-01-02', 0, 3, -1)]),
    ).toEqual([
      { date: '2027-01-01', received: 0, sold: 0, other: 0, onHand: 10 },
      { date: '2027-01-02', received: 0, sold: 3, other: -1, onHand: 6 },
      { date: '2027-01-03', received: 10, sold: 4, other: 0, onHand: 12 },
    ]);
  });
  it('never says less than nothing', () => {
    const l = levels('2027-01-02', 2, 2, [day('2027-01-02', 9, 0)]);
    expect(l.map((d) => d.onHand)).toEqual([0, 2]);
  });
});
