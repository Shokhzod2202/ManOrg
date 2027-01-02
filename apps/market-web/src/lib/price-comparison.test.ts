import { describe, expect, it } from 'vitest';
import { cheaperElsewhere, type Compared, findCompared, offerLink } from './price-comparison';

const offer = (
  supplier: string,
  pricePerPiece: number,
  manual = false,
  itemId = `${supplier}-1`,
) => ({
  supplier: { id: supplier, name: supplier.toUpperCase(), manual },
  itemId,
  name: 'Dates 1 kg',
  unit: null,
  unitsPerBox: 1,
  unitPrice: pricePerPiece,
  pricePerPiece,
  lastOrderedAt: null,
});
const dates: Compared = {
  productId: 'p1',
  name: 'Medjool dates',
  payMore: 0,
  offers: [offer('a', 2600, true), offer('b', 2900), offer('c', 2900)],
};

describe("comparing suppliers' prices", () => {
  it('points at a cheaper supplier, never at the one being ordered from or at the same price', () => {
    expect([...cheaperElsewhere([dates], 'b').keys()]).toEqual(['b-1']);
    expect(cheaperElsewhere([dates], 'a').size).toBe(0);
    const same = { ...dates, offers: [offer('a', 2900), offer('b', 2900)] };
    expect(cheaperElsewhere([same], 'b').size).toBe(0);
  });

  it("opens the supplier's order page with the item found", () => {
    expect(offerLink(dates.offers[0]!)).toBe('/app/suppliers/own/a/order?q=Dates%201%20kg');
    expect(offerLink(dates.offers[1]!)).toBe('/app/order?supplier=b&q=Dates%201%20kg');
  });

  it('finds by product or supplier', () => {
    expect(findCompared([dates], 'dates medjool')).toHaveLength(1);
    expect(findCompared([dates], 'B')).toHaveLength(1);
    expect(findCompared([dates], 'rice')).toHaveLength(0);
  });
});
