import { describe, expect, it } from 'vitest';
import { restorationPlan } from './stock-ledger';

/**
 * Decided 2026-12-15: a refund puts back only the units that left the shelf
 * (sold minus short). A partial refund takes from that same pool, and a later
 * partial refund cannot put back more than is still out.
 */
describe('restorationPlan', () => {
  it('a full refund of a short sale restores only what left the shelf', () => {
    expect(restorationPlan({ sold: 10, short: 7, alreadyRestored: 0, refundUnits: 10 })).toEqual({
      restore: 3,
      short: 7,
    });
  });

  it('a partial refund smaller than what left restores that partial and nothing more', () => {
    const first = restorationPlan({ sold: 10, short: 7, alreadyRestored: 0, refundUnits: 2 });
    expect(first).toEqual({ restore: 2, short: 0 });
    const second = restorationPlan({
      sold: 10,
      short: 7,
      alreadyRestored: first.restore,
      refundUnits: 5,
    });
    // 3 left the shelf, 2 already came back, so 1 of these 5 returns.
    expect(second).toEqual({ restore: 1, short: 4 });
    expect(first.restore + second.restore).toBe(3);
  });

  it('never restores more than what left, even when the refund is larger than the sale', () => {
    expect(restorationPlan({ sold: 10, short: 7, alreadyRestored: 0, refundUnits: 12 })).toEqual({
      restore: 3,
      short: 9,
    });
    expect(restorationPlan({ sold: 4, short: 0, alreadyRestored: 4, refundUnits: 4 })).toEqual({
      restore: 0,
      short: 4,
    });
  });

  it('a sale that was fully on the shelf comes back in full, including a partial', () => {
    expect(restorationPlan({ sold: 5, short: 0, alreadyRestored: 0, refundUnits: 2 })).toEqual({
      restore: 2,
      short: 0,
    });
    expect(restorationPlan({ sold: 5, short: 0, alreadyRestored: 2, refundUnits: 3 })).toEqual({
      restore: 3,
      short: 0,
    });
  });
});
