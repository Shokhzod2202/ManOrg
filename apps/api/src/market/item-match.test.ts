import { describe, expect, it } from 'vitest';
import { matchItems, type OwnProduct } from './item-match';

const product = (id: string, name: string, barcode?: string, unitsPerScan = 1): OwnProduct => ({
  id,
  name,
  barcodes: barcode ? [{ barcode, unitsPerScan }] : [],
  price: null,
});
const products = [
  product('rice5', 'Basmati Rice 5 kg', '880001'),
  product('rice10', 'Basmati Rice 10 kg', '880002'),
  product('oil', 'Sunflower oil 1 L', '880003', 12),
];
const one = (item: Omit<OwnProduct, 'price' | 'id'>, said?: string | null) =>
  matchItems(
    [{ id: 'i', ...item }],
    products,
    new Map(said === undefined ? [] : [['i', said]]),
  ).get('i')!;

describe('matchItems', () => {
  it('links by the same barcode, whatever the name', () => {
    const m = one({ name: 'Guruch', barcodes: [{ barcode: '880001', unitsPerScan: 1 }] });
    expect([m.product?.id, m.linkedBy]).toEqual(['rice5', 'barcode']);
  });

  it('only suggests when the barcode counts another number of pieces', () => {
    const m = one({ name: 'Oil', barcodes: [{ barcode: '880003', unitsPerScan: 1 }] });
    expect([m.product, m.suggestion?.id]).toEqual([null, 'oil']);
  });

  it('suggests a close name of the same size, and never links it', () => {
    expect(one({ name: 'basmati rice 5kg', barcodes: [] })).toMatchObject({
      product: null,
      suggestion: { id: 'rice5' },
    });
    expect(one({ name: 'Basmati rice 20 kg', barcodes: [] }).suggestion).toBeNull();
    expect(one({ name: 'Chicken', barcodes: [] }).suggestion).toBeNull();
  });

  it('what a person said wins over the barcode', () => {
    const item = { name: 'Rice', barcodes: [{ barcode: '880001', unitsPerScan: 1 }] };
    expect(one(item, 'rice10')).toMatchObject({ product: { id: 'rice10' }, linkedBy: 'person' });
    expect(one(item, null)).toEqual({ product: null, linkedBy: null, suggestion: null });
    // A product that was deleted since: the barcode counts again.
    expect(one(item, 'gone').linkedBy).toBe('barcode');
  });
});
