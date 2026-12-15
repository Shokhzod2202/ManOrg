import { describe, expect, it } from 'vitest';
import { rowMatchesFilter, type StatusItem } from './stock-status';

const low = {
  productId: 'p',
  name: 'Milk',
  productCode: null,
  onHand: 2,
  state: 'low',
  soldLast: 4,
  perDay: 1,
  daysLeft: 2,
  suggest: 0,
  caseQuantity: null,
  suggestBoxes: null,
  expired: false,
  expiringSoon: false,
} satisfies StatusItem;

describe('rowMatchesFilter', () => {
  it('Needs count shows only rows that need a count', () => {
    expect(rowMatchesFilter('needs_count', true, low)).toBe(true);
    expect(rowMatchesFilter('needs_count', false, low)).toBe(false);
    expect(rowMatchesFilter('needs_count', true, undefined)).toBe(true);
  });

  it('the other filters still follow the pace tiles', () => {
    expect(rowMatchesFilter('low', false, low)).toBe(true);
    expect(rowMatchesFilter('out', true, low)).toBe(false);
    expect(rowMatchesFilter('all', false, undefined)).toBe(true);
  });
});
