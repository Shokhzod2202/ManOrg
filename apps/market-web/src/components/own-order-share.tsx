'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { post } from '../lib/api';
import { withBase } from '../lib/base-path';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

/**
 * Decided 2026-12-13 (owner): the link a store sends its own supplier for one order, with Copy
 * and the phone's share sheet. The supplier opens it without an account. Orders placed before
 * links existed get one with Make link.
 */
export function OwnOrderShare({
  orderId,
  supplierName,
  sharePath,
  onMade,
}: {
  orderId: string;
  supplierName: string;
  sharePath: string | null;
  onMade: () => void;
}) {
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const url =
    sharePath && typeof window !== 'undefined'
      ? `${window.location.origin}${withBase(sharePath)}`
      : '';

  const make = async () => {
    if (await act.run(() => post(`/market/custom-supplier-orders/${orderId}/share`))) onMade();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      act.setError(t('Copy did not work here. Select the link and copy it.'));
    }
  };
  const share = async () => {
    try {
      await navigator.share({ title: t('Order for {name}', { name: supplierName }), url });
    } catch {
      /* closed, or sharing is not available: Copy still works */
    }
  };

  return (
    <div className="card stack no-print" data-testid="own-order-share">
      <b>{t('Link for {name}', { name: supplierName })}</b>
      {url ? (
        <>
          <input readOnly value={url} onFocus={(e) => e.target.select()} />
          <div className="row wrap">
            <button type="button" onClick={() => void copy()}>
              {copied ? t('Copied') : t('Copy')}
            </button>
            {typeof navigator !== 'undefined' && 'share' in navigator ? (
              <button type="button" className="ghost" onClick={() => void share()}>
                {t('Share')}
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <button type="button" disabled={act.busy} onClick={() => void make()}>
          {t('Make link')}
        </button>
      )}
      <ErrorNote error={act.error} />
    </div>
  );
}
