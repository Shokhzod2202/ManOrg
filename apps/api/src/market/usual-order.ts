/**
 * Decided 2026-12-10 (owner): smart defaults for ordering. A store that orders from the same
 * supplier again and again usually orders about the same things; the order form shows those
 * quantities as a grey guess the person accepts (✅) or clears (❌). The guess never saves on its
 * own: nothing is ordered until the person accepts it and sends the order.
 *
 * Rule: look at the store's last orders to this supplier (at most 8, within 8 weeks, before the
 * delivery day). When at least 2 of them were for the same weekday as this delivery, only those
 * count (a Saturday order is usually bigger). A product is guessed when it was in at least 2 of the
 * orders and in at least half of them; the guess is the median of the quantities it was ordered in.
 */

export const USUAL_LOOKBACK_DAYS = 56;
export const USUAL_MAX_ORDERS = 8;

export interface PastOrder {
  deliveryDate: string; // YYYY-MM-DD
  lines: { productId: string; quantity: number }[];
}

export interface UsualGuess {
  basedOn: number;
  sameWeekday: boolean;
  items: { productId: string; quantity: number; times: number }[];
}

const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : Math.round((s[mid - 1]! + s[mid]!) / 2);
}

/** `orders` newest first, already limited to the look-back window and before `date`. */
export function usualQuantities(orders: PastOrder[], date: string): UsualGuess {
  const recent = orders.slice(0, USUAL_MAX_ORDERS);
  const same = recent.filter((o) => weekday(o.deliveryDate) === weekday(date));
  const sameWeekday = same.length >= 2;
  const used = sameWeekday ? same : recent;
  const seen = new Map<string, number[]>();
  for (const o of used) {
    const perOrder = new Map<string, number>();
    for (const l of o.lines)
      perOrder.set(l.productId, (perOrder.get(l.productId) ?? 0) + l.quantity);
    for (const [id, q] of perOrder) if (q > 0) seen.set(id, [...(seen.get(id) ?? []), q]);
  }
  const items = [...seen]
    .filter(([, qs]) => qs.length >= 2 && qs.length * 2 >= used.length)
    .map(([productId, qs]) => ({ productId, quantity: median(qs), times: qs.length }))
    .sort((a, b) => b.times - a.times);
  return { basedOn: used.length, sameWeekday, items };
}
