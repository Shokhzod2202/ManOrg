import { describe, expect, it } from 'vitest';
import { cutPrice, suggestMarkdown } from './markdown';

const base = {
  ahead: 0,
  quantity: 10,
  daysLeft: 5,
  perDay: 1,
  regular: 3000,
  onSale: null,
  expiresOn: '2027-01-04',
};

describe('markdown suggestion', () => {
  it('suggests a cut for what would be left on the last day', () => {
    expect(suggestMarkdown(base)).toEqual({
      leftOver: 4,
      percent: 20,
      salePrice: 2400,
      until: '2027-01-04',
    });
  });
  it('says nothing when the batch sells in time', () => {
    expect(suggestMarkdown({ ...base, perDay: 2 })).toBeNull();
  });
  it('counts the batches that expire first, and never more than the batch itself', () => {
    expect(suggestMarkdown({ ...base, perDay: 2, ahead: 6 })?.leftOver).toBe(4);
    expect(suggestMarkdown({ ...base, ahead: 50 })?.leftOver).toBe(10);
  });
  it('cuts deeper as the day comes closer, and nothing for an expired batch', () => {
    const price = (daysLeft: number) =>
      suggestMarkdown({ ...base, perDay: 0, daysLeft })?.salePrice;
    expect([7, 4, 3, 2, 1, 0, -1].map(price)).toEqual([
      2400,
      2400,
      2100,
      2100,
      1500,
      1500,
      undefined,
    ]);
  });
  it('needs a price, and keeps a sale that is already as low', () => {
    expect(suggestMarkdown({ ...base, regular: null })).toBeNull();
    expect(suggestMarkdown({ ...base, onSale: 2400 })).toBeNull();
    expect(suggestMarkdown({ ...base, onSale: 2700 })?.salePrice).toBe(2400);
  });
  it('rounds to ₩100, ₩10 below ₩1,000, and is never the regular price or free', () => {
    expect(cutPrice(4550, 30)).toBe(3200);
    expect(cutPrice(990, 20)).toBe(790);
    expect(suggestMarkdown({ ...base, regular: 10 })).toBeNull();
    expect(suggestMarkdown({ ...base, regular: 0 })).toBeNull();
  });
});
