import { t, useLoad } from '@manorg/app-native';

/** This store's order for one delivery day, from one supplier (GET /orders). */
export interface PlacedOrder {
  id: string;
  provider: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  openChangeRequestIds?: string[];
}
export interface SentChange {
  items: { status: string }[];
}

/** The order that already stands for the day. A cancelled or emptied one leaves the day free. */
export function usePlaced(supplierId: string, date: string) {
  const state = useLoad<{ items: PlacedOrder[] }>(date ? `/orders?from=${date}&to=${date}` : null);
  const order =
    state.data?.items.find(
      (o) =>
        o.provider.id === supplierId &&
        o.deliveryDate === date &&
        o.status === 'placed' &&
        o.lines.some((l) => l.quantity > 0),
    ) ?? null;
  return { order, reload: state.reload, loading: state.loading };
}

/** Done at once when the supplier accepts changes automatically, otherwise it waits for them. */
export const sentText = (r: SentChange, supplier: string): string =>
  r.items.length > 0 && r.items.every((i) => i.status === 'accepted')
    ? t('Your order is updated.')
    : t('Sent to {name}. They accept or reject each line, and you get a notice.', {
        name: supplier,
      });
