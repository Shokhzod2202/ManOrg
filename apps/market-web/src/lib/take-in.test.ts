import { describe, expect, it } from 'vitest';
import { correctionLines, type DeliveryRow } from './delivery-rules';
import { NEW, SKIP, type TakeInPreview, takeInLines, takeInRows } from './take-in';

const preview = (canCreate: boolean): TakeInPreview => ({
  received: false,
  canCreate,
  lines: [
    {
      supplierProductId: 'a',
      productName: 'Rice',
      deliveredQuantity: 8,
      barcodes: ['1'],
      match: { id: 'mine', name: 'My rice', by: 'barcode' },
    },
    { supplierProductId: 'b', productName: 'Tea', deliveredQuantity: 2, barcodes: [], match: null },
  ],
});

describe('taking a delivery into stock', () => {
  it('starts on the matched item and offers a new item only to who may add one', () => {
    expect(takeInRows(preview(true)).a?.productId).toBe('mine');
    expect(takeInRows(preview(true)).b?.productId).toBe(NEW);
    expect(takeInRows(preview(false)).b?.productId).toBe('');
  });

  it('leaves what the POS has not got out of stock', () => {
    const p = { ...preview(false), posName: 'UP Solution' };
    const rows = takeInRows(p);
    expect(rows.a?.productId).toBe('mine');
    expect(rows.b?.productId).toBe(SKIP);
    expect(takeInLines(p, rows)).toEqual([
      { supplierProductId: 'a', quantity: 8 },
      { supplierProductId: 'b', quantity: 0 },
    ]);
  });

  it('names an item only where the person chose another one', () => {
    const p = preview(true);
    const rows = takeInRows(p);
    expect(takeInLines(p, rows)).toEqual([
      { supplierProductId: 'a', quantity: 8 },
      { supplierProductId: 'b', create: true, quantity: 2 },
    ]);
    rows.a = { productId: 'other', quantity: '7', expiresOn: '2027-03-01' };
    expect(takeInLines(p, rows)[0]).toEqual({
      supplierProductId: 'a',
      productId: 'other',
      quantity: 7,
      expiresOn: '2027-03-01',
    });
  });
});

describe('asking for a correction', () => {
  it('sends only what differs, and what came without being ordered', () => {
    const d = {
      lines: [
        { productId: 'a', productName: 'Rice', deliveredQuantity: 8 },
        { productId: 'b', productName: 'Tea', deliveredQuantity: 2 },
      ],
    } as DeliveryRow;
    expect(correctionLines(d, { a: 8, b: 2 }, [])).toEqual([]);
    expect(
      correctionLines(d, { a: 6, b: 2 }, [
        { productId: 'c', name: 'Oil', qty: 1 },
        { productId: 'e', name: 'Dates', qty: 0 },
      ]),
    ).toEqual([
      { productId: 'a', deliveredQuantity: 6 },
      { productId: 'c', deliveredQuantity: 1 },
    ]);
  });
});
