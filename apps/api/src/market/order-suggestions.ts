import { type CustomUnit } from './custom-item-units';

/** One supplier's way to sell something the store needs. */
export interface Source {
  supplier: { id: string; name: string; manual: boolean };
  /** The supplier's product, or the item on a Manual supplier's list. */
  itemId: string;
  name: string;
  /** Ordered in whole steps of this many pieces. */
  step: number;
  /** What a Manual supplier's line counts; empty for a connected one, counted in pieces. */
  unit: CustomUnit | null;
  /** For one of what the line counts. */
  unitPrice: number | null;
  pricePerPiece: number | null;
  /** When the store last ordered it there, or null. */
  lastOrdered: Date | null;
}

export type Why = 'last' | 'cheapest' | 'only';

/**
 * Decided 2026-12-30: which supplier a needed item is suggested from. Where the store ordered it
 * last comes first, because that is what the person usually picks; else the cheapest per piece (no
 * price goes last). A person changes it before anything is saved.
 */
export function chooseSource(sources: Source[]): { source: Source; why: Why } | null {
  if (!sources.length) return null;
  if (sources.length === 1) return { source: sources[0]!, why: 'only' };
  const ordered = sources
    .filter((s) => s.lastOrdered)
    .sort((a, b) => b.lastOrdered!.getTime() - a.lastOrdered!.getTime());
  if (ordered.length) return { source: ordered[0]!, why: 'last' };
  const price = (s: Source) => s.pricePerPiece ?? Infinity;
  const cheapest = [...sources].sort((a, b) =>
    price(a) === price(b) ? 0 : price(a) - price(b),
  )[0]!;
  return { source: cheapest, why: 'cheapest' };
}

/** The amount to order for `need` pieces, in what the supplier's line counts. */
export function amountFor(need: number, s: Pick<Source, 'step' | 'unit'>): number {
  const steps = Math.ceil(need / s.step);
  return s.unit === 'box' ? steps : steps * s.step;
}
