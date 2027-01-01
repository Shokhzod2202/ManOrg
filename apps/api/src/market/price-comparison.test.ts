import { describe, expect, it } from 'vitest';
import { codeKeys, comparePrices, type PricedItem } from './price-comparison';

const CODE = '8801234567893';
const code = (barcode: string, unitsPerScan = 1) => ({ barcode, unitsPerScan });
const item = (
  supplier: string,
  pricePerPiece: number,
  more: Partial<PricedItem> & { ordered?: string } = {},
): PricedItem => {
  const { ordered, ...rest } = more;
  return {
    supplier: { id: supplier, name: supplier, manual: false },
    itemId: `${supplier}-${pricePerPiece}`,
    name: `${supplier} item`,
    productId: null,
    codes: [code(CODE)],
    unit: null,
    unitsPerBox: 1,
    unitPrice: pricePerPiece,
    pricePerPiece,
    lastOrderedAt: ordered ? new Date(ordered) : null,
    ...rest,
  };
};
const names = (c: { offers: PricedItem[] }) => c.offers.map((o) => o.supplier.name);

describe('the same product at several suppliers (owner, 2027-01-01)', () => {
  it('compares a shared barcode however it is written, cheapest first', () => {
    const r = comparePrices(
      [
        item('A', 3000, { codes: [code('053800325002')] }),
        item('B', 2800, { codes: [code('0053800325002')] }),
      ],
      [],
    );
    expect(r).toHaveLength(1);
    expect(names(r[0]!)).toEqual(['B', 'A']);
    expect(r[0]).toMatchObject({ productId: null, payMore: 0 });
  });

  it('needs two suppliers: one that lists it twice is no comparison', () => {
    expect(comparePrices([item('A', 3000), item('A', 2000)], [])).toEqual([]);
  });

  it("never matches a system's own short number, or a box with a piece", () => {
    expect(codeKeys([code('0007'), code('12345')])).toEqual([]);
    const own = { codes: [code('0007')] };
    expect(comparePrices([item('A', 3000, own), item('B', 2000, own)], [])).toEqual([]);
    const box = { codes: [code(CODE, 12)] };
    expect(comparePrices([item('A', 3000), item('B', 30000, box)], [])).toEqual([]);
  });

  it("follows the store's own match before a barcode", () => {
    const products = [
      { id: 'p1', name: 'Olives', codes: [code(CODE)] },
      { id: 'p2', name: 'Dates', codes: [] },
    ];
    const r = comparePrices(
      [
        item('A', 3000),
        // Matched by hand to another product, though it carries the olives' barcode.
        item('B', 1000, { productId: 'p2' }),
        item('C', 2900, { productId: 'p1', codes: [] }),
      ],
      products,
    );
    expect(r.map((c) => [c.productId, c.name, names(c)])).toEqual([['p1', 'Olives', ['C', 'A']]]);
  });

  it('joins items through a third that carries both barcodes', () => {
    const other = '4006381333931';
    const r = comparePrices(
      [
        item('A', 3000),
        item('B', 2000, { codes: [code(other)] }),
        item('C', 2500, { codes: [code(CODE), code(other)] }),
      ],
      [],
    );
    expect(r.map(names)).toEqual([['B', 'C', 'A']]);
  });

  it('says what the last order paid too much, and puts the largest first', () => {
    const r = comparePrices(
      [
        // Ordered from A last: 200 more than B, though C was dearer still.
        item('A', 3000, { ordered: '2026-12-20' }),
        item('B', 2800),
        item('C', 3500, { ordered: '2026-11-01' }),
        // Never ordered: a wide difference, but nobody paid it.
        item('A', 9000, { codes: [code('4006381333931')] }),
        item('B', 1000, { codes: [code('4006381333931')] }),
        // Ordered from the cheapest.
        item('A', 500, { codes: [code('73513537')], ordered: '2026-12-20' }),
        item('B', 600, { codes: [code('73513537')] }),
      ],
      [],
    );
    expect(r.map((c) => [c.payMore, c.offers[0]!.pricePerPiece])).toEqual([
      [200, 2800],
      [0, 1000],
      [0, 500],
    ]);
  });
});
