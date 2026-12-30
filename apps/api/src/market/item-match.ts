import { fold } from './search-text';

export interface ListItem {
  id: string;
  name: string;
  /** How many pieces the barcode counts decides what one "piece" is, so both must be the same. */
  barcodes: { barcode: string; unitsPerScan: number }[];
}
export interface OwnProduct extends ListItem {
  price: number | null;
}
export interface ItemMatch {
  product: OwnProduct | null;
  linkedBy: 'barcode' | 'person' | null;
  /** A product with a close name, for the person to say yes or no to. Never linked by itself. */
  suggestion: OwnProduct | null;
}

/** How much of two names is the same, from 0 to 1: shared words out of all words. */
function likeness(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}
/** Sizes and names as words; "5kg" and "5 kg" are the same. */
const words = (name: string) =>
  new Set(
    fold(name)
      .replace(/(\d)(\p{L})/gu, '$1 $2')
      .split(' ')
      .filter(Boolean),
  );
const numbers = (w: Set<string>) =>
  [...w]
    .filter((x) => /^\d+$/.test(x))
    .sort()
    .join(' ');
const CLOSE = 0.6;

/**
 * Decided 2026-12-29 (owner, issue 167): each item of a store's list is linked to the supplier's
 * product by barcode; what is left is checked by a person. What a person said always wins:
 * `said` holds a product, or null for "not this one".
 */
export function matchItems(
  items: ListItem[],
  products: OwnProduct[],
  said: Map<string, string | null>,
): Map<string, ItemMatch> {
  const byId = new Map(products.map((p) => [p.id, p]));
  const byCode = new Map(products.flatMap((p) => p.barcodes.map((b) => [b.barcode, { p, b }])));
  const named = products.map((p) => {
    const w = words(p.name);
    return { p, w, n: numbers(w) };
  });
  const none: ItemMatch = { product: null, linkedBy: null, suggestion: null };
  return new Map(
    items.map((i): [string, ItemMatch] => {
      const person = said.get(i.id);
      const chosen = person ? byId.get(person) : undefined;
      if (chosen) return [i.id, { product: chosen, linkedBy: 'person', suggestion: null }];
      if (person === null) return [i.id, none];
      let near: OwnProduct | null = null;
      for (const c of i.barcodes) {
        const hit = byCode.get(c.barcode);
        if (!hit) continue;
        if (hit.b.unitsPerScan === c.unitsPerScan)
          return [i.id, { product: hit.p, linkedBy: 'barcode', suggestion: null }];
        near = hit.p;
      }
      const w = words(i.name);
      const n = numbers(w);
      let best = CLOSE;
      // Another size is another product, however close the rest of the name is.
      if (!near)
        for (const o of named) {
          if (o.n !== n) continue;
          const l = likeness(w, o.w);
          if (l >= best && (l > best || !near)) {
            best = l;
            near = o.p;
          }
        }
      return [i.id, { ...none, suggestion: near }];
    }),
  );
}
