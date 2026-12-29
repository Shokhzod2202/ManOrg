/**
 * Decided 2026-12-29 (issue 164): on a Manual supplier's order the item goes by the name the
 * supplier knows. The store's own product name stays beside it for the store's people.
 */
export function supplierNamed<T extends { name: string; supplierName: string | null }>(
  i: T,
): T & { ownName: string } {
  return { ...i, name: i.supplierName ?? i.name, ownName: i.name };
}

export type OwnUnit = 'box' | 'piece';

/** How an item on a Manual supplier's list is sold and priced (decided 2026-12-29, issue 163). */
export interface OwnSold {
  unit: OwnUnit;
  unitsPerBox: number;
  /** For one unit. */
  price: number | null;
  /** What one piece costs, when it is sold by the box. */
  pricePerPiece: number | null;
  /** Sold by the box, and can be ordered by the piece too. */
  alsoByPiece: boolean;
}

/** The price of one box or one piece, whichever is being ordered. */
export const ownPrice = (i: OwnSold, by: OwnUnit) => (by === i.unit ? i.price : i.pricePerPiece);

/** The same goods counted the other way; a part of a box becomes a whole one. */
export function switchedOwn(n: number, to: OwnUnit, unitsPerBox: number) {
  return to === 'piece' ? n * unitsPerBox : Math.ceil(n / unitsPerBox);
}

/** Adds to a line that may be counted the other way: the two then count in pieces. */
export function addOwn(
  had: { quantity: number; unit: OwnUnit } | undefined,
  add: { quantity: number; unit: OwnUnit },
  unitsPerBox: number,
): { quantity: number; unit: OwnUnit } {
  if (!had || !had.quantity) return add;
  if (had.unit === add.unit) return { ...add, quantity: had.quantity + add.quantity };
  const pieces = (x: { quantity: number; unit: OwnUnit }) =>
    x.unit === 'box' ? x.quantity * unitsPerBox : x.quantity;
  return { quantity: pieces(had) + pieces(add), unit: 'piece' };
}
