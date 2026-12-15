import { describe, expect, it } from 'vitest';
import { reached } from './order-detail';
import type { Order } from './order-process';

const base: Order = {
  id: 'o1',
  provider: { id: 'p', name: 'P' },
  contractor: { id: 'c', name: 'C' },
  deliveryDate: '2026-12-21',
  status: 'placed',
  lines: [{ productId: 'a', productName: 'A', quantity: 4 }],
  version: 1,
};

describe('order steps (decided 2026-12-15)', () => {
  it('counts only real progress: placed, processing, confirmed, delivered', () => {
    expect(reached(base)).toBe(0);
    expect(reached({ ...base, processingAt: '2026-12-15T01:00:00Z' })).toBe(1);
    expect(reached({ ...base, processingAt: 'x', confirmedAt: '2026-12-15T02:00:00Z' })).toBe(2);
    expect(reached({ ...base, delivery: { id: 'd', status: 'completed' } })).toBe(3);
    // A delivery still being written is not done yet.
    expect(reached({ ...base, confirmedAt: 'x', delivery: { id: 'd', status: 'draft' } })).toBe(2);
  });
});
