'use client';

import { useState } from 'react';
import {
  type ApiError,
  formatDate,
  formatDay,
  formatTime,
  post,
  type Schemas,
} from '../../lib/api';
import { t } from '../../lib/i18n';
import { refreshApi, useApi } from '../../lib/use-api';
import { confirmAction } from '../confirm';
import { ErrorBox } from '../ui';

type Change = Schemas['OrderChangeRequest'];
const KIND = { add: 'Add', increase: 'More', decrease: 'Less', remove: 'Remove' } as const;

/**
 * Decided 2026-11-29: every order change that was decided, newest first: what was asked, by whom,
 * and what happened (accepted, rejected or accepted automatically) by whom and when. Admins can
 * still accept a rejected change until the delivery is recorded. Contractors see their own.
 */
export function ChangeHistory({
  canUndo,
  days,
}: {
  canUndo: boolean;
  /**
   * Decided 2026-12-04: only changes to orders for these delivery days (the Orders page passes
   * the day it shows). null: not known yet, nothing is shown. Left out: all recent changes.
   */
  days?: string[] | null;
}) {
  const path =
    days === undefined
      ? '/order-change-requests?status=closed'
      : days?.length
        ? `/order-change-requests?status=closed&dates=${days.join(',')}`
        : null;
  const loaded = useApi<{ items: Change[] }>(path);
  const reload = loaded.reload;
  // The previous day's answer stays until the new one arrives: only this day's changes count.
  const data =
    path && loaded.data
      ? { items: loaded.data.items.filter((c) => !days || days.includes(c.deliveryDate)) }
      : null;
  const [err, setErr] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const forDays = days?.length ? days.map(formatDate).join(', ') : null;
  // A day without changes says so, so the filter is clear.
  if (forDays && data && !data.items.length)
    return (
      <div className="card change-history" data-testid="change-history">
        <span>
          <b>{t('Order change history')}</b>{' '}
          <span className="muted small">{t('No changes for {date}.', { date: forDays })}</span>
        </span>
      </div>
    );
  if (!data?.items.length) return null;
  const rejected = data.items.reduce(
    (n, c) => n + c.items.filter((i) => i.status === 'rejected').length,
    0,
  );

  async function acceptNow(c: Change, i: Change['items'][number]) {
    const ok = await confirmAction(
      t('Accept {product}: {from} → {to} for {name} now?', {
        product: i.productName,
        from: i.fromQuantity,
        to: i.toQuantity,
        name: c.contractor.name ?? '',
      }),
      { confirmLabel: t('Accept now') },
    );
    if (!ok) return;
    setErr(null);
    setBusy(true);
    try {
      await post(`/order-change-items/${i.id}/accept-rejected`);
      reload();
      refreshApi('/orders');
    } catch (e) {
      setErr(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="card change-history" data-testid="change-history">
      <summary>
        <b>{t('Order change history')}</b>{' '}
        <span className="muted small">
          {forDays ? `${forDays} · ` : ''}
          {rejected
            ? t('{n} changes · {r} rejected', { n: data.items.length, r: rejected })
            : t('{n} changes', { n: data.items.length })}
        </span>
      </summary>
      <ErrorBox error={err} />
      {data.items.map((c) => (
        <div key={c.id} className="stack change-entry">
          <div className="row between wrap">
            <b>
              {c.contractor.name} · {formatDate(c.deliveryDate)}
            </b>
            <span className="muted small">
              {t('asked by {name}, {when}', {
                name: c.requestedBy?.name ?? '?',
                when: `${formatDay(c.createdAt)} ${formatTime(c.createdAt)}`,
              })}
            </span>
          </div>
          {c.note ? <span className="muted small">“{c.note}”</span> : null}
          {c.items.map((i) => (
            <div key={i.id} className="row between wrap" data-testid="change-item">
              <span>
                <span className="pill">{t(KIND[i.kind])}</span> {i.productName}: {i.fromQuantity} →{' '}
                <b>{i.toQuantity}</b>
              </span>
              <span className="row wrap" style={{ gap: 6 }}>
                <span
                  className={
                    i.status === 'accepted'
                      ? 'pill ok'
                      : i.status === 'rejected'
                        ? 'pill warn'
                        : 'pill'
                  }
                >
                  {i.autoAccepted
                    ? t('Accepted automatically')
                    : i.status === 'accepted'
                      ? t('Accepted')
                      : i.status === 'rejected'
                        ? t('Rejected')
                        : t('Waiting')}
                </span>
                {i.decidedBy && i.decidedAt ? (
                  <span className="muted small">
                    {t('by {name}, {when}', {
                      name: i.decidedBy.name,
                      when: `${formatDay(String(i.decidedAt))} ${formatTime(String(i.decidedAt))}`,
                    })}
                  </span>
                ) : null}
                {canUndo && i.status === 'rejected' ? (
                  <button
                    type="button"
                    className="btn small-btn"
                    disabled={busy}
                    onClick={() => void acceptNow(c, i)}
                  >
                    {t('Accept now')}
                  </button>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ))}
    </details>
  );
}
