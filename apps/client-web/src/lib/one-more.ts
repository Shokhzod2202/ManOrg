import type { Line } from './types';

/** The most of one item a basket line can hold (the server's own limit). */
export const MOST_OF_ONE = 999;

/**
 * Decided 2026-12-31 (owner): + on a scanned item adds one more without scanning again. A weighed
 * pack has none: every pack has its own weight and price, so the next one is scanned.
 */
export const hasPlus = (l: Pick<Line, 'scaleLabel'>) => !l.scaleLabel;

/**
 * The amount one more tap on + asks for, from the newest basket, so quick taps count up one by
 * one. Null when the line is gone, weighed or full: there is nothing to send.
 */
export function oneMore(
  lines: Pick<Line, 'id' | 'quantity' | 'scaleLabel'>[],
  lineId: string,
): number | null {
  const l = lines.find((x) => x.id === lineId);
  return l && hasPlus(l) && l.quantity < MOST_OF_ONE ? l.quantity + 1 : null;
}
