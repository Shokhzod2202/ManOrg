import { describe, expect, it } from 'vitest';
import { rowMatchesFilter, showsInList, type StatusItem } from './stock-status';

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

describe('what the store stopped selling (decided 2026-12-29)', () => {
  const row = { stopped: true, needsCount: true, justChanged: false, searching: false };
  const status = { state: 'stopped', suggest: 0, expired: false, expiringSoon: true } as StatusItem;

  it('is in its own list only, or when searched for, or expiring on the shelf', () => {
    expect(showsInList('stopped', row, status)).toBe(true);
    for (const f of ['all', 'to_order', 'low', 'out', 'not_selling', 'needs_count'] as const)
      expect(showsInList(f, row, status)).toBe(false);
    expect(showsInList('all', { ...row, searching: true }, status)).toBe(true);
    expect(showsInList('expiring', row, status)).toBe(true);
  });

  it('stays where it was tapped, and the others are as before', () => {
    expect(showsInList('out', { ...row, justChanged: true }, status)).toBe(true);
    expect(showsInList('stopped', { ...row, stopped: false }, status)).toBe(false);
    expect(showsInList('needs_count', { ...row, stopped: false }, status)).toBe(true);
  });
});
