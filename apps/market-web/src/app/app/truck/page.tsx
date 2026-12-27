'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from '../../../components/icons';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { post } from '../../../lib/api';
import { shortDate, won } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { type Draft, draftHref, loadDrafts, truckChanged } from '../../../lib/truck';
import { useAction, useLoad } from '../../../lib/use-load';
import { OnBody } from '../../../components/on-body';

/**
 * Decided 2026-12-08 (owner): the truck holds the orders saved to finish later, one per supplier,
 * each kept apart. Continue opens that supplier's order with the saved lines, Place order opens
 * it at the review, and Discard (red, asks first) throws it away.
 */
export default function TruckPage() {
  const list = useLoad(loadDrafts);
  const [asking, setAsking] = useState<Draft | null>(null);
  const act = useAction();

  async function discard(d: Draft) {
    const ok = await act.run(() => post(`/market/order-drafts/${d.id}/discard`, {}));
    if (ok === undefined) return;
    setAsking(null);
    truckChanged();
    list.reload();
  }

  return (
    <div className="stack">
      <PageHead title={t('Truck')} />
      <Loaded state={list} isEmpty={(d) => !d.items.length} empty={t('The truck is empty.')}>
        {(d) => (
          <div className="stack">
            {d.items.map((x) => (
              <div key={x.id} className="card stack truck-draft" data-testid="draft">
                <div className="row between">
                  <b style={{ fontSize: '1.1rem' }}>{x.supplier.name}</b>
                  <span className="muted small">{shortDate(x.updatedAt)}</span>
                </div>
                <div className="list" style={{ padding: 0 }}>
                  {x.lines.slice(0, 4).map((l) => (
                    <div key={l.productId} className="list-row">
                      <span className="grow">{l.name}</span>
                      <b>× {l.quantity}</b>
                    </div>
                  ))}
                  {x.lines.length > 4 ? (
                    <div className="list-row muted small">
                      {t('+ {n} more', { n: x.lines.length - 4 })}
                    </div>
                  ) : null}
                </div>
                <b>
                  {/* A Manual supplier's items often have no price: then no ₩0. */}
                  {x.supplier.manual && x.lines.every((l) => l.unitPrice === null)
                    ? t('{n} lines', { n: x.lineCount })
                    : t('{n} lines · {total}', { n: x.lineCount, total: won(x.estimatedTotal) })}
                </b>
                <div className="truck-actions">
                  <Link className="btn" href={draftHref(x, true)} data-testid="checkout">
                    {t('Place order')} <Icon name="right" size={18} />
                  </Link>
                  <Link className="btn ghost" href={draftHref(x)} data-testid="continue">
                    {t('Continue')}
                  </Link>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => setAsking(x)}
                    data-testid="discard"
                  >
                    {t('Discard')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Loaded>

      {asking ? (
        <OnBody>
          <div className="sheet-wrap" onClick={() => setAsking(null)}>
            <div
              className="sheet stack confirm-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={t('Discard this order?')}
              onClick={(e) => e.stopPropagation()}
            >
              <span className="grab" aria-hidden />
              <b style={{ fontSize: '1.2rem' }}>{t('Discard this order?')}</b>
              <span className="muted">
                {t('{n} lines for {name} will be thrown away.', {
                  n: asking.lineCount,
                  name: asking.supplier.name,
                })}
              </span>
              <ErrorNote error={act.error} />
              <button
                type="button"
                className="danger"
                disabled={act.busy}
                onClick={() => void discard(asking)}
                data-testid="confirm-discard"
              >
                {t('Discard')}
              </button>
              <button type="button" className="ghost" onClick={() => setAsking(null)}>
                {t('Keep it')}
              </button>
            </div>
          </div>
        </OnBody>
      ) : null}
    </div>
  );
}
