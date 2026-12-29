import { describe, expect, it } from 'vitest';
import { addOwn, ownPrice, switchedOwn } from './own-items';

describe('an item sold by the box and the piece (issue 163)', () => {
  const item = {
    unit: 'box' as const,
    unitsPerBox: 12,
    price: 19200,
    pricePerPiece: 1700,
    alsoByPiece: true,
  };

  it('has a price for each', () => {
    expect(ownPrice(item, 'box')).toBe(19200);
    expect(ownPrice(item, 'piece')).toBe(1700);
  });

  it('switches to the same goods, and up to whole boxes', () => {
    expect(switchedOwn(2, 'piece', 12)).toBe(24);
    expect(switchedOwn(24, 'box', 12)).toBe(2);
    expect(switchedOwn(13, 'box', 12)).toBe(2);
  });

  it('adds the same unit, and mixes in pieces', () => {
    const box = (quantity: number) => ({ quantity, unit: 'box' as const });
    const piece = (quantity: number) => ({ quantity, unit: 'piece' as const });
    expect(addOwn(undefined, box(2), 12)).toEqual(box(2));
    expect(addOwn(box(0), piece(3), 12)).toEqual(piece(3));
    expect(addOwn(box(1), box(2), 12)).toEqual(box(3));
    expect(addOwn(box(2), piece(5), 12)).toEqual(piece(29));
    expect(addOwn(piece(5), box(2), 12)).toEqual(piece(29));
  });
});
