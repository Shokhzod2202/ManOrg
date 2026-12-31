import { describe, expect, it } from 'vitest';
import { changePct, dayNamed, salesOf, stockTile, type TodayDelivery } from './today-rules';

const days = ['2026-12-29', '2026-12-30'];
const d = (
  contractor: string,
  deliveryDate: string,
  totalValue: number,
  x = {},
): TodayDelivery => ({
  id: 'd',
  provider: { id: 'p', name: 'P' },
  contractor: { id: contractor, name: contractor },
  deliveryDate,
  status: 'completed',
  totalValue,
  lines: [],
  ...x,
});

describe('Today', () => {
  it('adds up what was delivered per day, against the days before, best stores first', () => {
    const s = salesOf(
      [
        d('A', '2026-12-30', 100),
        d('B', '2026-12-30T00:00:00Z', 300),
        d('A', '2026-12-29', 50, { status: 'change_requested' }),
        d('A', '2026-12-28', 300),
        // Not delivered yet, or never recorded: no money.
        d('C', '2026-12-30', 999, { status: 'draft' }),
        d('C', '2026-12-30', 999, { id: null }),
      ],
      days,
    );
    expect(s).toEqual({
      perDay: [50, 400],
      now: 450,
      change: 50,
      stores: [
        ['B', 300],
        ['A', 150],
      ],
    });
  });

  it('compares with nothing when nothing was sold before', () => {
    expect(changePct(100, 0)).toBeNull();
    expect(changePct(50, 100)).toBe(-50);
  });

  it('values the stock at bought prices, or at shelf prices when none is known', () => {
    const sum = { inStock: 5, low: 2, out: 1, valueAtCost: 0, valueAtPrice: 900 } as Parameters<
      typeof stockTile
    >[0];
    expect(stockTile(sum)).toMatchObject({ worth: 900, atShelf: true });
    expect(stockTile({ ...sum, valueAtCost: 700 })).toMatchObject({ worth: 700, atShelf: false });
    expect(stockTile(sum).parts.map((p) => p.n)).toEqual([3, 2, 1]);
  });

  it('names every fifth day of a month, the first, the last and the picked one', () => {
    const named = Array.from({ length: 12 }, (_, i) => i).filter((i) => dayNamed(i, 11, 7, true));
    expect(named).toEqual([0, 4, 7, 9, 11]);
  });
});
