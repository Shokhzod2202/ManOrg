import { describe, expect, it } from 'vitest';
import { move, sortSuppliers, type Supplier } from './suppliers';

const s = (id: string, name: string, status: Supplier['status'] = 'approved'): Supplier => ({
  linkId: id,
  status,
  organization: {
    id,
    name,
    type: 'distributor',
    typeLabel: 'Distributor',
    phone: null,
    address: null,
  },
  tier: null,
  terms: {} as Supplier['terms'],
  nextDeliveryDays: [],
});

describe('supplier order (decided 2026-12-07)', () => {
  it('follows the saved order, then new ones A to Z, waiting ones last', () => {
    const items = [
      s('a', 'Alpha'),
      s('w', 'Waiting', 'pending'),
      s('c', 'Charlie'),
      s('b', 'Bravo'),
    ];
    expect(sortSuppliers(items, ['c', 'a']).map((x) => x.organization.id)).toEqual([
      'c',
      'a',
      'b',
      'w',
    ]);
    expect(sortSuppliers(items).map((x) => x.organization.id)).toEqual(['a', 'b', 'c', 'w']);
  });

  it('moves one up or down and stops at the ends', () => {
    expect(move(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(move(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(move(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });
});
