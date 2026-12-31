import { mark } from './mark';

/**
 * Corrections of recorded deliveries and changes of orders, for the website and the phone app
 * alike.
 */
export interface DeliveryRow {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: { productId: string; productName: string; deliveredQuantity: number }[];
  pendingChange?: {
    id: string;
    lines: {
      productId: string;
      deliveredQuantity: number;
      productName?: string;
      added: boolean;
    }[];
    reason: string | null;
    createdAt: string;
    requestedBy?: 'provider' | 'contractor';
  } | null;
}

/** Which side of a delivery an organization is: a distributor delivers, a store receives. */
export type Side = 'provider' | 'contractor';

export const otherName = (d: DeliveryRow, side: Side) =>
  side === 'provider' ? d.contractor.name : d.provider.name;

/** A product added to a correction that was not on the delivery. */
export type Extra = { productId: string; name: string; qty: number };

/** Only what differs from the recorded delivery is sent. */
export const correctionLines = (d: DeliveryRow, qty: Record<string, number>, extra: Extra[]) => [
  ...d.lines
    .filter((l) => qty[l.productId] !== l.deliveredQuantity)
    .map((l) => ({ productId: l.productId, deliveredQuantity: qty[l.productId] ?? 0 })),
  ...extra
    .filter((e) => e.qty > 0)
    .map((e) => ({ productId: e.productId, deliveredQuantity: e.qty })),
];

export interface Change {
  id: string;
  orderId: string;
  contractor: { id: string; name: string };
  deliveryDate: string;
  note: string | null;
  status: 'open' | 'closed';
  requestedBy?: { id: string; name: string } | null;
  items: ChangeItem[];
  createdAt: string;
}
export interface ChangeItem {
  id: string;
  productId: string;
  productName: string;
  fromQuantity: number;
  toQuantity: number;
  kind: 'add' | 'increase' | 'decrease' | 'remove';
  status: 'pending' | 'accepted' | 'rejected';
  needsAdmin: boolean;
  decidedAt: string | null;
  decidedBy?: { id: string; name: string } | null;
  autoAccepted?: boolean;
}

export const CHANGE_KIND = {
  add: mark('Add'),
  increase: mark('Increase'),
  decrease: mark('Decrease'),
  remove: mark('Remove'),
} as const;

/** The label and colour of a decided line; the label still has to be translated. */
export function changeOutcome(i: ChangeItem): [string, string] {
  if (i.autoAccepted) return [mark('Accepted automatically'), 'ok'];
  if (i.status === 'accepted') return [mark('Accepted'), 'ok'];
  if (i.status === 'rejected') return [mark('Rejected'), 'bad'];
  return [mark('Waiting'), 'warn'];
}
