import { mark } from './mark';
import type { PurchaseStatus } from './types';

/** How each purchase status reads to the client, and its pill colour. */
export const STATUS: Record<PurchaseStatus, { label: string; pill: string }> = {
  pending_payment: { label: mark('Waiting for transfer'), pill: 'warn' },
  paid: { label: mark('Paid'), pill: 'ok' },
  checked: { label: mark('Checked'), pill: 'grey' },
  rejected: { label: mark('Not received'), pill: 'bad' },
  cancelled: { label: mark('Cancelled'), pill: 'grey' },
  refunded: { label: mark('Refunded'), pill: 'grey' },
};
