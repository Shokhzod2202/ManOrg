import { Errors } from '../common/errors';

/** Decided 2026-12-29 (owner, issue 163): how an item on a Manual supplier's list is sold. */
export type CustomUnit = 'box' | 'piece';

interface Sold {
  unit: string;
  unitsPerBox: number;
  price: number | null;
  piecePrice: number | null;
  alsoByPiece: boolean;
}

/** What one piece costs: the price saved for it, else the box price divided by its pieces. */
export function pricePerPiece(i: Sold): number | null {
  if (i.unit !== 'box') return i.price;
  if (i.piecePrice !== null) return i.piecePrice;
  return i.price === null ? null : Math.round(i.price / i.unitsPerBox);
}

/** The item's unit, pieces in it and price when ordered by `unit`; null when it is not sold so. */
export function soldBy(i: Sold, unit: CustomUnit) {
  if (unit === i.unit) return { unit, unitsPerBox: i.unitsPerBox, price: i.price };
  if (unit === 'piece' && i.alsoByPiece) return { unit, unitsPerBox: 1, price: pricePerPiece(i) };
  return null;
}

/** An item sold only by the piece has one price; these two are for boxes. */
export function assertPieceFields(
  unit: string,
  input: { piecePrice?: number | null; alsoByPiece?: boolean },
): void {
  if (unit === 'box') return;
  const why = 'This item is sold by the piece: set its price, or sell it by the box first.';
  if (input.piecePrice != null) throw Errors.validation({ piecePrice: [why] });
  if (input.alsoByPiece) throw Errors.validation({ alsoByPiece: [why] });
}
