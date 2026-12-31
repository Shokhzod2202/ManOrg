import { mark } from './mark';
import type { PurchaseStatus } from './types';

/**
 * Decided 2026-12-30: a Pay later purchase still owed says by when instead of "Waiting for transfer".
 * Null for every other purchase, and once the client says the transfer is sent.
 */
export function owed(
  p: {
    status: PurchaseStatus;
    payLaterAt?: string | null;
    payBy?: string | null;
    sentAt: string | null;
  },
  today: string,
): { payBy: string; overdue: boolean } | null {
  if (p.status !== 'pending_payment' || !p.payLaterAt || !p.payBy || p.sentAt) return null;
  return { payBy: p.payBy, overdue: p.payBy < today };
}

/** How each purchase status reads to the client, and its pill colour. */
export const STATUS: Record<PurchaseStatus, { label: string; pill: string }> = {
  pending_payment: { label: mark('Waiting for transfer'), pill: 'warn' },
  paid: { label: mark('Paid'), pill: 'ok' },
  checked: { label: mark('Checked'), pill: 'grey' },
  rejected: { label: mark('Not received'), pill: 'bad' },
  cancelled: { label: mark('Cancelled'), pill: 'grey' },
  refunded: { label: mark('Refunded'), pill: 'grey' },
};
