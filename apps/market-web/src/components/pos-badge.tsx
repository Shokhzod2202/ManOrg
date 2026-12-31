'use client';
import { t } from '../lib/i18n';
import { posWarning, type StockStatus } from '../lib/pos-words';

export type { StockStatus };

/** The POS warning beside an ordered or delivered item (issue 209). */
export function PosBadge({ status, posName }: { status?: StockStatus; posName?: string | null }) {
  const text = posWarning(status);
  return text ? (
    <span className="pos-badge" data-testid="pos-badge">
      {t(text, { pos: posName ?? '' })}
    </span>
  ) : null;
}
