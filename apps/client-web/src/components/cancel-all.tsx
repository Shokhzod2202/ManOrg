'use client';
import { useState } from 'react';
import { count } from '../lib/format';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-12 (owner): Cancel all takes every item out of the basket, for a shopper who
 * changes their mind. One tap asks first, so a stray tap never empties a full basket.
 */
export function CancelAll({
  items,
  onConfirm,
  busy,
}: {
  items: number;
  onConfirm: () => void;
  busy?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button
        type="button"
        className="link cancel-all"
        onClick={() => setAsking(true)}
        disabled={busy}
        data-testid="cancel-all"
      >
        {t('Cancel all')}
      </button>
    );
  return (
    <div className="cancel-all-ask" role="group" data-testid="cancel-all-ask">
      <span>{t('Remove all {items}?', { items: count(items, 'item') })}</span>
      <button type="button" className="ghost" onClick={() => setAsking(false)} disabled={busy}>
        {t('Keep')}
      </button>
      <button
        type="button"
        className="danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
        disabled={busy}
        data-testid="cancel-all-yes"
      >
        {t('Remove all')}
      </button>
    </div>
  );
}
