'use client';
import { t } from '../lib/i18n';

/** Decided 2026-12-30 (owner, issue 209): is this one of the store's products, and in its POS? */
export type StockStatus = 'registered' | 'not_in_pos' | 'not_in_products';

/**
 * The warning beside an ordered or delivered item: with a POS, that it is not registered there;
 * without one, that it is not one of the store's products. Nothing when all is well.
 */
export function PosBadge({ status, posName }: { status?: StockStatus; posName?: string | null }) {
  if (!status || status === 'registered') return null;
  return (
    <span className="pos-badge" data-testid="pos-badge">
      {status === 'not_in_pos'
        ? t('This product isn’t registered in the POS ({pos})', { pos: posName ?? '' })
        : t('Not one of your products')}
    </span>
  );
}
