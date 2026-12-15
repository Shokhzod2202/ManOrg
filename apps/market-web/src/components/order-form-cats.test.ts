import { describe, expect, it } from 'vitest';
import { categoriesOf } from './order-form';

describe('supplier catalog categories (decided 2026-12-15)', () => {
  it('lists each category once, in catalog order, with its product count', () => {
    const a = { id: 'a', name: 'Bakaleya' };
    const b = { id: 'b', name: 'Drinks' };
    expect(categoriesOf([{ type: b }, { type: a }, { type: null }, { type: b }, {}])).toEqual([
      { id: 'b', name: 'Drinks', n: 2 },
      { id: 'a', name: 'Bakaleya', n: 1 },
    ]);
  });
});
