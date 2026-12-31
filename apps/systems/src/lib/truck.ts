import { useEffect, useSyncExternalStore } from 'react';
import { api, copies, event, onAwake, onSignedOut } from '@manorg/app-native';
import { runsIt, type Membership } from './menu';
import { orgId } from './org';
import type { OwnUnit } from '../shared';

/** An order saved to finish later, one per supplier, the same on every phone and the website. */
export interface DraftLine {
  productId: string;
  quantity: number;
  name: string;
  unitPrice: number | null;
  unit?: OwnUnit;
}
export interface Draft {
  id: string;
  supplier: { id: string; name: string; manual?: boolean };
  lines: DraftLine[];
  lineCount: number;
  estimatedTotal: number;
  deliveryDate: string | null;
  updatedAt: string;
}
export const DRAFTS = '/market/order-drafts';

/** Where a saved order is finished. */
export const draftPath = (d: Pick<Draft, 'supplier'>, review = false): string =>
  d.supplier.manual
    ? `/app/suppliers/own/${d.supplier.id}/order${review ? '?review=1' : ''}`
    : `/app/order?supplier=${d.supplier.id}${review ? '&review=1' : ''}`;

/** What an order still shows when the catalog is not there. */
export interface Named {
  name: string;
  yourPrice: number | null;
  caseQuantity?: number | null;
}
/** An order not on the truck yet: kept on this phone as it is typed, also when the app closes. */
export interface KeptOrder {
  supplier: { id: string; name: string; manual?: boolean };
  qty: Record<string, number>;
  /** What a Manual supplier's lines count. */
  units?: Record<string, OwnUnit>;
  names: Record<string, Named>;
  date: string;
}
type Kept = Record<string, KeptOrder>;
const keptKey = (): string => `${orgId() ?? ''} kept-orders`;

export const keptOrders = async (): Promise<Kept> =>
  (await copies.read<Kept>(keptKey()))?.data ?? {};
/** Keeps one supplier's order on the phone; null takes it away. */
export async function keepOrder(supplierId: string, order: KeptOrder | null): Promise<void> {
  const { [supplierId]: had, ...rest } = await keptOrders();
  if (!order && !had) return;
  await copies.write<Kept>(keptKey(), order ? { ...rest, [supplierId]: order } : rest);
}

/** Orders on the truck, for its number in the top bar: one shared count. */
let count = 0;
let countOf: string | null = null;
const listeners = new Set<() => void>();
const put = (n: number) => {
  count = n;
  for (const l of listeners) l();
};
onSignedOut(() => put(0));

/** The orders on the truck changed: its page reads again. */
export const truckNews = event();
/** After a save, a discard or a placed order. */
export const truckChanged = (): void => {
  truckNews.fire();
  const org = orgId();
  void api
    .get<{ items: unknown[] }>(DRAFTS)
    .then((r) => org === orgId() && put(r.items.length))
    .catch(() => undefined);
};
export const hasTruck = (m: Membership | null): boolean =>
  m?.organization.type === 'contractor' && runsIt(m);

/** How many orders are on the truck; null where there is no truck. */
export function useTruckCount(m: Membership | null): number | null {
  const n = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    () => count,
    () => count,
  );
  const id = hasTruck(m) ? m!.organization.id : null;
  useEffect(() => {
    if (!id) return;
    if (countOf !== id) {
      countOf = id;
      put(0);
      truckChanged();
    }
    return onAwake(truckChanged);
  }, [id]);
  return id ? n : null;
}
