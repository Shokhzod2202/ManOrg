'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { won } from '../lib/format';
import { intl, t } from '../lib/i18n';
import { mark } from '../lib/mark';
import { rememberStore } from '../lib/store-choice';
import type { Basket, PickupOrder } from '../lib/types';
import { useAction, useLoad } from '../lib/use-load';

const STATUS: Record<PickupOrder['status'], { label: string; pill: string }> = {
  placed: { label: mark('Waiting for the store'), pill: 'warn' },
  ready: { label: mark('Ready to pick up'), pill: 'ok' },
  collected: { label: mark('Picked up'), pill: 'grey' },
  declined: { label: mark('Declined'), pill: 'bad' },
  cancelled: { label: mark('Cancelled'), pill: 'grey' },
};
const isOpen = (o: PickupOrder) => o.status === 'placed' || o.status === 'ready';
const DAY = 86_400_000;

/**
 * Roadmap "Pre-order and pickup": the client's orders above their purchases. Open ones, and one
 * the store declined in the last day, so the reason is seen. Nothing shows when there are none.
 */
export function PickupOrders() {
  const router = useRouter();
  const state = useLoad(() => get<{ orders: PickupOrder[] }>('/client/pickup-orders'));
  const act = useAction();
  const [asking, setAsking] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const list = (state.data?.orders ?? []).filter(
    (o) =>
      isOpen(o) || (o.status === 'declined' && now - Date.parse(o.answeredAt ?? o.createdAt) < DAY),
  );
  if (!list.length) return null;

  const pay = (o: PickupOrder) =>
    act.run(async () => {
      await post<{ basket: Basket }>(`/client/pickup-orders/${o.id}/basket`, {});
      rememberStore(o.store.id);
      router.push(`/app/basket?store=${o.store.id}`);
    });
  const cancel = (o: PickupOrder) =>
    act.run(async () => {
      await post(`/client/pickup-orders/${o.id}/cancel`, {});
      setAsking(null);
      await state.reload();
    });

  return (
    <section className="stack" data-testid="pickup-orders">
      <h2>{t('Orders for pickup')}</h2>
      <ErrorNote error={act.error} />
      {list.map((o) => (
        <div className="card stack" key={o.id} data-testid="pickup-order">
          <div className="row between">
            <strong>{o.store.name}</strong>
            <span className={`pill ${STATUS[o.status].pill}`}>{t(STATUS[o.status].label)}</span>
          </div>
          <div>
            {new Date(o.pickupAt).toLocaleString(intl(), {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
              timeZone: 'Asia/Seoul',
            })}
          </div>
          <div className="muted small">
            {o.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')}
          </div>
          {o.declineReason ? <div className="notice error">{o.declineReason}</div> : null}
          <div className="row between">
            <span className="muted small">{t('Total')}</span>
            <strong>{won(o.total)}</strong>
          </div>
          {!isOpen(o) ? null : asking === o.id ? (
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="danger"
                disabled={act.busy}
                onClick={() => void cancel(o)}
                data-testid="pickup-cancel-yes"
              >
                {t('Yes, cancel it')}
              </button>
              <button type="button" className="ghost" onClick={() => setAsking(null)}>
                {t('Keep it')}
              </button>
            </div>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className={o.status === 'ready' ? '' : 'ghost'}
                style={{ flex: 1 }}
                disabled={act.busy}
                onClick={() => void pay(o)}
                data-testid="pickup-pay"
              >
                {t('I am at the store, pay')}
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => setAsking(o.id)}
                data-testid="pickup-cancel"
              >
                {t('Cancel')}
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
