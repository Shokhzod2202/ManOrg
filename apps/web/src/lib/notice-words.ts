/** What a notice is about, as the server sends it (GET /notifications). */
export interface Notice {
  type: string;
  payload: Record<string, unknown>;
  details?: {
    by?: string | null;
    contractor?: string | null;
    deliveryDate?: string | null;
    item?: string | null;
  } | null;
}
/** How the app that shows a notice translates and writes days. The phone app says the same words. */
export interface Words {
  t: (text: string, vars?: Record<string, string | number>) => string;
  formatDate: (iso: string) => string;
  emojiOf: (reaction: unknown) => string;
}

export const TEXT: Record<string, string> = {
  'task.assigned': 'You have a new task.',
  'task.completed': 'A task was finished with a photo.',
  'task.overdue': 'A task was not done on time.',
  'task.reaction': 'Someone reacted to your task.',
  'task.comment': 'New comment on a task.',
  'application.created': 'Someone applied to join.',
  'supplier.disconnected': 'A store disconnected from you. Old orders and payments stay.',
  'ingredient.ordered': 'An ingredient order was requested.',
  'ingredient.fulfilled': 'An ingredient order was bought.',
  'ingredient.arrived': 'An ingredient arrived and is ready to use.',
  'ingredient.changed': 'An ingredient order’s amount was changed.',
  'ingredient.reminder': 'Reminder: an ingredient order is still not bought.',
  'ingredient.due': 'An ingredient is due to be ordered today.',
  'order.edited': 'An order was changed.',
  'order.placed': 'A store placed an order.',
  'order.change_requested': 'A store asked to change an order.',
  'output.dispute': 'A teammate logged a different number for your team.',
  'output.nothing': 'An employee logged that they made nothing.',
  'output.dispute_decided': 'Your team’s output was decided.',
  'punch.change_decided': 'Your shift correction was decided.',
  'punch.flagged': 'A shift needs a look (red flag).',
  'punch.outside': 'A punch was pressed outside the bakery.',
  'payment.submitted': 'A store confirmed a payment.',
  'payment.approved': 'Your payment was approved.',
  'payment.rejected': 'Your payment was not approved.',
  'payment.reversed': 'A payment was reversed.',
  // Decided 2026-12-24 (owner): a logged payment counts at once; the store is only told.
  'payment.logged': 'Your supplier logged a payment. It counts in your balance now.',
  'payment.confirmed': 'A store confirmed a payment you logged.',
  'payment.disputed': 'A store did not confirm a payment you logged.',
  'settlement.closed': 'A settlement period was closed.',
  'delivery.completed': 'A delivery is waiting for your confirmation.',
  'delivery.change_requested': 'A store asked to change a delivery.',
  'delivery.approx_time_changed': 'The delivery time changed.',
  'delivery.change_approved': 'Your delivery change was approved.',
  'delivery.change_rejected': 'Your delivery change was not approved.',
  'order.change_accepted': 'Your order change was accepted.',
  'order.change_rejected': 'Your order change was not accepted.',
  'application.approved': 'Your application was approved.',
  'application.rejected': 'Your application was not approved.',
};

/**
 * Decided 2026-11-29: each notice opens the page where it is acted on, in its own organization
 * (the app switches to it first). An application opens the Applications card with Approve.
 */
export function noticePage(n: Notice): string {
  const p = n.payload;
  const area = n.type.split('.')[0];
  if (n.type === 'application.created') return '/app/people#applications';
  if (area === 'application') return '/app';
  if (n.type === 'punch.change_decided') return '/app/shifts';
  if (area === 'delivery') {
    if (n.type === 'delivery.change_requested') return '/app/deliveries?changes=1';
    return p.deliveryDate ? `/app/deliveries?date=${String(p.deliveryDate)}` : '/app/deliveries';
  }
  // Decided 2026-12-04: reactions and comments open the done task, at its day.
  if (area === 'task' && p.taskId && p.date)
    return `/app/tasks?done=${String(p.date)}#task-${String(p.taskId)}`;
  if (area === 'ingredient' && p.ingredientOrderId)
    return `/app/ingredient-orders#io-${String(p.ingredientOrderId)}`;
  const pages: Record<string, string> = {
    task: '/app/tasks',
    punch: '/app/shifts',
    ingredient: '/app/ingredient-orders',
    order: '/app/orders',
    output: '/app/output',
    payment: '/app/finance',
    settlement: '/app/finance',
  };
  return pages[area ?? ''] ?? '/app';
}

/**
 * Decided 2026-11-30: say exactly who did what, in one short sentence: the contractor, the
 * person and the delivery day, from the details the server looked up. Without them, the general
 * sentence.
 */
export function noticeWords(n: Notice, { t, formatDate, emojiOf }: Words): string {
  const d = n.details;
  const p = n.payload;
  const date = d?.deliveryDate ? formatDate(d.deliveryDate) : null;
  const c = d?.contractor ?? null;
  const v = { contractor: c ?? '', date: date ?? '', who: d?.by ?? '', item: d?.item ?? '' };
  switch (n.type) {
    case 'application.created':
      if (p.kind === 'contractor' && c) return t('{contractor} applied to order from you.', v);
      if (d?.by || p.name)
        return t('{who} applied to join as an employee.', { who: d?.by ?? String(p.name) });
      break;
    case 'order.placed':
      if (c && date) return t('{contractor} placed an order for {date}.', v);
      break;
    case 'order.change_requested':
      if (c && date) return t('{contractor} asked to change the order for {date}.', v);
      break;
    case 'order.edited':
      if (c && date) return t('The order of {contractor} for {date} was changed.', v);
      if (date) return t('The order for {date} was changed.', v);
      break;
    case 'order.change_accepted':
      if (d?.item) return t('Order change accepted: {item}.', v);
      break;
    case 'order.change_rejected':
      if (d?.item) return t('Order change not accepted: {item}.', v);
      break;
    case 'delivery.change_requested':
      if (c && date) return t('{contractor} asked to change the delivery of {date}.', v);
      break;
    case 'delivery.change_approved':
      if (date) return t('Your change to the delivery of {date} was approved.', v);
      break;
    case 'delivery.change_rejected':
      if (date) return t('Your change to the delivery of {date} was not approved.', v);
      break;
    case 'delivery.completed':
      if (date) return t('Delivery for {date} is waiting for your confirmation.', v);
      break;
    case 'payment.submitted':
      if (c) return t('{contractor} confirmed a payment.', v);
      break;
    case 'payment.confirmed':
      if (c) return t('{contractor} confirmed a payment you logged.', v);
      break;
    case 'payment.disputed':
      if (c) return t('{contractor} did not confirm a payment you logged.', v);
      break;
    case 'task.assigned':
      if (d?.item) return t('New task: {item}', v);
      break;
    case 'task.overdue':
      if (d?.item && p.dueDate)
        return t('Not done by {date}: {item}', {
          date: formatDate(String(p.dueDate)),
          item: d.item,
        });
      break;
    case 'output.nothing':
      // Decided 2026-12-03.
      if (d?.by && p.date)
        return t('{who} logged that they made nothing on {date}.', {
          who: d.by,
          date: formatDate(String(p.date)),
        });
      break;
    case 'task.completed':
      // Decided 2026-12-02: work they did on their own, logged with a photo.
      if (d?.item && d.by && p.voluntary) return t('{who} did on their own: {item}', v);
      if (d?.item && d.by) return t('{who} finished the task: {item}', v);
      break;
    case 'task.reaction':
      if (d?.item && d.by)
        return t('{who} reacted {emoji} to {item}', { ...v, emoji: emojiOf(p.reaction) });
      break;
    case 'task.comment':
      if (d?.item && d.by) return t('{who} commented on {item}', v);
      break;
    case 'ingredient.ordered':
      if (d?.item && d.by) return t('{who} asked to order {item}.', v);
      break;
    case 'ingredient.fulfilled':
      if (d?.item) return t('{item} was bought.', v);
      break;
    // Decided 2026-12-16 (owner): sent to the whole bakery when someone checks it in.
    case 'ingredient.arrived':
      if (d?.item)
        return t('{item} arrived: {n} packs, ready to use.', {
          ...v,
          n: String(p.quantity ?? ''),
        });
      break;
    case 'ingredient.changed':
      if (d?.item && d.by)
        return t('{who} changed {item} to {n} packs.', { ...v, n: String(p.quantity ?? '') });
      break;
    case 'ingredient.reminder':
      if (d?.item && d.by) return t('{who} reminds you: {item} is still not bought.', v);
      break;
    case 'payment.logged':
      if (p.withdrawn)
        return t('Your supplier withdrew a payment. It no longer counts in your balance.');
      if (p.edited) return t('Your supplier changed a payment. It counts in your balance now.');
      break;
  }
  return t(TEXT[n.type] ?? n.type);
}
