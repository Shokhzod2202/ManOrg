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

/**
 * Decided 2026-12-07 (owner): suppliers in the order this person set; any not in it yet (a new
 * supplier) follow, A to Z. Waiting ones come last.
 */
export function sortSuppliers(items: Supplier[], saved: readonly string[] = []): Supplier[] {
  const rank = new Map(saved.map((id, i) => [id, i]));
  return [...items].sort((a, b) => {
    const wait = Number(a.status === 'pending') - Number(b.status === 'pending');
    if (wait) return wait;
    const ra = rank.get(a.organization.id) ?? Number.MAX_SAFE_INTEGER;
    const rb = rank.get(b.organization.id) ?? Number.MAX_SAFE_INTEGER;
    return ra - rb || a.organization.name.localeCompare(b.organization.name);
  });
}

/** Moves one supplier up or down; returns the new order of ids. */
export function move(ids: string[], id: string, by: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const next = [...ids];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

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
