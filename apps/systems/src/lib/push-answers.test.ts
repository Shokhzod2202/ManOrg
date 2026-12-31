import { describe, expect, it } from 'vitest';
import type { Notice } from '../shared';
import { answerOf } from './push-answers';

const notice = (type: string, payload: Record<string, unknown>): Notice => ({
  id: 'n',
  organizationId: 'o',
  type,
  payload,
  details: null,
  readAt: null,
  createdAt: '2026-12-30T00:00:00Z',
});

describe('buttons under a message', () => {
  it('approve asks about the right thing', () => {
    expect(answerOf(notice('checkout.transfer', { purchaseId: 'p' }), 'approve')).toEqual({
      kind: 'approve',
      what: 'purchases',
      id: 'p',
    });
    expect(answerOf(notice('checkout.transfer', { couponOrderId: 'c' }), 'approve')).toMatchObject({
      what: 'coupon-orders',
      id: 'c',
    });
    expect(answerOf(notice('payment.submitted', { paymentId: 'x' }), 'approve')).toMatchObject({
      what: 'payment',
    });
    expect(
      answerOf(notice('application.created', { applicationId: 'a', kind: 'employee' }), 'approve'),
    ).toMatchObject({ what: 'person', id: 'a' });
  });
  it('a store asking to buy is approved with its price tier, not here', () => {
    expect(
      answerOf(
        notice('application.created', { applicationId: 'a', kind: 'contractor' }),
        'approve',
      ),
    ).toBeNull();
  });
  it('a reply goes to the chat it came from, and never empty', () => {
    const partner = notice('chat.message', { partnerId: 's' });
    expect(answerOf(partner, 'reply', ' Yes ')).toEqual({
      kind: 'reply',
      path: '/market/partners/s/messages',
      body: 'Yes',
    });
    expect(answerOf(partner, 'reply', '  ')).toBeNull();
    expect(answerOf(notice('checkout.chat_message', { userId: 'u' }), 'reply', 'Hi')).toMatchObject(
      { path: '/checkout/chats/u/messages' },
    );
  });
  it('a plain tap or an unknown message only opens its page', () => {
    expect(answerOf(notice('checkout.transfer', { purchaseId: 'p' }), 'open')).toBeNull();
    expect(answerOf(notice('order.placed', { orderId: 'p' }), 'approve')).toBeNull();
    expect(answerOf(notice('checkout.transfer', {}), 'approve')).toBeNull();
  });
});
