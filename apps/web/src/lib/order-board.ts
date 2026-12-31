import type { Schemas } from '@manorg/contracts';
import { type ProductSort, sortProducts } from './product-order';

export type DueNext = Schemas['DueNextOrders'];
export type ProductTotal = Schemas['ProductTotal'];
export type BoardView = 'list' | 'matrix' | 'products';

/**
 * What the production board shows of the orders due next (or of one day), for one store or all:
 * the website and the phone app draw the same numbers from it.
 */
export function boardOf(data: DueNext, contractor: string, sort: ProductSort) {
  const contractors = [
    ...new Map(data.orders.map((o) => [o.contractor.id, o.contractor])).values(),
  ];
  const picked = contractor && contractors.some((c) => c.id === contractor) ? contractor : '';
  const shown = picked ? data.orders.filter((o) => o.contractor.id === picked) : data.orders;
  // Decided 2026-11-30: the person's product sort (custom, A to Z or by type).
  const totals = sortProducts(picked ? totalsOf(shown) : data.totals, sort, (x) => ({
    name: x.productName,
    sortOrder: x.sortOrder,
    typeName: x.typeName,
  }));
  const orders = [...shown].sort(
    (a, b) =>
      (a.approxTime?.start ?? '99').localeCompare(b.approxTime?.start ?? '99') ||
      a.contractor.name.localeCompare(b.contractor.name),
  );
  return {
    contractors,
    picked,
    orders,
    totals,
    dates: [...new Set(orders.map((o) => o.deliveryDate))],
    units: totals.reduce((n, x) => n + x.quantity, 0),
    done: totals.filter((x) => x.done).length,
    unpriced: totals.filter((x) => x.unitPrice === null).length,
    // Decided 2026-11-30: order value for people who may see finance (amounts are null otherwise).
    value:
      data.amount === null || data.amount === undefined
        ? null
        : picked
          ? shown.reduce((n, o) => n + (o.amount ?? 0), 0)
          : data.amount,
  };
}

/** One store: totals are that store's lines, so ticks and counts stay honest. */
function totalsOf(orders: DueNext['orders']): ProductTotal[] {
  const all = new Map<string, ProductTotal>();
  for (const l of orders.flatMap((o) => o.lines)) {
    const x = all.get(l.productId) ?? {
      productId: l.productId,
      productName: l.productName,
      sortOrder: l.sortOrder,
      typeName: l.typeName,
      quantity: 0,
      madeQuantity: 0,
      done: false,
      unitPrice: l.unitPrice,
      amount: l.unitPrice === null ? null : 0,
    };
    x.quantity += l.quantity;
    x.madeQuantity += l.madeQuantity;
    if (x.amount !== null) x.amount += l.amount ?? 0;
    x.done = x.madeQuantity >= x.quantity;
    all.set(l.productId, x);
  }
  return [...all.values()];
}

/** How much of a product is made, 0 to 100. */
export const madePct = (x: { quantity: number; madeQuantity: number }): number =>
  x.quantity ? Math.min(100, Math.round((x.madeQuantity / x.quantity) * 100)) : 0;

/** Once a delivery is recorded, a day's value here is no longer the final one. */
export const anyDelivered = (orders: DueNext['orders']): boolean =>
  orders.some((o) => o.deliveryStatus !== 'not_started' && o.deliveryStatus !== 'draft');
