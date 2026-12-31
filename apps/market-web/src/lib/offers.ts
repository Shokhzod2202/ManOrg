import { type OwnSold, type OwnUnit } from './own-items';
import { orderUnit } from './sell-unit';

/** Who sells an item to the store, and for how much (GET /market/products/{id}/offers). */
export interface Offer {
  supplier: { id: string; name: string; logoUrl: string | null };
  product: {
    id: string;
    name: string;
    sellUnit: string;
    caseQuantity: number | null;
    available: boolean;
    imageUrl: string | null;
  };
  yourPrice: number | null;
  regularPrice: number | null;
  sale: { salePrice: number; until: string | null } | null;
  onTruck: number;
  openOrders: {
    id: string;
    deliveryDate: string;
    quantity: number;
    lines: { productId: string; quantity: number; unit?: OwnUnit }[];
    /** A Manual supplier's order only. */
    number?: number;
    version?: number;
    unit?: OwnUnit;
  }[];
  /**
   * Set for a Manual supplier: amounts and the price are per box or piece, as its unit says. An
   * item sold both ways can be added either way (decided 2026-12-29, issue 163).
   */
  manual?: OwnSold & { onTruckUnit: OwnUnit };
}

/** One of the store's Manual suppliers with the item on its list. */
export interface ManualOffer extends OwnSold {
  supplier: Offer['supplier'];
  itemId: string;
  onTruck: number;
  /** What `onTruck` counts. */
  onTruckUnit: OwnUnit;
  openOrders: {
    id: string;
    number: number;
    pickupOn: string;
    version: number;
    quantity: number;
    unit: OwnUnit;
    lines: { itemId: string; quantity: number; unit: OwnUnit }[];
  }[];
}

/** A Manual supplier's offer in the shape the cards use. */
const fromManual = (o: ManualOffer, name: string): Offer => ({
  supplier: o.supplier,
  product: {
    id: o.itemId,
    name,
    sellUnit: 'item',
    caseQuantity: null,
    available: true,
    imageUrl: null,
  },
  yourPrice: o.price,
  regularPrice: o.price,
  sale: null,
  onTruck: o.onTruck,
  openOrders: o.openOrders.map((p) => ({
    id: p.id,
    deliveryDate: p.pickupOn,
    quantity: p.quantity,
    unit: p.unit,
    lines: p.lines.map((l) => ({ productId: l.itemId, quantity: l.quantity, unit: l.unit })),
    number: p.number,
    version: p.version,
  })),
  manual: {
    unit: o.unit,
    unitsPerBox: o.unitsPerBox,
    price: o.price,
    pricePerPiece: o.pricePerPiece,
    alsoByPiece: o.alsoByPiece,
    onTruckUnit: o.onTruckUnit,
  },
});

/** Compares a box with a piece; no price goes last. */
const perPiece = (o: Offer) =>
  o.yourPrice == null ? Infinity : o.yourPrice / (o.manual?.unitsPerBox ?? 1);

export function allOffers(d: { items: Offer[]; manual?: ManualOffer[] }, name: string): Offer[] {
  const all = [...d.items, ...(d.manual ?? []).map((o) => fromManual(o, name))];
  return all.sort((a, b) => {
    const [x, y] = [perPiece(a), perPiece(b)];
    return x === y ? 0 : x - y;
  });
}

/** A box product is ordered in whole boxes; the server checks again. */
export const stepOf = (o: Offer) =>
  orderUnit(o.product.caseQuantity, o.product.sellUnit) === 'box' ? o.product.caseQuantity! : 1;
