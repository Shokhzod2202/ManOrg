import type { Terms } from '../components/terms';
import { intl, t } from './i18n';
import { localDate } from './dates';

export interface DeliveryDay {
  date: string;
  orderBy: { date: string; time: string };
  open: boolean;
}

/** A supplier this store buys from, or has asked to (GET /market/suppliers). */
export interface Supplier {
  linkId: string;
  /** 'disconnected' only on a past supplier's read-only page (decided 2026-12-22). */
  status: 'pending' | 'approved' | 'disconnected';
  organization: {
    id: string;
    name: string;
    type: string;
    typeLabel: string;
    phone: string | null;
    address: string | null;
    /** Decided 2026-12-10 (owner): the supplier's logo, shown round. */
    logoUrl?: string | null;
  };
  tier: { name: string; discountPercent: number } | null;
  terms: Terms;
  nextDeliveryDays: DeliveryDay[];
  /** Decided 2026-12-13 (owner, #53): Auto Stock In for this supplier (off at first). */
  autoStockIn?: boolean;
}

export { move, sortSuppliers } from './supplier-sort';

export const dayLabel = (iso: string) =>
  localDate(new Date(`${iso}T00:00:00Z`), intl(), {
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

/** Decided 2026-12-22 (owner): a supplier this store disconnected; old records stay readable. */
export interface PastSupplier {
  linkId: string;
  organization: Supplier['organization'];
  disconnectedAt: string;
}

/** A past supplier shaped for the supplier page's Invoices and Finance tabs (no terms, no tier). */
export function pastAsSupplier(p: PastSupplier): Supplier {
  return {
    linkId: p.linkId,
    status: 'disconnected',
    organization: p.organization,
    tier: null,
    terms: {} as Terms,
    nextDeliveryDays: [],
  };
}
