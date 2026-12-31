import { type OwnSold, type OwnUnit, supplierNamed, switchedOwn } from './own-items';
import type { StockStatus } from './pos-words';
import { OTHER, type SupplierCategory } from './supplier-categories';

/** Ordering from a Manual supplier, for the website and the phone app alike. */
export interface OwnItem extends OwnSold {
  id: string;
  stockStatus?: StockStatus;
  /** What the supplier calls it; the store's own name when it saved none (issue 164). */
  name: string;
  ownName: string;
  barcode: string | null;
  imageUrl: string | null;
  /** The small copy the list shows; null when there is none yet. */
  thumbnailUrl: string | null;
  /** Decided 2026-12-29 (issue 166): one of the supplier's own categories; null is Other. */
  categoryId?: string | null;
  starred?: boolean;
  archived: boolean;
}
export interface OwnSupplier {
  id: string;
  name: string;
  logoUrl?: string | null;
  mergedInto?: { id: string; name: string | null } | null;
  archived: boolean;
  /** The store's POS (issue 209). */
  posName?: string | null;
  categories?: SupplierCategory[];
  items: OwnItem[];
}
export type OwnSupplierAsSent = Omit<OwnSupplier, 'items'> & {
  items: (Omit<OwnItem, 'ownName'> & { supplierName: string | null })[];
};
export interface OwnOrderSummary {
  id: string;
  status: 'placed' | 'cancelled' | 'received';
}
export interface OwnOrder extends OwnOrderSummary {
  number: number;
  pickupOn: string;
  note: string | null;
  sharePath: string | null;
  version: number;
  lines: { itemId: string; quantity: number; unit: OwnUnit }[];
}
/** What the store usually orders of an item, in the unit it is ordered in now. */
export interface OwnUsual {
  itemId: string;
  unit: OwnUnit;
  quantity: number;
}

export const ownSupplier = (s: OwnSupplierAsSent): OwnSupplier => ({
  ...s,
  items: s.items.map(supplierNamed),
});

/** Items whose name, own name or barcode holds what was typed. */
export function findOwn(items: OwnItem[], typed: string): OwnItem[] {
  const needle = typed.trim().toLowerCase();
  if (!needle) return items;
  return items.filter(
    (i) =>
      i.name.toLowerCase().includes(needle) ||
      i.ownName.toLowerCase().includes(needle) ||
      (i.barcode ?? '').includes(needle),
  );
}

/** Box or piece: what was chosen, else the usual one, for an item sold both ways. */
export const ownUnitOf = (i: OwnSold, chosen?: OwnUnit, usual?: OwnUsual): OwnUnit =>
  i.alsoByPiece ? (chosen ?? usual?.unit ?? i.unit) : i.unit;

/** The usual amount counted in the unit it is ordered in now. */
export const usualIn = (i: OwnSold, usual: OwnUsual | undefined, unit: OwnUnit) =>
  usual &&
  (usual.unit === unit ? usual.quantity : switchedOwn(usual.quantity, unit, i.unitsPerBox));

/** A box shows its own price and the price of a piece (decided 2026-12-29, issue 163). */
export const showsBothPrices = (i: OwnSold): boolean =>
  i.unit === 'box' && (i.unitsPerBox > 1 || i.alsoByPiece);

/** The categories that hold something, with how many; Other (no name) is last. */
export function categoryCounts(
  cats: SupplierCategory[],
  items: { categoryId?: string | null }[],
): { id: string; name: string | null; n: number }[] {
  if (!cats.length) return [];
  const holds = new Map<string, number>();
  for (const i of items) {
    const key = i.categoryId ?? OTHER;
    holds.set(key, (holds.get(key) ?? 0) + 1);
  }
  return [...cats.map((c) => ({ id: c.id, name: c.name })), { id: OTHER, name: null }].flatMap(
    (c) => (holds.has(c.id) ? [{ ...c, n: holds.get(c.id)! }] : []),
  );
}
