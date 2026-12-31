import type { Purchase } from './checkout-lists';
import { mark } from './mark';

/** What the Clients list of Handheld checkout holds, for the website and the phone app alike. */
export interface ClientRow {
  userId: string;
  name: string;
  phone: string | null;
  joinedAt: string;
  left: boolean;
  lastPurchaseAt: string | null;
  purchases: number;
  totalSpent: number;
  couponBalance: number;
  /** Decided 2026-12-30: a member of this store until then. */
  memberUntil?: string | null;
}

/** A client's membership at this store, as the store sees it. */
export interface ClientMembership {
  on: boolean;
  days: number;
  until: string | null;
  /** Won that would go back if the store ended it now. */
  unused: number;
}

/** One client opened: their points, the bank names we know, coupons and purchases. */
export interface ClientDetails {
  client: { couponBalance: number; points?: number; membership?: ClientMembership };
  bankNames?: { id: string; name: string; createdAt: string; createdBy: string | null }[];
  pointHistory?: {
    id: string;
    amount: number;
    kind: string;
    reason: string | null;
    createdAt: string;
  }[];
  purchases: Purchase[];
  couponHistory: {
    id: string;
    amount: number;
    kind: string;
    reason: string | null;
    at: string;
  }[];
}

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('') || '?';

/** Clients whose name or phone number holds what was typed; dashes in a number do not matter. */
export function findClients<T extends { name: string; phone: string | null }>(
  clients: T[],
  typed: string,
): T[] {
  const term = typed.trim().toLowerCase().replace(/-/g, '');
  return clients.filter(
    (c) =>
      !term ||
      c.name.toLowerCase().includes(term) ||
      (c.phone ?? '').replace('+82', '0').includes(term),
  );
}

/** How points and coupon money moved. */
export const POINT_KIND: Record<string, string> = {
  earn: mark('Purchase'),
  reverse: mark('Refund'),
  adjust: mark('By hand'),
};
export const COUPON_KIND: Record<string, string> = {
  top_up: mark('Coupon bought'),
  spend: mark('Spent'),
  refund: mark('Refunded'),
  adjust: mark('Changed by the store'),
};
