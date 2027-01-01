import { type CustomUnit } from './custom-item-units';
import { barcodeForms, validGtin } from './gtin';
import { type Code } from './item-link';

/** Something one of the store's suppliers sells, at this store's price. */
export interface PricedItem {
  supplier: { id: string; name: string; manual: boolean };
  /** The supplier's product, or the item on a Manual supplier's list. */
  itemId: string;
  name: string;
  /** The store's own product, when the store matched or linked it. */
  productId: string | null;
  codes: Code[];
  /** What a Manual supplier's price is for; null for a connected one, priced per item. */
  unit: CustomUnit | null;
  unitsPerBox: number;
  unitPrice: number;
  pricePerPiece: number;
  lastOrderedAt: Date | null;
}
export interface StoreProduct {
  id: string;
  name: string;
  codes: Code[];
}
export interface Compared {
  /** The store's own product, or null for something only its suppliers have. */
  productId: string | null;
  name: string;
  /** Cheapest per piece first. */
  offers: PricedItem[];
  /** Won a piece saved by the cheapest, against where the store ordered it last; 0 when none. */
  payMore: number;
}

/**
 * One key for every way a shop barcode is written. A system's own number (0007) means another
 * product elsewhere and gives none. The units of a scan are in the key: the code of a box of 12
 * never makes a box look like a dear piece.
 */
export function codeKeys(codes: Code[]): string[] {
  const keys = codes.flatMap((c) => {
    const forms = barcodeForms(c.barcode);
    const gtin = forms.find((f) => f.length === 14 && validGtin(f));
    return gtin ? [`${gtin}x${c.unitsPerScan}`] : [];
  });
  return [...new Set(keys)];
}

/**
 * The same product at two suppliers or more: the store's own match first, then one shared barcode.
 * Barcodes that point at two of the store's products decide nothing. What the store pays too much
 * for comes first, then the widest difference.
 */
export function comparePrices(items: PricedItem[], products: StoreProduct[]): Compared[] {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byCode = new Map<string, Set<string>>();
  for (const p of products)
    for (const k of codeKeys(p.codes)) byCode.set(k, (byCode.get(k) ?? new Set()).add(p.id));

  const groups = new Map<string, PricedItem[]>();
  const loose: { item: PricedItem; keys: string[] }[] = [];
  for (const item of items) {
    const keys = codeKeys(item.codes);
    const hits = new Set(keys.flatMap((k) => [...(byCode.get(k) ?? [])]));
    const own =
      item.productId && byId.has(item.productId)
        ? item.productId
        : hits.size === 1
          ? [...hits][0]!
          : null;
    if (own) groups.set(own, [...(groups.get(own) ?? []), item]);
    else if (keys.length) loose.push({ item, keys });
  }
  // The rest: whatever shares a barcode is one product, through as many barcodes as it takes.
  const sets: { keys: Set<string>; items: PricedItem[] }[] = [];
  const setOf = new Map<string, (typeof sets)[number]>();
  for (const { item, keys } of loose) {
    const into = { keys: new Set(keys), items: [] as PricedItem[] };
    for (const s of new Set(keys.map((k) => setOf.get(k)).filter((s) => s !== undefined))) {
      s.keys.forEach((k) => into.keys.add(k));
      into.items.push(...s.items);
      s.items = [];
    }
    into.items.push(item);
    into.keys.forEach((k) => setOf.set(k, into));
    sets.push(into);
  }

  const compared = (productId: string | null, name: string, all: PricedItem[]): Compared[] => {
    if (new Set(all.map((i) => i.supplier.id)).size < 2) return [];
    const offers = [...all].sort(
      (a, b) =>
        a.pricePerPiece - b.pricePerPiece ||
        (b.lastOrderedAt?.getTime() ?? 0) - (a.lastOrderedAt?.getTime() ?? 0),
    );
    const last = offers
      .filter((o) => o.lastOrderedAt)
      .sort((a, b) => b.lastOrderedAt!.getTime() - a.lastOrderedAt!.getTime())[0];
    return [
      {
        productId,
        name,
        offers,
        payMore: last ? last.pricePerPiece - offers[0]!.pricePerPiece : 0,
      },
    ];
  };
  const spread = (c: Compared) => c.offers.at(-1)!.pricePerPiece - c.offers[0]!.pricePerPiece;
  return [
    ...[...groups].flatMap(([id, all]) => compared(id, byId.get(id)!.name, all)),
    ...sets.flatMap((s) => (s.items.length ? compared(null, s.items[0]!.name, s.items) : [])),
  ].sort((a, b) => b.payMore - a.payMore || spread(b) - spread(a) || a.name.localeCompare(b.name));
}
