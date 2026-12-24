import { describe, expect, it } from 'vitest';
import { type Notice, pageOf, textOf } from './notices';

const notice = (payload: Record<string, unknown>): Notice => ({
  id: 'n1',
  organizationId: 'org',
  type: 'checkout.coupon_glance',
  payload,
  details: null,
  readAt: null,
  createdAt: '2026-12-24T06:00:00Z',
});

describe('coupon glance notice (decided 2026-12-24, checkout plan PR 4)', () => {
  it('opens Payments → Coupons, where the admin glances at it', () => {
    expect(pageOf(notice({ couponOrderId: 'c1' }), false, false, true)).toBe(
      '/app/checkout?tab=payments&sub=coupons',
    );
  });

  it('says when the deposit was not the price', () => {
    const text = textOf(notice({ amount: 9000, paid: 8700, amountDiffers: true }), true);
    expect(text).toContain('9,000');
    expect(text).toContain('8,700');
  });

  it('says when the depositor name differs', () => {
    expect(textOf(notice({ amount: 7300, paid: 7300, amountDiffers: false }), true)).toBe(
      'A coupon was approved by a bank SMS, but the depositor name differs. Glance at it.',
    );
  });
});
