import { env } from '../config/env';
import { type Tx } from '../database/prisma-client';
import { t } from './group-text';
import { esc } from './telegram.text';

/**
 * Decided 2026-12-22 (owner): a store connects a Telegram group or topic it shares with one of its
 * Manual suppliers, and the store bot posts that supplier's orders there: a new order, a changed
 * order and a cancelled one. Each post carries the order's link, where the supplier marks what is
 * missing and their prices. Posts wait in telegram_chat_posts and go out with the other group
 * posts, so a slow or failing Telegram never blocks placing the order.
 */
export type SupplierOrderEvent =
  'custom_order.placed' | 'custom_order.updated' | 'custom_order.cancelled';

export interface SupplierOrderForPost {
  id: string;
  number: number;
  pickupOn: Date;
  note: string | null;
  shareToken: string | null;
  lines: { name: string; unit: string; quantity: number }[];
}

const HEADINGS: Record<SupplierOrderEvent, string> = {
  'custom_order.placed': '🧾 New order <b>#{number}</b> from <b>{store}</b>',
  'custom_order.updated': '✏️ Order <b>#{number}</b> from <b>{store}</b> was changed',
  'custom_order.cancelled': '❌ Order <b>#{number}</b> from <b>{store}</b> was cancelled',
};

/** A day such as "Tue, Dec 23" in the chat's language (dates are stored as UTC midnight). */
function dayLabel(d: Date, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

/** The post's text in one chat's language. Telegram allows 4096 characters; long lists are cut. */
export function supplierOrderText(
  event: SupplierOrderEvent,
  order: SupplierOrderForPost,
  store: string,
  locale: string,
): string {
  const head = t(HEADINGS[event], locale, { number: order.number, store: esc(store) });
  if (event === 'custom_order.cancelled') return head;
  const lines = order.lines
    .filter((l) => l.quantity > 0)
    .map(
      (l) =>
        `• ${esc(l.name)} — <b>${l.quantity}</b> ${l.unit === 'piece' ? t('pcs', locale) : t('box', locale)}`,
    );
  const parts = [
    head,
    t('Pickup: <b>{day}</b>', locale, { day: esc(dayLabel(order.pickupOn, locale)) }),
    '',
    ...lines,
  ];
  if (order.note) parts.push('', t('Note: {note}', locale, { note: esc(order.note) }));
  if (order.shareToken)
    parts.push(
      '',
      t('Out of stock or a different price? Mark it on the order link below.', locale),
    );
  let text = parts.join('\n');
  if (text.length > 3900) text = `${text.slice(0, 3900)}\n…`;
  return text;
}

/**
 * Queues the post for every connected chat of this supplier, inside the order's own transaction
 * (so it is posted only if the order is saved). Returns how many chats get it.
 */
export async function queueSupplierOrderPost(
  tx: Tx,
  organizationId: string,
  supplierId: string,
  event: SupplierOrderEvent,
  order: SupplierOrderForPost,
): Promise<number> {
  const links = await tx.telegramChatLink.findMany({
    where: { organizationId, customSupplierId: supplierId, disconnectedAt: null },
    select: { id: true, locale: true },
  });
  if (!links.length) return 0;
  const store = await tx.organization.findUniqueOrThrow({
    where: { id: organizationId },
    select: { name: true },
  });
  const base = env().STORE_APP_URL.replace(/\/$/, '');
  // Decided 2026-12-26: the order page opens in the chat's language too, unless the reader chose one.
  const urlFor = (locale: string) =>
    order.shareToken && event !== 'custom_order.cancelled'
      ? `${base}/o/${order.shareToken}?lang=${locale}`
      : null;
  for (const link of links)
    await tx.telegramChatPost.create({
      data: {
        organizationId,
        linkId: link.id,
        event,
        text: supplierOrderText(event, order, store.name, link.locale),
        url: urlFor(link.locale),
      },
    });
  return links.length;
}
