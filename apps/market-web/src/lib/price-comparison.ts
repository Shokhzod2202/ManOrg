/**
 * Decided 2027-01-01 (owner): a store compares its own suppliers' prices for the same product
 * (GET /market/price-comparison). The server sends the offers cheapest per piece first.
 */
export interface PriceOffer {
  supplier: { id: string; name: string; manual: boolean };
  itemId: string;
  name: string;
  /** What `unitPrice` is for on a Manual supplier's list; null for a connected supplier (a piece). */
  unit: 'box' | 'piece' | null;
  unitsPerBox: number;
  unitPrice: number;
  pricePerPiece: number;
  lastOrderedAt: string | null;
}
export interface Compared {
  productId: string | null;
  name: string;
  /** Won a piece saved by the cheapest against where the store ordered it last. */
  payMore: number;
  offers: PriceOffer[];
}

/** For each of this supplier's items that another one sells for less: the comparison. */
export function cheaperElsewhere(items: Compared[], supplierId: string): Map<string, Compared> {
  const out = new Map<string, Compared>();
  for (const c of items) {
    const best = c.offers[0];
    if (!best || best.supplier.id === supplierId) continue;
    for (const o of c.offers)
      if (o.supplier.id === supplierId && o.pricePerPiece > best.pricePerPiece)
        out.set(o.itemId, c);
  }
  return out;
}

/** That supplier's order page, with the item found. */
export function offerLink(o: PriceOffer): string {
  const q = encodeURIComponent(o.name);
  const id = encodeURIComponent(o.supplier.id);
  return o.supplier.manual
    ? `/app/suppliers/own/${id}/order?q=${q}`
    : `/app/order?supplier=${id}&q=${q}`;
}

/** Products and suppliers whose name holds every word typed. */
export function findCompared(items: Compared[], typed: string): Compared[] {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((c) => {
    const text = [c.name, ...c.offers.flatMap((o) => [o.name, o.supplier.name])]
      .join(' ')
      .toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
