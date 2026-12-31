import type { Notice } from '../shared';

/**
 * What a button under a message on the phone does. The server names the buttons a message gets:
 * "approve" or "reply" (see push.service in the API).
 */
export type Answer =
  /** Sent as it was written, to the chat the message came from. */
  | { kind: 'reply'; path: string; body: string }
  /** Asked once more on the screen before it is sent. */
  | { kind: 'approve'; what: 'purchases' | 'coupon-orders' | 'payment' | 'person'; id: string };

export function answerOf(n: Notice, button: string, text?: string | null): Answer | null {
  const id = (key: string) => {
    const v = n.payload[key];
    return typeof v === 'string' && v ? v : null;
  };
  if (button === 'reply') {
    const body = text?.trim();
    const partner = n.type === 'chat.message' ? id('partnerId') : null;
    const client = n.type === 'checkout.chat_message' ? id('userId') : null;
    const path = partner
      ? `/market/partners/${partner}/messages`
      : client && `/checkout/chats/${client}/messages`;
    return path && body ? { kind: 'reply', path, body } : null;
  }
  if (button !== 'approve') return null;
  const found = (
    n.type === 'checkout.transfer'
      ? [
          ['purchases', id('purchaseId')],
          ['coupon-orders', id('couponOrderId')],
        ]
      : n.type === 'payment.submitted'
        ? [['payment', id('paymentId')]]
        : n.type === 'application.created' && n.payload.kind === 'employee'
          ? [['person', id('applicationId')]]
          : []
  ).find((x) => x[1]) as ['purchases' | 'coupon-orders' | 'payment' | 'person', string] | undefined;
  return found ? { kind: 'approve', what: found[0], id: found[1] } : null;
}
