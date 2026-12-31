import { BAKERY_APP_URL } from './links';
import { mark } from './mark';

/** How the app that shows a notice translates and writes money and days. */
export interface Words {
  t: (text: string, vars?: Record<string, string | number | null | undefined>) => string;
  won: (n: number) => string;
  shortDate: (iso: string) => string;
}

/** Decided 2026-12-11 (owner): shared by Notifications and the banner for fresh notices. */
export interface Notice {
  id: string;
  organizationId: string | null;
  type: string;
  payload: Record<string, unknown>;
  details: { contractor?: string | null; by?: string | null; item?: string | null } | null;
  readAt: string | null;
  createdAt: string;
}

/** The same notices as the Bakery app's bell, in plain words. */
export const TEXT: Record<string, string> = {
  'task.assigned': mark('You have a new task.'),
  'task.completed': mark('A task was finished with a photo.'),
  'task.overdue': mark('A task was not done on time.'),
  'task.reaction': mark('Someone reacted to your task.'),
  'task.comment': mark('New comment on a task.'),
  'application.created': mark('Someone applied to join.'),
  'application.approved': mark('Your application was approved.'),
  'application.rejected': mark('Your application was not approved.'),
  'organization.deleted': mark('An organization you belong to was deleted by its owner.'),
  'order.placed': mark('A store placed an order.'),
  'supplier.access_offered': mark('{storeName} asks you to look after its list of your products.'),
  'supplier.access_decided': mark('{supplierName} now looks after its list in your Suppliers.'),
  'supplier.access_ended': mark('{storeName} took back its list. You no longer see it.'),
  'supplier.price_changed': mark('{supplierName} changed a price: {item}, {from} → {to}.'),
  'order.shared': mark('{storeName} placed order #{number}.'),
  'supplier.disconnected': mark('A store disconnected from you: {storeName}.'),
  'order.edited': mark('An order was changed.'),
  'order.change_requested': mark('A store asked to change an order.'),
  'order.change_accepted': mark('Your order change was accepted.'),
  'order.change_rejected': mark('Your order change was not accepted.'),
  'delivery.completed': mark('A delivery is waiting for your confirmation.'),
  'delivery.change_requested': mark('A store asked to change a delivery.'),
  'delivery.approx_time_changed': mark('The delivery time changed.'),
  'delivery.change_approved': mark('Your delivery change was approved.'),
  'delivery.change_rejected': mark('Your delivery change was not approved.'),
  'payment.requested': mark('A supplier asks for payment for a delivery.'),
  'payment.reminder': mark('A supplier reminds you of a payment due.'),
  'payment.submitted': mark('A store confirmed a payment.'),
  'payment.approved': mark('Your payment was approved.'),
  'payment.rejected': mark('Your payment was not approved.'),
  'payment.reversed': mark('A payment was reversed.'),
  // Decided 2026-12-24 (owner): a logged payment counts at once; the store is only told.
  'payment.logged': mark('Your supplier logged a payment. It counts in your balance now.'),
  'payment.confirmed': mark('A store confirmed a payment you logged.'),
  'payment.disputed': mark('A store did not confirm a payment you logged.'),
  'settlement.closed': mark('A settlement period was closed.'),
  'punch.change_decided': mark('Your shift correction was decided.'),
  'punch.flagged': mark('A shift needs a look.'),
  'punch.outside': mark('A punch was made away from the workplace.'),
  'chat.message': mark('New message from {partnerName}.'),
  // Decided 2026-12-10 (owner): Handheld checkout notices.
  'checkout.transfer': mark('A client sent a transfer to check.'),
  'checkout.name_mismatch': mark('A transfer was approved, but the depositor name differs.'),
  'checkout.pickup_order': mark('A client ordered for pickup.'),
  'checkout.refund_request': mark('A client asked for a refund.'),
  'checkout.pay_later': mark('A client took {amount} of items to pay later.'),
  'checkout.coupon_glance': mark(
    'A coupon was approved by a bank SMS, but the depositor name differs. Glance at it.',
  ),
  'checkout.chat_message': mark('New message from {clientName}.'),
  'checkout.unregistered_scan': mark(
    'A client scanned a barcode that is not in your products: {code}.',
  ),
  'partner.details.request': mark('{partnerName} asked to change their business details.'),
  // Decided 2026-12-11 (owner): stock notices said "stock.expiring" and opened Today.
  'stock.expiring': mark('{item} expires on {expiresOn}.'),
  'stock.expired': mark('{item} has expired ({expiresOn}).'),
  'stock.near_expiry': mark('{near} lots expire within {days} days. {expired} already expired.'),
  // Decided 2026-12-30: opens the To order list.
  'stock.low': mark('Running out: {items}. {n} to order in all.'),
  'stock.receive_needed': mark('A delivery from {supplier} needs items chosen to go into stock.'),
  'stock.count_submitted': mark('A stock count is waiting for your approval.'),
  'stock.count_approved': mark('Your stock count was approved.'),
  'stock.count_rejected': mark('Your stock count was not approved.'),
  'order.confirmed': mark('Your order was confirmed.'),
  'order.prompt': mark('Time to order: your usual order is ready to check.'),
  'order.standing_due': mark('Your standing order is ready to check and place.'),
  'order.reminder': mark('Reminder: order from {supplierName} today.'),
  'payment.balance_proposed': mark('{partnerName} asks you to confirm what is owed: {amount}.'),
  'payment.balance_agreed': mark('{partnerName} confirmed what is owed: {amount}.'),
  'payment.own_reminder': mark('Reminder: you owe {supplierName} {due}.'),
  'payment.tax_invoice_missing': mark('No tax invoice from {supplierName} for {month} yet.'),
  'order.delivery_today': mark('Your delivery from {sellerName} is today.'),
  'order.expected_time': mark('Your supplier set a delivery time for your order.'),
  'order.assigned': mark('You were given a delivery job.'),
  'partner.details.decided': mark('{partnerName} answered your change of business details.'),
};

/** A store's request to buy (or the supplier's answer to it), not a person joining the staff. */
const storeRequest = (n: Notice, member: boolean) =>
  n.payload.kind === 'contractor' ||
  // Answers sent before the kind was added: from a supplier the store is not a member of.
  (n.type !== 'application.created' && n.payload.kind === undefined && !member);

/** The words for a notice; a store's request reads as one, not as someone joining. */
export function noticeWords(n: Notice, member: boolean, { t, won, shortDate }: Words): string {
  if (n.type.startsWith('application.') && storeRequest(n, member)) {
    if (n.type === 'application.created') {
      return typeof n.payload.name === 'string' && n.payload.name
        ? t('{name} asked to buy from you.', { name: n.payload.name })
        : t('A store asked to buy from you.');
    }
    return n.type === 'application.approved'
      ? t('A supplier approved your store.')
      : t('A supplier did not approve your store.');
  }
  // Decided 2026-12-24 (owner): a coupon a bank SMS confirmed without a clean match.
  if (n.type === 'checkout.coupon_glance' && n.payload.amountDiffers) {
    return t('A coupon of {amount} was approved by a bank SMS, but the deposit was {paid}.', {
      amount: typeof n.payload.amount === 'number' ? won(n.payload.amount) : '',
      paid: typeof n.payload.paid === 'number' ? won(n.payload.paid) : '',
    });
  }
  if (n.type === 'checkout.pickup_order' && n.payload.cancelled)
    return t('A client cancelled an order for pickup.');
  if (n.type === 'payment.logged' && n.payload.withdrawn)
    return t('Your supplier withdrew a payment. It no longer counts in your balance.');
  if (n.type === 'payment.logged' && n.payload.edited)
    return t('Your supplier changed a payment. It counts in your balance now.');
  if (n.type === 'checkout.name_mismatch' && n.payload.amountDiffers) {
    return t('A transfer of {amount} was approved, but the deposit was {paid}.', {
      amount: typeof n.payload.amount === 'number' ? won(n.payload.amount) : '',
      paid: typeof n.payload.paid === 'number' ? won(n.payload.paid) : '',
    });
  }
  // Decided 2026-12-29 (owner, issue 167): a list shared with the real supplier.
  if (n.type === 'supplier.access_decided' && !n.payload.accepted)
    return t('{supplierName} did not take over its list. You manage it as before.', {
      supplierName: String(n.payload.supplierName ?? ''),
    });
  if (n.type === 'supplier.access_ended' && n.payload.supplierName)
    return t('{supplierName} no longer looks after its list. You manage it again.', {
      supplierName: String(n.payload.supplierName),
    });
  if (n.type === 'order.shared' && n.payload.what !== 'placed')
    return t(
      n.payload.what === 'cancelled'
        ? mark('{storeName} cancelled order #{number}.')
        : mark('{storeName} changed order #{number}.'),
      { storeName: String(n.payload.storeName ?? ''), number: Number(n.payload.number) },
    );
  return t(TEXT[n.type] ?? n.type, {
    partnerName: String(n.payload.partnerName ?? ''),
    clientName: String(n.payload.clientName ?? ''),
    storeName: String(n.payload.storeName ?? ''),
    code: String(n.payload.code ?? ''),
    item: String(n.payload.item ?? ''),
    supplier: String(n.payload.supplier ?? ''),
    supplierName: String(n.payload.supplierName ?? ''),
    number: typeof n.payload.number === 'number' ? n.payload.number : '',
    from: typeof n.payload.from === 'number' ? won(n.payload.from) : '-',
    to: typeof n.payload.to === 'number' ? won(n.payload.to) : '-',
    amount: typeof n.payload.amount === 'number' ? won(n.payload.amount) : '',
    due: typeof n.payload.due === 'number' ? won(n.payload.due) : '',
    month: String(n.payload.month ?? ''),
    near: typeof n.payload.near === 'number' ? n.payload.near : '',
    expired: typeof n.payload.expired === 'number' ? n.payload.expired : '',
    days: typeof n.payload.days === 'number' ? n.payload.days : '',
    expiresOn: typeof n.payload.expiresOn === 'string' ? shortDate(n.payload.expiresOn) : '',
  });
}

/** Where a notice is acted on in this app; bakery-side notices open the Bakery app. */
export function pageOf(n: Notice, bakeryOrg: boolean, seller: boolean, member: boolean): string {
  const area = n.type.split('.')[0] ?? '';
  if (bakeryOrg) return `${BAKERY_APP_URL}/app/notifications?org=${n.organizationId ?? ''}`;
  // Decided 2026-12-08 (owner): a store asking to buy opens Stores, where it is approved; the
  // supplier's answer opens Suppliers. Only people joining the staff open Staff.
  if (area === 'application' && storeRequest(n, member)) {
    return n.type === 'application.created' && seller ? '/app/customers' : '/app/distributors';
  }
  // Decided 2026-12-08: chat and shared documents open on the partner's page.
  const partner = typeof n.payload.partnerId === 'string' ? n.payload.partnerId : null;
  // Decided 2026-12-29 (owner, issue 167): the chat of a page the supplier looks after.
  if (area === 'chat' && typeof n.payload.customSupplierId === 'string')
    return `/app/suppliers/own/${n.payload.customSupplierId}/order?tab=chat`;
  if (area === 'chat' && typeof n.payload.accessId === 'string')
    return `/app/customers/shared/${n.payload.accessId}?tab=chat`;
  if (partner && (area === 'chat' || area === 'partner')) {
    const tab = area === 'chat' ? 'chat' : 'documents';
    return seller
      ? `/app/customers/${partner}?tab=${tab}`
      : `/app/distributors/${partner}?tab=${tab}`;
  }
  // Decided 2026-12-10 (owner): checkout notices open the matching Handheld checkout tab.
  if (area === 'checkout') {
    if (n.type === 'checkout.chat_message' && typeof n.payload.userId === 'string') {
      return `/app/checkout?tab=messages&client=${n.payload.userId}`;
    }
    // Decided 2026-12-12 (owner): an unknown barcode opens the list where it is registered.
    if (n.type === 'checkout.unregistered_scan') return '/app/checkout?tab=unregistered';
    if (n.type === 'checkout.pickup_order') return '/app/checkout?tab=payments&sub=pickup';
    // Decided 2026-12-24 (owner): a coupon to glance at opens Payments → Coupons.
    if (n.type === 'checkout.coupon_glance') return '/app/checkout?tab=payments&sub=coupons';
    if (n.type === 'checkout.pay_later') return '/app/checkout?tab=payments&sub=later';
    return n.type === 'checkout.refund_request'
      ? '/app/checkout?tab=refunds'
      : '/app/checkout?tab=transfers';
  }
  // Expiring stock opens the Expiring list; a count waiting opens Approve.
  if (area === 'stock') {
    // Decided 2026-12-11 (owner): the delivery is taken in from Invoices.
    if (n.type === 'stock.receive_needed') return '/app/invoices';
    if (n.type === 'stock.low') return '/app/inventory?view=to_order';
    return n.type === 'stock.count_submitted'
      ? '/app/inventory?view=approve'
      : n.type === 'stock.count_approved' || n.type === 'stock.count_rejected'
        ? '/app/inventory'
        : '/app/inventory?view=expiring';
  }
  // Decided 2026-12-10 (owner): an order prompt opens the order screen for that supplier, with the
  // usual quantities as guesses; a standing order opens its saved order for review.
  if ((n.type === 'order.prompt' || n.type === 'order.standing_due') && !seller) {
    const sup = typeof n.payload.sellerId === 'string' ? n.payload.sellerId : '';
    return n.type === 'order.prompt'
      ? `/app/order?supplier=${sup}`
      : `/app/order?supplier=${sup}&review=1`;
  }
  // Decided 2026-12-29 (owner, issue 167): the store's own reminders open where the work is done.
  if (n.type === 'payment.tax_invoice_missing') return '/app/tax-invoices';
  if (n.type === 'order.reminder' || n.type === 'payment.own_reminder') {
    const id = String(n.payload.supplierId ?? '');
    const manual = n.payload.supplierKind === 'manual';
    if (n.type === 'order.reminder')
      return manual ? `/app/suppliers/own/${id}/order` : `/app/order?supplier=${id}`;
    return manual
      ? `/app/suppliers/own/${id}/order?tab=finance`
      : `/app/distributors/${id}?tab=finance`;
  }
  // Decided 2026-12-29 (owner, issue 167): each side opens its own view of the shared list.
  if (n.type.startsWith('supplier.access_') || n.type === 'order.shared') {
    if (typeof n.payload.customSupplierId === 'string')
      return `/app/suppliers/own/${n.payload.customSupplierId}`;
    return n.type === 'supplier.access_ended'
      ? '/app/customers'
      : `/app/customers/shared/${String(n.payload.accessId ?? '')}`;
  }
  if (n.type.startsWith('payment.balance_'))
    return typeof n.payload.customSupplierId === 'string'
      ? `/app/suppliers/own/${n.payload.customSupplierId}/order?tab=finance`
      : `/app/customers/shared/${String(n.payload.accessId ?? '')}?tab=finance`;
  if (n.type === 'supplier.price_changed')
    return `/app/suppliers/own/${String(n.payload.customSupplierId ?? '')}/order`;
  // Decided 2026-12-10 (owner): a seller's order notice opens that order's processing page.
  if (seller && area === 'order' && typeof n.payload.orderId === 'string') {
    return `/app/orders/${n.payload.orderId}`;
  }
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    // Decided 2026-12-08 (owner): a store's orders and deliveries are on Invoices.
    order: seller ? '/app/orders' : '/app/invoices',
    delivery: seller ? '/app/orders' : '/app/invoices',
    payment: '/app/payments',
    settlement: '/app/payments',
    application: '/app/staff',
  };
  if (n.type !== 'application.created' && area === 'application') return '/app';
  return pages[area] ?? '/app';
}
