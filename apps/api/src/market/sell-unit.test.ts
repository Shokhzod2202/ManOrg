import { describe, expect, it } from 'vitest';
import { orderUnit, sellUnitProblem } from './sell-unit';

describe('ordering by the box or the item (decided 2026-12-08, owner)', () => {
  it('uses the seller’s choice only when the product has a box size', () => {
    expect(orderUnit(10, 'box')).toBe('box');
    expect(orderUnit(10, 'both')).toBe('both');
    expect(orderUnit(10, 'item')).toBe('item');
    expect(orderUnit(null, 'box')).toBe('item');
  });

  it('asks for whole boxes only when sold by the box', () => {
    const p = { name: 'Bulgur', caseQuantity: 10, sellUnit: 'box' };
    expect(sellUnitProblem(p, 20)).toBeNull();
    expect(sellUnitProblem(p, 0)).toBeNull();
    expect(sellUnitProblem(p, 15)).toBe('Bulgur is sold by the box of 10. Order a multiple of 10.');
    expect(sellUnitProblem({ ...p, sellUnit: 'both' }, 15)).toBeNull();
    expect(sellUnitProblem({ ...p, caseQuantity: null }, 15)).toBeNull();
  });
});
