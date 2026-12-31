import { intl, localDate, t } from '@manorg/app-native';

export interface DeliveryDay {
  date: string;
  orderBy: { date: string; time: string };
  open: boolean;
}
/** A supplier this store buys from, or has asked to (GET /market/suppliers). */
export interface Supplier {
  linkId: string;
  status: 'pending' | 'approved' | 'disconnected';
  organization: {
    id: string;
    name: string;
    type: string;
    typeLabel: string;
    logoUrl?: string | null;
    address?: string | null;
    phone?: string | null;
  };
  tier: { name: string; discountPercent: number } | null;
  terms: { minOrderValue: number | null };
  nextDeliveryDays: DeliveryDay[];
  autoStockIn?: boolean;
}

/** A supplier the store disconnected (GET /market/suppliers/disconnected). */
export interface PastSupplier {
  linkId: string;
  organization: Supplier['organization'];
  disconnectedAt: string;
}
/** It opens for its old invoices and money: no terms, no price level, nothing to order. */
export const pastAsSupplier = (p: PastSupplier): Supplier => ({
  linkId: p.linkId,
  status: 'disconnected',
  organization: p.organization,
  tier: null,
  terms: { minOrderValue: null },
  nextDeliveryDays: [],
});

/** "Wed, 9 Dec" */
export const dayLabel = (day: string): string =>
  localDate(new Date(`${day}T00:00:00Z`), intl(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** "Order by Tue 20:00 for Wed 9 Dec", or null when no delivery day is open. */
export function nextCutoff(s: Supplier): string | null {
  const d = s.nextDeliveryDays.find((x) => x.open);
  if (!d) return null;
  return t('Order by {date} {time} for {date2}', {
    date: dayLabel(d.orderBy.date),
    time: d.orderBy.time,
    date2: dayLabel(d.date),
  });
}

export const boxes = (n: number): string => (n === 1 ? t('1 box') : t('{n} boxes', { n }));
