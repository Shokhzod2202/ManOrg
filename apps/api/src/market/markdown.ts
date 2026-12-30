/**
 * Decided 2026-12-30 (owner: base version of the planned "expiry alerts with markdown
 * suggestions"): what a price cut for a batch near its expiry could be. It is a suggestion only:
 * a person changes or accepts it, and nothing goes on sale by itself.
 *
 * Rule: a product sells at its pace of the last 28 days, the batch that expires first going first.
 * When the batch would not be gone by its last day, the rest is "left over" and a cut is
 * suggested: half price on the last day or the day before, 30% off within 3 days, 20% before that.
 * The price is rounded to ₩100 (₩10 below ₩1,000) and is always below the regular price.
 */
export interface Markdown {
  /** Units expected to be left on the last day, at the present pace. */
  leftOver: number;
  percent: number;
  salePrice: number;
  /** Last day of the sale: the batch's expiry date. */
  until: string;
}

export function cutPercent(daysLeft: number): number {
  return daysLeft <= 1 ? 50 : daysLeft <= 3 ? 30 : 20;
}

export function cutPrice(regular: number, percent: number): number {
  const step = regular < 1000 ? 10 : 100;
  return Math.round((regular * (100 - percent)) / 100 / step) * step;
}

export function suggestMarkdown(input: {
  /** This batch, plus the product's batches that expire before it and are not expired. */
  ahead: number;
  quantity: number;
  daysLeft: number;
  perDay: number;
  regular: number | null;
  /** The sale price in force, if any. */
  onSale: number | null;
  expiresOn: string;
}): Markdown | null {
  const { ahead, quantity, daysLeft, perDay, regular, onSale, expiresOn } = input;
  if (daysLeft < 0 || regular === null) return null;
  const sells = Math.floor(perDay * (daysLeft + 1) + 1e-9);
  const leftOver = Math.min(quantity, Math.max(0, ahead + quantity - sells));
  if (leftOver === 0) return null;
  const percent = cutPercent(daysLeft);
  const salePrice = cutPrice(regular, percent);
  if (salePrice <= 0 || salePrice >= regular) return null;
  // Already on sale for this or less: nothing to add.
  if (onSale !== null && onSale <= salePrice) return null;
  return { leftOver, percent, salePrice, until: expiresOn };
}
