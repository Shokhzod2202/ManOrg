import { describe, expect, it } from 'vitest';
import { joinTarget } from '../shared';
import { screenFor, screenForMessage } from './links';
import { payParts, suggestedWay } from './pay';

describe('links into the app', () => {
  it('opens a store’s poster, keeping that it was the QR code', () => {
    const id = '0198c0de-0000-7000-8000-000000000001';
    expect(screenFor(`https://haydar.store/client/join/${id}/abc123?src=qr`)).toBe(
      `/join/${id}/abc123?src=qr`,
    );
    expect(joinTarget(`https://haydar.store/client/join/${id}/abc123?src=qr`)).toMatchObject({
      storeId: id,
      token: 'abc123',
    });
  });

  it('never opens another website’s address as a screen', () => {
    for (const bad of ['https://evil.example/client/join/a/b', 'javascript:alert(1)', ''])
      expect(screenFor(bad)).not.toMatch(/evil|javascript/);
  });

  it('opens what a message is about, and the start for anything unknown', () => {
    const id = '0198c0de-0000-7000-8000-000000000002';
    expect(screenForMessage({ type: 'client.purchase_paid', purchaseId: id })).toBe(
      `/purchase/${id}`,
    );
    expect(screenForMessage({ type: 'client.chat_message', organizationId: id })).toBe(
      `/store/${id}/chat`,
    );
    expect(screenForMessage(undefined)).toMatch(/^\//);
    expect(screenForMessage({ purchaseId: '../../settings' })).not.toContain('..');
  });
});

describe('how to pay', () => {
  it('suggests what covers the total', () => {
    expect(suggestedWay(10_000, 0, true)).toBe('transfer');
    expect(suggestedWay(10_000, 12_000, true)).toBe('coupon');
    expect(suggestedWay(10_000, 4_000, true)).toBe('mixed');
  });

  it('never takes more than the coupons or the total, and discounts only the transfer', () => {
    const p = payParts({
      total: 10_000,
      balance: 4_000,
      way: 'mixed',
      couponText: '999999',
      discountRate: 5,
    });
    expect(p.coupon).toBeLessThanOrEqual(4_000);
    expect(p.coupon + p.transfer + p.discount).toBe(10_000);
    expect(
      payParts({ total: 10_000, balance: 0, way: 'transfer', couponText: '', discountRate: 5 }),
    ).toMatchObject({ coupon: 0, discount: 500, transfer: 9_500 });
  });
});
