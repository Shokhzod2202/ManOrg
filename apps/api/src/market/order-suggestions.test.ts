import { describe, expect, it } from 'vitest';
import { amountFor, chooseSource, type Source } from './order-suggestions';

const source = (id: string, more: Partial<Source> = {}): Source => ({
  supplier: { id, name: id, manual: false },
  itemId: `${id}-item`,
  name: 'Rice',
  step: 1,
  unit: null,
  unitPrice: 1000,
  pricePerPiece: 1000,
  lastOrdered: null,
  ...more,
});

describe('which supplier a needed item is suggested from', () => {
  it('the only one that sells it', () => {
    expect(chooseSource([])).toBeNull();
    expect(chooseSource([source('a')])).toMatchObject({
      source: { itemId: 'a-item' },
      why: 'only',
    });
  });
  it('the one it was last ordered from, even when another is cheaper', () => {
    const got = chooseSource([
      source('cheap', { pricePerPiece: 500 }),
      source('old', { lastOrdered: new Date('2026-12-01') }),
      source('last', { lastOrdered: new Date('2026-12-20') }),
    ]);
    expect(got).toMatchObject({ source: { itemId: 'last-item' }, why: 'last' });
  });
  it('else the cheapest per piece, one without a price last', () => {
    const got = chooseSource([
      source('none', { pricePerPiece: null }),
      source('dear', { pricePerPiece: 900 }),
      source('cheap', { pricePerPiece: 800 }),
    ]);
    expect(got).toMatchObject({ source: { itemId: 'cheap-item' }, why: 'cheapest' });
  });
  it('rounds up to whole boxes', () => {
    expect(amountFor(13, { step: 1, unit: null })).toBe(13);
    expect(amountFor(13, { step: 12, unit: null })).toBe(24);
    expect(amountFor(13, { step: 12, unit: 'box' })).toBe(2);
    expect(amountFor(13, { step: 1, unit: 'piece' })).toBe(13);
  });
});
