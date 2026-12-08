/**
 * Decided 2026-12-08 (owner): a wholesaler sets how stores order each product: by the box only
 * (the default), by the item only, or both, where the store switches on the card. Quantities
 * and prices stay per item; a box is `caseQuantity` items. Without a box size a product is
 * ordered by the item. The server checks whole boxes again.
 */
export type SellUnit = 'box' | 'item' | 'both';
export type Unit = 'box' | 'item';

export function orderUnit(caseQuantity: number | null | undefined, sellUnit?: string): SellUnit {
  if (!caseQuantity) return 'item';
  return sellUnit === 'item' || sellUnit === 'both' ? sellUnit : 'box';
}

/** The unit a card starts in: boxes when allowed, unless the saved items are not whole boxes. */
export function startUnit(
  allowed: SellUnit,
  caseQuantity: number | null | undefined,
  qty = 0,
): Unit {
  if (allowed === 'item') return 'item';
  if (allowed === 'both' && qty % (caseQuantity ?? 1) !== 0) return 'item';
  return 'box';
}

/** Items for a number shown in this unit. */
export const toItems = (shown: number, unit: Unit, caseQuantity: number | null | undefined) =>
  Math.max(0, Math.floor(shown)) * (unit === 'box' ? (caseQuantity ?? 1) : 1);

/** The number shown in this unit for these items (boxes may be part of one, e.g. 1.5). */
export function shownIn(items: number, unit: Unit, caseQuantity: number | null | undefined) {
  if (unit === 'item' || !caseQuantity) return items;
  return Math.round((items / caseQuantity) * 100) / 100;
}

/** Items after switching unit: switching to boxes rounds up to whole boxes. */
export function switchedItems(items: number, to: Unit, caseQuantity: number | null | undefined) {
  if (to === 'item' || !caseQuantity) return items;
  return Math.ceil(items / caseQuantity) * caseQuantity;
}

/** One step of + or −: a whole box, or one item; from part of a box it moves to the next whole one. */
export function stepped(
  items: number,
  dir: 1 | -1,
  unit: Unit,
  caseQuantity: number | null | undefined,
) {
  const step = unit === 'box' && caseQuantity ? caseQuantity : 1;
  const boxes = items / step;
  const next = dir > 0 ? Math.floor(boxes) + 1 : Math.ceil(boxes) - 1;
  return Math.max(0, next * step);
}
