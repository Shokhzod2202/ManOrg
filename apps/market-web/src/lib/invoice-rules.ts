import { mark } from './mark';

/** Invoices and open orders of a store, for the website and the phone app alike. */
export interface Party {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
}

/** One delivery as the store is billed for it (F-001: delivered quantities, prices fixed then). */
export interface Invoice {
  id: string;
  deliveryDate: string;
  status: string;
  totalValue: number;
  /** Null for a store's manager: what was paid and is owed stays with admins. */
  paidValue: number | null;
  remainingValue: number | null;
  lines: {
    productName: string;
    deliveredQuantity: number;
    unitPrice: number | null;
    lineValue: number | null;
  }[];
  supplier: Party;
}

/** A short, stable reference to quote on the phone or in a transfer note. */
export function invoiceNumber(i: Pick<Invoice, 'id' | 'deliveryDate'>): string {
  return `INV-${i.deliveryDate.replaceAll('-', '')}-${i.id.slice(0, 4).toUpperCase()}`;
}

/** The label and colour of an invoice; the label still has to be translated. */
export function payState(i: Invoice): [string, string] {
  if (i.status === 'change_requested') return [mark('Correction asked'), 'warn'];
  // Decided 2026-12-07: the supplier asks this store to approve each delivery.
  if (i.status === 'completed') return [mark('To approve'), 'warn'];
  if (i.paidValue === null || i.remainingValue === null) return [mark('Delivered'), 'ok'];
  if (i.totalValue > 0 && i.remainingValue <= 0) return [mark('Paid'), 'ok'];
  if (i.paidValue > 0) return [mark('Part paid'), 'warn'];
  if (i.totalValue === 0) return [mark('No charge'), 'grey'];
  return [mark('Unpaid'), 'bad'];
}

export const newestFirst = (list: Invoice[]): Invoice[] =>
  [...list].sort(
    (a, b) => b.deliveryDate.localeCompare(a.deliveryDate) || a.id.localeCompare(b.id),
  );

export interface Order {
  id: string;
  provider: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  value?: { kind: 'estimate' | 'actual'; amount: number } | null;
  confirmedAt?: string | null;
  sellerNote?: string | null;
  openChangeRequestIds?: string[];
}

/** Sent, Confirmed, Delivered: where a store's order is (decided 2026-12-06, store plan). */
export function orderStage(o: Order, delivered: boolean): [string, string] {
  if (o.status === 'cancelled') return [mark('Cancelled'), 'grey'];
  if (delivered) return [mark('Delivered'), 'ok'];
  if (o.confirmedAt) return [mark('Confirmed'), ''];
  return [mark('Sent'), 'warn'];
}

/** A supplier bills one delivery a day, so supplier and day say which orders came. */
export const deliveredDays = (invoices: Invoice[]): Set<string> =>
  new Set(invoices.map((i) => `${i.supplier.id}${i.deliveryDate}`));

export const isDelivered = (o: Order, days: Set<string>): boolean =>
  days.has(`${o.provider.id}${o.deliveryDate}`);

/** Orders still on their way: what was delivered is on the invoices below them. */
export const openOrders = (orders: Order[], invoices: Invoice[]): Order[] => {
  const days = deliveredDays(invoices);
  return orders.filter((o) => o.status === 'placed' && !isDelivered(o, days));
};

/** How far back invoices go (the server answers at most 400 days at a time). */
export const INVOICE_RANGES = [
  [30, mark('30 days')],
  [90, mark('3 months')],
  [365, mark('A year')],
] as const;
