import { describe, expect, it } from 'vitest';
import { usualQuantities } from './usual-order';

const o = (deliveryDate: string, lines: [string, number][]) => ({
  deliveryDate,
  lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
});

describe('usual order quantities (decided 2026-12-10)', () => {
  it('needs a product in at least 2 orders and half of them, and takes the median', () => {
    // 2026-12-01..04 are Tue..Fri; the 12th is a Saturday, so all orders count.
    const g = usualQuantities(
      [
        o('2026-12-04', [
          ['bread', 10],
          ['milk', 2],
        ]),
        o('2026-12-03', [['bread', 12]]),
        o('2026-12-02', [
          ['bread', 30],
          ['cake', 1],
        ]),
        o('2026-12-01', [
          ['bread', 11],
          ['milk', 4],
        ]),
      ],
      '2026-12-12',
    );
    expect(g).toEqual({
      basedOn: 4,
      sameWeekday: false,
      items: [
        { productId: 'bread', quantity: 12, times: 4 },
        { productId: 'milk', quantity: 3, times: 2 },
      ],
    });
  });

  it('uses only the same weekday when there are 2 such orders', () => {
    const g = usualQuantities(
      [
        o('2026-12-05', [['bread', 40]]), // Saturday
        o('2026-12-04', [['bread', 10]]),
        o('2026-11-28', [['bread', 44]]), // Saturday
      ],
      '2026-12-12',
    );
    expect(g.sameWeekday).toBe(true);
    expect(g.items).toEqual([{ productId: 'bread', quantity: 42, times: 2 }]);
  });

  it('guesses nothing from a single order', () => {
    expect(usualQuantities([o('2026-12-04', [['bread', 10]])], '2026-12-12').items).toEqual([]);
  });
});
