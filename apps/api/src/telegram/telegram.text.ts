import { translate } from '../common/i18n';

/** Escapes text for Telegram's HTML parse mode. */
export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

type Payload = Record<string, unknown>;

const won = (v: unknown) => Number(v ?? 0).toLocaleString('en-US');

/** A message: English template with {name} holes, and the values that fill them. */
type Msg = [template: string, vars?: Payload];

/** Decided 2026-12-04: reactions on done tasks, as people see them. */
export const REACTION_EMOJI: Record<string, string> = {
  thumbs_up: '👍',
  clap: '👏',
  heart: '❤️',
  fire: '🔥',
  thumbs_down: '👎',
};

/** One line per notification type; unknown types still say something useful. */
export const LINES: Record<string, (p: Payload) => Msg> = {
  // Decided 2026-12-30: a store's membership.
  'client.membership_given': (p) => [
    '{store} gave you a membership until {day}. You see member prices now.',
    { store: p.store, day: p.until },
  ],
  'client.membership_ending': (p) => [
    'Your membership at {store} ends on {day}. It does not renew by itself.',
    { store: p.store, day: p.until },
  ],
  'client.membership_ended': (p) =>
    Number(p.amount) > 0
      ? [
          '{store} ended your membership: {reason}. <b>{amount} won</b> went back to your coupon balance.',
          { store: p.store, reason: p.reason, amount: won(p.amount) },
        ]
      : ['{store} ended your membership: {reason}.', { store: p.store, reason: p.reason }],
  'task.assigned': (p) =>
    p.dueDate
      ? ['New task: <b>{title}</b>\nDue {due}', { title: p.title, due: p.dueDate }]
      : ['New task: <b>{title}</b>', { title: p.title }],
  'task.completed': (p) =>
    p.voluntary
      ? ['Done on their own, with a photo: <b>{title}</b>', { title: p.title }]
      : ['Task done with a photo: <b>{title}</b>', { title: p.title }],
  // Store platform M3: stock that expires soon, or has expired.
  'stock.expiring': (p) => [
    '{item}: {quantity} expire on {date} ({days} days left)',
    { item: p.item, quantity: p.quantity, date: p.expiresOn, days: p.daysLeft },
  ],
  'stock.expired': (p) => [
    '{item}: {quantity} expired on {date}',
    { item: p.item, quantity: p.quantity, date: p.expiresOn },
  ],
  // Decided 2026-12-15: one daily count. Decided 2026-12-16: sent as written, with no "Grok Bot:" line.
  'stock.near_expiry': (p) => [
    'Near expiry: {near} within {days} days, {expired} already expired.',
    { near: p.near ?? 0, expired: p.expired ?? 0, days: p.days ?? 7 },
  ],
  // Decided 2026-12-30: what started to run out, and how many there are in all.
  'stock.low': (p) => [
    'Running out: {items}. {n} to order in all.',
    { items: p.items ?? '', n: p.n ?? 0 },
  ],
  // Decided 2026-12-10 (Shokhzod): Handheld checkout notices to the store's staff (store bot).
  // Decided 2026-12-16 (owner): the bank SMS did not confirm it, so the client asks for a manual
  // check with a screenshot and may leave on a waiting pass.
  'checkout.transfer': (p) =>
    p.manualCheck
      ? [
          'The bank SMS did not confirm a transfer of <b>{amount} won</b> (sender {sender}). The client added a screenshot and may leave on a waiting pass: check it by hand.',
          { amount: won(p.amount), sender: p.sender ?? '' },
        ]
      : ['A client sent a transfer of <b>{amount} won</b> to check.', { amount: won(p.amount) }],
  'checkout.name_mismatch': (p) =>
    p.amountDiffers
      ? [
          'A transfer of <b>{amount} won</b> was approved, but the deposit was <b>{paid} won</b> (depositor {depositor}, order name {sender}).',
          { amount: won(p.amount), paid: won(p.paid), depositor: p.depositor, sender: p.sender },
        ]
      : [
          'A transfer of <b>{amount} won</b> was approved, but the depositor {depositor} differs from {sender}.',
          { amount: won(p.amount), depositor: p.depositor, sender: p.sender },
        ],
  'checkout.pickup_order': (p) => [
    p.cancelled
      ? 'A client cancelled an order for pickup.'
      : 'A client ordered for pickup. Open Handheld checkout.',
  ],
  // Decided 2026-12-30: Pay later.
  'checkout.pay_later': (p) => [
    'A client took <b>{amount} won</b> of items to pay later, by {day}.',
    { amount: won(p.amount), day: p.payBy },
  ],
  'client.pay_later_due': (p) => [
    'A reminder: please send <b>{amount} won</b> to {store} today for the items you took.',
    { amount: won(p.amount), store: p.store },
  ],
  'client.pay_later_settled': (p) =>
    p.paid
      ? ['The store marked your <b>{amount} won</b> as paid. Thank you.', { amount: won(p.amount) }]
      : [
          'The store closed your Pay later purchase of <b>{amount} won</b>. You owe nothing for it.',
          { amount: won(p.amount) },
        ],
  'checkout.refund_request': () => ['A client asked for a refund.'],
  // Decided 2026-12-24 (owner): a coupon confirmed by a bank SMS without a clean match.
  'checkout.coupon_glance': (p) =>
    p.amountDiffers
      ? [
          'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the deposit was <b>{paid} won</b> (depositor {depositor}). Glance at it in Payments → Coupons.',
          { amount: won(p.amount), paid: won(p.paid), depositor: p.depositor },
        ]
      : [
          'A coupon of <b>{amount} won</b> was approved by a bank SMS, but the depositor {depositor} differs from {sender}. Glance at it in Payments → Coupons.',
          { amount: won(p.amount), depositor: p.depositor, sender: p.sender },
        ],
  // Decided 2026-12-12 (owner): a barcode shoppers scan that the store has not registered.
  'checkout.unregistered_scan': (p) => [
    'A shopper scanned a barcode that is not in your products: <b>{code}</b>. Open it to register the product.',
    { code: p.code },
  ],
  'checkout.chat_message': (p) => [
    'New message from {name}: {preview}',
    { name: p.clientName, preview: p.preview },
  ],
  // Decided 2026-12-10 (Shokhzod): what a client hears from the store (store bot).
  'client.transfer_approved': (p) =>
    Number(p.points) > 0
      ? [
          'Your transfer of <b>{amount} won</b> was approved. Your pass is ready, and you earned {points} points.',
          { amount: won(p.amount), points: won(p.points) },
        ]
      : [
          'Your transfer of <b>{amount} won</b> was approved. Your pass is ready.',
          { amount: won(p.amount) },
        ],
  'client.transfer_rejected': (p) =>
    p.reason
      ? [
          'Your transfer of <b>{amount} won</b> was not approved: {reason}',
          { amount: won(p.amount), reason: p.reason },
        ]
      : ['Your transfer of <b>{amount} won</b> was not approved.', { amount: won(p.amount) }],
  'client.coupon_approved': (p) => [
    'Your coupon of <b>{value} won</b> is ready to use.',
    { value: won(p.value) },
  ],
  'client.coupon_rejected': (p) =>
    p.reason
      ? [
          'Your coupon payment of <b>{amount} won</b> was not approved: {reason}',
          { amount: won(p.amount), reason: p.reason },
        ]
      : ['Your coupon payment of <b>{amount} won</b> was not approved.', { amount: won(p.amount) }],
  'client.pickup_order': (p) =>
    p.status === 'ready'
      ? ['Your order is ready to pick up.']
      : p.reason
        ? ['The store could not take your pickup order: {reason}', { reason: p.reason }]
        : ['The store could not take your pickup order.'],
  'client.item_request': (p) =>
    p.status === 'arrived'
      ? ['What you asked for is in the store now: {text}', { text: p.text }]
      : p.note
        ? ['The store will not bring in {text}: {note}', { text: p.text, note: p.note }]
        : ['The store will not bring in {text}.', { text: p.text }],
  'client.refund_decided': (p) =>
    p.approved
      ? ['Your refund was approved.']
      : p.reason
        ? ['Your refund was not approved: {reason}', { reason: p.reason }]
        : ['Your refund was not approved.'],
  'client.chat_message': (p) => ['New message from the store: {preview}', { preview: p.preview }],
  'client.points_added': (p) => [
    'You got <b>{points} points</b>. You now have {balance}.',
    { points: won(p.points), balance: won(p.balance) },
  ],
  // Decided 2026-12-11 (owner): an accepted delivery waits for items to be chosen.
  'stock.receive_needed': (p) => [
    'Delivery from {supplier} ({date}) needs items chosen to go into stock: {items}',
    {
      supplier: p.supplier,
      date: p.deliveryDate,
      items: Array.isArray(p.items) ? p.items.join(', ') : '',
    },
  ],
  // Store platform M5: the system admin's notice or ad; the admin's words are not translated.
  announcement: (p) => ['<b>{title}</b>\n{body}', { title: p.title, body: p.body }],
  // Decided 2026-11-30: a task still open after its day.
  'task.overdue': (p) => [
    'Not done by {date}: <b>{title}</b> ({who})',
    {
      title: p.title,
      date: p.dueDate,
      who: p.forAll ? 'everyone' : ((p.names as string[] | undefined) ?? []).join(', '),
    },
  ],
  // Decided 2026-12-04: who reacted or commented follows on the "by" line.
  'task.reaction': (p) => [
    '{emoji} on your task <b>{title}</b>',
    { emoji: REACTION_EMOJI[String(p.reaction)] ?? '', title: p.title },
  ],
  'task.comment': (p) => ['Comment on <b>{title}</b>: {text}', { title: p.title, text: p.text }],
  'application.created': (p) =>
    p.name
      ? p.kind === 'contractor'
        ? ['<b>{name}</b> applied to order from you as a store.', { name: p.name }]
        : ['<b>{name}</b> applied to join as an employee.', { name: p.name }]
      : p.kind === 'contractor'
        ? ['A store applied to order from you.']
        : ['Someone applied to join as an employee.'],
  'application.approved': () => ['Your application was approved. You can sign in and start.'],
  'application.rejected': () => ['Your application was not approved.'],
  // Decided 2026-12-11 (owner): members hear when the owner deletes the organization.
  'organization.deleted': (p) => [
    '<b>{name}</b> was deleted by its owner. It can be restored within 30 days.',
    { name: String(p.name ?? '') },
  ],
  'ingredient.ordered': (p) => [
    'Ingredient order: <b>{name}</b> × {quantity} packs',
    { name: p.ingredient, quantity: p.quantity },
  ],
  'ingredient.fulfilled': () => ['An ingredient order was bought. Check it when it arrives.'],
  // Decided 2026-12-16 (owner): sent to the whole bakery.
  'ingredient.arrived': (p) => [
    'Arrived and ready to use: <b>{name}</b> × {quantity} packs',
    { name: p.ingredient, quantity: p.quantity },
  ],
  'ingredient.changed': (p) => [
    'Ingredient order changed: <b>{name}</b> {from} → {quantity} packs',
    { name: p.ingredient, from: p.from, quantity: p.quantity },
  ],
  'ingredient.reminder': (p) => [
    'Reminder: <b>{name}</b> × {quantity} packs is still not bought',
    { name: p.ingredient, quantity: p.quantity },
  ],
  'ingredient.due': (p) => ['Order today: <b>{name}</b>', { name: p.name }],
  'order.placed': () => ['A store placed an order.'],
  'supplier.access_offered': (p) => [
    '<b>{name}</b> asks you to look after its list of your products. Open it to accept.',
    { name: p.storeName },
  ],
  'supplier.access_decided': (p) => [
    p.accepted
      ? '<b>{name}</b> now looks after its list in your Suppliers.'
      : '<b>{name}</b> did not take over its list. You manage it as before.',
    { name: p.supplierName },
  ],
  'supplier.access_ended': (p) => [
    p.storeName
      ? '<b>{name}</b> took back its list. You no longer see it.'
      : '<b>{name}</b> no longer looks after its list. You manage it again; nothing was removed.',
    { name: p.storeName || p.supplierName },
  ],
  'supplier.price_changed': (p) => [
    '<b>{name}</b> changed a price: {item}, {from} → <b>{to}</b> won.',
    {
      name: p.supplierName,
      item: p.item,
      from: p.from === null ? '-' : won(p.from),
      to: p.to === null ? '-' : won(p.to),
    },
  ],
  'order.shared': (p) => [
    p.what === 'cancelled'
      ? '<b>{store}</b> cancelled order #{number}.'
      : p.what === 'changed'
        ? '<b>{store}</b> changed order #{number}, pickup {date}.'
        : '<b>{store}</b> placed order #{number}, pickup {date}.',
    { store: p.storeName, number: p.number, date: p.pickupOn },
  ],
  'supplier.disconnected': (p) => [
    'A store disconnected from you: <b>{name}</b>. Old orders and payments stay.',
    { name: p.storeName },
  ],
  'order.edited': () => ['Your order was changed by the bakery.'],
  'order.confirmed': () => ['Your supplier confirmed your order.'],
  'order.assigned': (p) => [
    p.job === 'loader'
      ? 'You are the loader for <b>{store}</b>, delivery {date}.'
      : 'You are the driver for <b>{store}</b>, delivery {date}.',
    { store: p.storeName, date: p.deliveryDate },
  ],
  'order.expected_time': (p) => [
    'Your order for {date} is expected at <b>{time}</b>.',
    { date: p.deliveryDate, time: p.time },
  ],
  // Decided 2026-12-14 (owner): a reminder days ahead says which day orders close.
  'order.prompt': (p) =>
    p.closesLater
      ? [
          'Time to order from <b>{seller}</b> for {date}. Orders close on {day} at {time}; your usual order is ready to check.',
          { seller: p.sellerName, date: p.deliveryDate, day: p.orderByDate, time: p.orderBy },
        ]
      : [
          'Time to order from <b>{seller}</b> for {date}. Orders close at {time}; your usual order is ready to check.',
          { seller: p.sellerName, date: p.deliveryDate, time: p.orderBy },
        ],
  // Decided 2026-12-14 (owner): the supplier's reminder on the delivery day.
  'order.delivery_today': (p) =>
    p.expectedTime
      ? [
          'Your delivery from <b>{seller}</b> is today, expected at {time}.',
          { seller: p.sellerName, time: p.expectedTime },
        ]
      : ['Your delivery from <b>{seller}</b> is today.', { seller: p.sellerName }],
  'order.standing_due': (p) => [
    'Your standing order from <b>{seller}</b> for {date} is ready. Check it and place it before {time}.',
    { seller: p.sellerName, date: p.deliveryDate, time: p.orderBy },
  ],
  'stock.count_submitted': () => ['A stock count is waiting for your approval.'],
  'stock.count_approved': () => ['Your stock count was approved.'],
  'stock.count_rejected': () => ['Your stock count was rejected. Please count again.'],
  'punch.flagged': (p) => [
    '<b>{name}</b>, {date}: {message}',
    { name: p.name, date: p.date, message: p.message },
  ],
  'punch.change_decided': (p) =>
    p.decision === 'approve'
      ? ['Your shift correction for <b>{date}</b> was approved.', { date: p.shiftDate }]
      : ['Your shift correction for <b>{date}</b> was not approved.', { date: p.shiftDate }],
  'order.change_requested': () => ['A store asked to change an order.'],
  // A whole order's change that was accepted at once names no single product.
  'order.change_accepted': (p) =>
    p.product
      ? [
          'Change accepted: <b>{product}</b> now {quantity}',
          { product: p.product, quantity: p.quantity },
        ]
      : ['Your order change was accepted.'],
  'order.change_rejected': (p) => ['Change not accepted: <b>{product}</b>', { product: p.product }],
  'payment.requested': (p) => [
    '<b>{seller}</b> asks for payment: the delivery of {date} came to <b>{amount} won</b>. You owe <b>{due} won</b> in total.',
    { seller: p.sellerName, date: p.deliveryDate, amount: won(p.amount), due: won(p.due) },
  ],
  'order.reminder': (p) => [
    'Reminder: order from <b>{supplier}</b> today. Your usual order is ready to check.',
    { supplier: p.supplierName },
  ],
  'payment.balance_proposed': (p) => [
    '<b>{name}</b> asks you to confirm what was owed on {date}: <b>{amount} won</b>.',
    { name: p.partnerName, date: p.asOf, amount: won(p.amount) },
  ],
  'payment.balance_agreed': (p) => [
    '<b>{name}</b> confirmed what was owed on {date}: <b>{amount} won</b>.',
    { name: p.partnerName, date: p.asOf, amount: won(p.amount) },
  ],
  'payment.own_reminder': (p) => [
    'Reminder: you owe <b>{supplier}</b> <b>{due} won</b>.',
    { supplier: p.supplierName, due: won(p.due) },
  ],
  'payment.tax_invoice_missing': (p) => [
    'No tax invoice from <b>{supplier}</b> for {month} yet. Ask for it.',
    { supplier: p.supplierName, month: p.month },
  ],
  'payment.reminder': (p) => [
    'Reminder from <b>{seller}</b>: you owe <b>{due} won</b>. Pay and confirm it in Payments.',
    { seller: p.sellerName, due: won(p.due) },
  ],
  'payment.submitted': (p) => [
    'A store confirmed a payment of <b>{amount} won</b>. Review it in Finance.',
    { amount: won(p.amount) },
  ],
  'payment.approved': (p) => [
    'Your payment of <b>{amount} won</b> was approved.',
    { amount: won(p.amount) },
  ],
  'payment.rejected': (p) => [
    'Your payment of <b>{amount} won</b> was not approved: {reason}',
    { amount: won(p.amount), reason: p.reason },
  ],
  // Decided 2026-12-24 (owner): a payment the supplier logs counts at once; the store is told.
  'payment.logged': (p) => [
    p.withdrawn
      ? 'Your supplier withdrew a payment of <b>{amount} won</b>. It no longer counts in your balance.'
      : p.edited
        ? 'Your supplier changed a payment from <b>{was} won</b> to <b>{amount} won</b>. It counts in your balance now.'
        : 'Your supplier logged a payment of <b>{amount} won</b>. It counts in your balance now.',
    { amount: won(p.amount), was: won(p.was ?? p.amount) },
  ],
  'payment.confirmed': (p) => [
    'A store confirmed the payment of <b>{amount} won</b> you logged.',
    { amount: won(p.amount) },
  ],
  'payment.disputed': (p) => [
    'A store did not confirm the payment of <b>{amount} won</b> you logged: {reason}',
    { amount: won(p.amount), reason: p.reason },
  ],
  'payment.reversed': (p) => [
    'A payment of <b>{amount} won</b> was reversed: {reason}',
    { amount: won(p.amount), reason: p.reason },
  ],
  'settlement.closed': (p) => [
    'Settlement {start} to {end} is closed. Balance: <b>{amount} won</b>',
    { start: p.startDate, end: p.endDate, amount: won(p.closingBalance) },
  ],
  'delivery.completed': (p) => [
    'Delivery for <b>{date}</b> is done. Please confirm it.',
    { date: p.deliveryDate },
  ],
  'delivery.change_requested': () => ['A store asked to change a delivery.'],
  'punch.outside': (p) => [
    p.action === 'end'
      ? '{name} ended their shift outside the bakery (about {distance} m away).'
      : p.action === 'pause'
        ? '{name} paused outside the bakery (about {distance} m away).'
        : '{name} resumed outside the bakery (about {distance} m away).',
    { name: p.name, distance: p.distanceM ?? '?' },
  ],
  // Decided 2026-12-03.
  'output.nothing': (p) => [
    '{name} logged that they made nothing on {date}.',
    { name: p.name, date: p.date },
  ],
  'output.dispute': (p) => [
    '{name} logged <b>{quantity} {product}</b> with you on {date}; you logged {logged}. Which is right?',
    { name: p.name, quantity: p.quantity, product: p.product, date: p.date, logged: p.logged },
  ],
  'output.dispute_decided': (p) => [
    'Your team’s <b>{product}</b> for {date} counts as <b>{quantity}</b>.',
    { product: p.product, date: p.date, quantity: p.quantity },
  ],
  'delivery.change_approved': () => ['Your delivery change was approved.'],
  'delivery.change_rejected': () => ['Your delivery change was not approved.'],
  'delivery.approx_time_changed': (p) => [
    'New delivery time: about <b>{start}–{end}</b>',
    { start: p.start, end: p.end },
  ],
};

/** Where the button in the message opens, relative to the web app. */
const PAGES: Record<string, string> = {
  task: '/app/tasks',
  punch: '/app/shifts',
  application: '/app/people',
  // Decided 2026-12-03: ingredient orders have their own page.
  ingredient: '/app/ingredient-orders',
  order: '/app/orders',
  delivery: '/app/deliveries',
  output: '/app/output',
  payment: '/app/finance',
  settlement: '/app/finance',
};

/** The notification as one line in the person's language (phase 3), with HTML for Telegram. */
export function notificationText(
  type: string,
  payload: Payload,
  organizationName?: string | null,
  locale?: string | null,
  details?: {
    by: string | null;
    contractor: string | null;
    deliveryDate: string | null;
  } | null,
) {
  const [template, vars = {}] = LINES[type]?.(payload) ?? [esc(type.replace(/[._]/g, ' '))];
  const escaped = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, esc(v)]));
  const line = translate(template, locale, escaped);
  // Decided 2026-11-30: one short line with the contractor, the delivery day and who did it.
  const parts = [
    details?.contractor && details.contractor !== organizationName
      ? `<b>${esc(details.contractor)}</b>`
      : null,
    details?.deliveryDate && !line.includes(details.deliveryDate)
      ? translate('for {date}', locale, { date: esc(details.deliveryDate) })
      : null,
    details?.by && type !== 'application.created'
      ? translate('by {name}', locale, { name: esc(details.by) })
      : null,
  ].filter(Boolean);
  const text = parts.length ? `${line}\n${parts.join(' · ')}` : line;
  return organizationName ? `<b>${esc(organizationName)}</b>\n${text}` : text;
}

/** A link button only for https sites; Telegram refuses buttons to localhost. */
export function notificationUrl(
  type: string,
  webAppUrl: string,
  organizationId?: string | null,
): string | undefined {
  if (!webAppUrl.startsWith('https://')) return undefined;
  // Decided 2026-11-29: a new application opens the Applications card, in the organization the
  // notice belongs to (the app switches to it).
  const page =
    type === 'application.created' ? '/app/people' : (PAGES[type.split('.')[0] ?? ''] ?? '/app');
  const query = organizationId ? `?org=${encodeURIComponent(organizationId)}` : '';
  const hash = type === 'application.created' ? '#applications' : '';
  return `${webAppUrl.replace(/\/$/, '')}${page}${query}${hash}`;
}
