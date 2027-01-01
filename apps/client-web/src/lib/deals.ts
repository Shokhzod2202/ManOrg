import type { Card } from './types';

/**
 * Owner, 2027-01-01: the greeting in the top bar takes turns with products at an app-only price.
 * Only a price that is really lower than the one on the shelf is called a sale.
 */
export type Deal = Card & { price: number; was: number; percent: number; save: number };

/** How long the greeting or one product stays. */
export const SLIDE_MS = 6000;
/** The greeting comes back after this many products. */
const GROUP = 4;
/** How long the old price takes to count down to the new one. */
export const COUNT_MS = 900;

/** The app-only prices below the shelf price, biggest cut first. */
export function dealsOf(cards: Card[]): Deal[] {
  return cards
    .flatMap((c) =>
      c.priceSource === 'app' && c.price !== null && c.was !== null && c.was > c.price
        ? [
            {
              ...c,
              price: c.price,
              was: c.was,
              save: c.was - c.price,
              // Rounded down, so the cut is never said to be more than it is.
              percent: Math.floor(((c.was - c.price) / c.was) * 100),
            },
          ]
        : [],
    )
    .sort((a, b) => b.percent - a.percent || b.save - a.save || a.name.localeCompare(b.name));
}

/** What shows at a step: null for the greeting, otherwise which product. */
export function slideAt(step: number, n: number): number | null {
  if (n <= 0) return null;
  const turn = GROUP + 1;
  const at = step % (n + Math.ceil(n / GROUP));
  return at % turn === 0 ? null : at - Math.floor(at / turn) - 1;
}

/** The price shown while it counts down from the old one; `part` goes from 0 to 1. */
export function countingPrice(d: Pick<Deal, 'was' | 'price'>, part: number): number {
  if (part >= 1) return d.price;
  const eased = 1 - (1 - Math.max(0, part)) ** 3;
  return Math.round((d.was - (d.was - d.price) * eased) / 10) * 10;
}
