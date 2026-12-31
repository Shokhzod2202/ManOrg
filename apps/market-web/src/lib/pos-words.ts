import { mark } from './mark';

/** Decided 2026-12-30 (owner, issue 209): is this one of the store's products, and in its POS? */
export type StockStatus = 'registered' | 'not_in_pos' | 'not_in_products';

/**
 * The warning beside an ordered or delivered item: with a POS, that it is not registered there;
 * without one, that it is not one of the store's products. Nothing when all is well. The page
 * translates it, with the POS's name as {pos}.
 */
export const posWarning = (status?: StockStatus): string | null =>
  !status || status === 'registered'
    ? null
    : status === 'not_in_pos'
      ? mark('This product isn’t registered in the POS ({pos})')
      : mark('Not one of your products');
