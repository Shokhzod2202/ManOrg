import { mark } from '../shared';

/** What waits for this person's decision (GET /actions), in the website's words and order. */
export type ActionKind =
  | 'deliveries.approve'
  | 'deliveries.correction'
  | 'orders.change'
  | 'payments.review'
  | 'payments.confirm'
  | 'stores.request'
  | 'staff.application'
  | 'shifts.correction'
  | 'details.change'
  | 'stock.count'
  | 'checkout.transfer'
  | 'checkout.coupon'
  | 'checkout.refund';

export const ACTIONS: Record<ActionKind, [label: string, emoji: string]> = {
  'deliveries.approve': [mark('Deliveries to approve'), '📦'],
  'deliveries.correction': [mark('Delivery corrections to answer'), '✏️'],
  'orders.change': [mark('Order changes to answer'), '📝'],
  'payments.review': [mark('Payments to approve'), '💳'],
  'payments.confirm': [mark('Payments to confirm'), '💳'],
  'stores.request': [mark('Stores asking to buy from you'), '🏪'],
  'staff.application': [mark('People asking to join'), '🙋'],
  'shifts.correction': [mark('Shift corrections to decide'), '🕘'],
  'details.change': [mark('Business detail changes'), '🧾'],
  'stock.count': [mark('Stock counts to approve'), '🔢'],
  'checkout.transfer': [mark('Transfers to check'), '🏦'],
  'checkout.coupon': [mark('Coupon purchases to confirm'), '🎟️'],
  'checkout.refund': [mark('Refund requests'), '↩️'],
};

/** The page where each is decided. A producer's pages have their own addresses. */
export function actionPath(kind: ActionKind, type: 'provider' | 'contractor' | 'distributor') {
  if (type === 'provider')
    switch (kind) {
      case 'deliveries.approve':
      case 'deliveries.correction':
        return '/app/deliveries?changes=1';
      case 'orders.change':
        return '/app/orders';
      case 'payments.review':
      case 'payments.confirm':
        return '/app/finance';
      case 'shifts.correction':
        return '/app/shifts';
      default:
        return '/app/people#applications';
    }
  switch (kind) {
    case 'deliveries.approve':
      return '/app/invoices';
    case 'deliveries.correction':
      return type === 'distributor' ? '/app/orders' : '/app/invoices';
    case 'orders.change':
      return '/app/orders';
    case 'payments.review':
    case 'payments.confirm':
      return '/app/payments';
    case 'stores.request':
    case 'details.change':
      return '/app/customers';
    case 'staff.application':
      return '/app/staff';
    case 'shifts.correction':
      return '/app/shifts';
    case 'stock.count':
      return '/app/inventory?view=approve';
    case 'checkout.refund':
      return '/app/checkout?tab=refunds';
    default:
      return '/app/checkout?tab=transfers';
  }
}
