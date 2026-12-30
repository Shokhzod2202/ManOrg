import { describe, expect, it } from 'vitest';
import { type IngredientOrder, ingredientsNow, waitingTiles } from './producer-today';

describe("a producer's Today", () => {
  it('shows what waits, with a mark on ingredient orders still to buy', () => {
    const w = {
      applications: 1,
      deliveryChangeRequests: 2,
      ingredientOrders: 5,
      ingredientOrdersToBuy: 3,
    };
    expect(waitingTiles(w, true).map((x) => [x.href, x.n, x.alert])).toEqual([
      ['/app/people', 1, undefined],
      ['/app/shifts', 0, undefined],
      ['/app/orders', 0, undefined],
      ['/app/deliveries?changes=1', 2, undefined],
      ['/app/ingredient-orders', 5, 3],
    ]);
    // A store in this app has only its people.
    expect(waitingTiles(w, false)).toHaveLength(2);
  });

  it('sorts ingredients: arrived in the last 3 days newest first, on the way, to buy', () => {
    const o = (id: string, status: string, checkedAt: string | null = null) =>
      ({ id, status, checkedAt }) as IngredientOrder;
    const now = ingredientsNow(
      [
        o('old', 'checked', '2026-12-20T00:00:00Z'),
        o('a', 'checked', '2026-12-28T00:00:00Z'),
        o('b', 'checked', '2026-12-29T00:00:00Z'),
        o('c', 'fulfilled'),
        o('d', 'requested'),
        o('e', 'requested'),
      ],
      Date.parse('2026-12-30T00:00:00Z'),
    );
    expect(now.arrived.map((x) => x.id)).toEqual(['b', 'a']);
    expect(now.onTheWay.map((x) => x.id)).toEqual(['c']);
    expect(now.toBuy).toBe(2);
  });
});
