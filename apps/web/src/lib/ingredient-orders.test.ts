import { describe, expect, it } from 'vitest';
import { ingredientBoard, remindFrom } from './ingredient-orders';
import type { IngredientOrder } from './producer-today';

const NOW = Date.parse('2026-12-30T03:00:00Z');
const order = (id: string, over: Partial<IngredientOrder>, source = 'Market') =>
  ({
    id,
    status: 'requested',
    quantity: 2,
    checkedAt: null,
    ingredient: { id: `i${id}`, name: id, source, packQuantity: 1, packUnit: 'kg' },
    ...over,
  }) as IngredientOrder;

describe('ingredient orders', () => {
  it('groups what is to buy by place, with what the priced ones cost', () => {
    const b = ingredientBoard(
      [
        order('milk', { packPrice: 3000 }, 'Mart'),
        order('flour', { packPrice: 20000, quantity: 3 }),
        order('salt', { packPrice: null }),
        order('yeast', { packPrice: null }, 'Online'),
      ],
      NOW,
    );
    expect(b.shops.map((s) => [s.shop, s.list.length, s.cost])).toEqual([
      ['Market', 2, 60000],
      ['Mart', 1, 6000],
      ['Online', 1, null],
    ]);
  });

  it('keeps what arrived in the last 3 days apart from earlier', () => {
    const b = ingredientBoard(
      [
        order('new', { status: 'checked', checkedAt: '2026-12-28T03:00:00Z' }),
        order('old', { status: 'checked', checkedAt: '2026-12-20T03:00:00Z' }),
        order('way', { status: 'fulfilled' }),
      ],
      NOW,
    );
    expect(b.arrived.map((o) => o.id)).toEqual(['new']);
    expect(b.earlier.map((o) => o.id)).toEqual(['old']);
    expect(b.bought.map((o) => o.id)).toEqual(['way']);
  });

  it('allows a reminder an hour after the order or the last reminder', () => {
    const createdAt = '2026-12-30T01:00:00Z';
    expect(remindFrom({ createdAt, remindedAt: null }, NOW)).toBeNull();
    expect(remindFrom({ createdAt, remindedAt: '2026-12-30T02:30:00Z' }, NOW)).toEqual(
      new Date('2026-12-30T03:30:00Z'),
    );
  });
});
