import { describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', async () => ({
  ...(await import('../../../client-web/src/lib/barcode-rules')),
  api: {},
  copies: {},
}));
vi.mock('./org', () => ({ orgId: () => 'o' }));
const { findOnShelf, indexShelf, onShelf } = await import('./shelf');

const rice = {
  id: 'rice',
  name: 'Rice 5kg',
  productCode: null,
  halalStatus: 'unknown',
  price: 21000,
  barcodes: [
    ['0711844120013', 1],
    ['8801007325224', 12],
  ] as [string, number][],
};
const beef = { ...rice, id: 'beef', name: 'Beef', barcodes: [['7', 1]] as [string, number][] };

describe('the items kept on the phone', () => {
  const shelf = indexShelf([rice, beef]);
  it('finds an item with or without its leading zero, and a box with its number of items', () => {
    expect(findOnShelf(shelf, '711844120013')?.item.id).toBe('rice');
    expect(findOnShelf(shelf, '8801007325224')).toEqual({ item: rice, units: 12 });
  });
  it('finds a weighed item by the item code on its label', () => {
    expect(findOnShelf(shelf, '2000070119006')).toEqual({ item: beef, units: 1 });
  });
  it('knows which codes to doubt, and does not judge what it cannot know', () => {
    expect(onShelf(shelf, '711844120013')).toBe(true);
    expect(onShelf(shelf, '8801043014809')).toBe(false);
    expect(onShelf(shelf, '2000990119005')).toBeUndefined();
    expect(onShelf(shelf, 'HP1.abc')).toBeUndefined();
    expect(onShelf(indexShelf([]), '8801043014809')).toBeUndefined();
  });
});
