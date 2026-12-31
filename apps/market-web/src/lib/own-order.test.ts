import { describe, expect, it } from 'vitest';
import {
  categoryCounts,
  findOwn,
  type OwnItem,
  ownSupplier,
  ownUnitOf,
  showsBothPrices,
  usualIn,
} from './own-order';

const item = (part: Partial<OwnItem> = {}): OwnItem => ({
  id: 'a',
  name: 'Oil 1 L',
  ownName: 'Sunflower oil',
  barcode: '8801007325224',
  imageUrl: null,
  thumbnailUrl: null,
  archived: false,
  unit: 'box',
  unitsPerBox: 12,
  price: 24000,
  pricePerPiece: 2100,
  alsoByPiece: true,
  ...part,
});

describe('ordering from a Manual supplier', () => {
  it('finds an item by either name or its barcode', () => {
    const list = [item(), item({ id: 'b', name: 'Tea', ownName: 'Black tea', barcode: null })];
    expect(findOwn(list, ' sunFLOWER ').map((i) => i.id)).toEqual(['a']);
    expect(findOwn(list, '73252').map((i) => i.id)).toEqual(['a']);
    expect(findOwn(list, 'tea').map((i) => i.id)).toEqual(['b']);
    expect(findOwn(list, '')).toHaveLength(2);
  });
  it('counts in what was chosen, then the usual unit, then its own', () => {
    const usual = { itemId: 'a', unit: 'piece', quantity: 13 } as const;
    expect(ownUnitOf(item(), 'box', usual)).toBe('box');
    expect(ownUnitOf(item(), undefined, usual)).toBe('piece');
    expect(ownUnitOf(item())).toBe('box');
    // Sold only by the box since: never by the piece.
    expect(ownUnitOf(item({ alsoByPiece: false }), 'piece', usual)).toBe('box');
    expect(usualIn(item(), usual, 'box')).toBe(2);
    expect(usualIn(item(), usual, 'piece')).toBe(13);
    expect(usualIn(item(), undefined, 'piece')).toBeUndefined();
  });
  it('shows the price of a box and of a piece only where they differ', () => {
    expect(showsBothPrices(item())).toBe(true);
    expect(showsBothPrices(item({ unitsPerBox: 1, alsoByPiece: false }))).toBe(false);
    expect(showsBothPrices(item({ unit: 'piece' }))).toBe(false);
  });
  it("goes by the supplier's name and keeps the store's own beside it", () => {
    const { ownName: _, ...sent } = item({ name: 'Sunflower oil' });
    const s = ownSupplier({
      id: 's',
      name: 'Market',
      archived: false,
      items: [{ ...sent, supplierName: 'Oil 1 L' }],
    });
    expect(s.items[0]).toMatchObject({ name: 'Oil 1 L', ownName: 'Sunflower oil' });
  });
  it('lists only categories that hold something, Other last', () => {
    const cats = [
      { id: 'c1', name: 'Oils', sortOrder: 0, version: 1 },
      { id: 'c2', name: 'Empty', sortOrder: 1, version: 1 },
    ];
    expect(categoryCounts(cats, [{ categoryId: null }, { categoryId: 'c1' }])).toEqual([
      { id: 'c1', name: 'Oils', n: 1 },
      { id: 'other', name: null, n: 1 },
    ]);
    expect(categoryCounts([], [{ categoryId: null }])).toEqual([]);
  });
});
