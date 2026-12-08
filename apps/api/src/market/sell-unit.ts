/**
 * Decided 2026-12-08 (owner): a wholesaler sets how stores order each product: by the box only,
 * by the item only, or both (the store switches). The default is by the box. Quantities and
 * prices stay per item; a box is `caseQuantity` items. Without a box size a product is ordered
 * by the item, whatever `sellUnit` says.
 */
export type SellUnit = 'box' | 'item' | 'both';

export function orderUnit(caseQuantity: number | null, sellUnit: string): SellUnit {
  if (!caseQuantity) return 'item';
  return sellUnit === 'item' || sellUnit === 'both' ? sellUnit : 'box';
}

/** Why a store cannot order `quantity` items of this product, or null when it can. */
export function sellUnitProblem(
  p: { name: string; caseQuantity: number | null; sellUnit: string },
  quantity: number,
): string | null {
  if (quantity <= 0 || orderUnit(p.caseQuantity, p.sellUnit) !== 'box') return null;
  const box = p.caseQuantity!;
  return quantity % box === 0
    ? null
    : `${p.name} is sold by the box of ${box}. Order a multiple of ${box}.`;
}
