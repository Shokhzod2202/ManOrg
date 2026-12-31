'use client';
import { useState } from 'react';
import { CallClient } from './client-phone';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { won } from '../lib/format';
import { intl, mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

interface PickupOrder {
  id: string;
  status: 'placed' | 'ready' | 'collected' | 'declined' | 'cancelled';
  pickupAt: string;
  note: string | null;
  total: number;
  declineReason: string | null;
  client: { userId: string; name: string };
  lines: { id: string; name: string; quantity: number }[];
}
const STATUS: Record<PickupOrder['status'], [string, string]> = {
  placed: [mark('New'), 'warn'],
  ready: [mark('Ready'), 'ok'],
  collected: [mark('Handed over'), 'grey'],
  declined: [mark('Declined'), 'bad'],
  cancelled: [mark('Cancelled by the client'), 'grey'],
};

/**
 * Roadmap "Pre-order and pickup": what clients ordered ahead, earliest pickup first. Ready tells
 * the client to come; Handed over closes it. The client pays in HayPay or at the till, as always.
 */
export function PickupOrders({ admin, onChange }: { admin: boolean; onChange: () => void }) {
  const [filter, setFilter] = useState<'open' | 'done'>('open');
  const state = useLoad(
    () =>
      get<{ enabled: boolean; orders: PickupOrder[] }>(`/checkout/pickup-orders?filter=${filter}`),
    [filter],
  );
  const act = useAction();
  const [declining, setDeclining] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    if (!(await act.run(fn))) return;
    setDeclining(null);
    setWhy('');
    await state.reload();
    onChange();
  };
  const answer = (o: PickupOrder, status: 'ready' | 'collected' | 'declined') =>
    run(() =>
      post(`/checkout/pickup-orders/${o.id}/answer`, {
        status,
        ...(status === 'declined' ? { reason: why.trim() } : {}),
      }),
    );

  return (
    <div className="stack" data-testid="pickup-orders">
      <Loaded state={state}>
        {(d) => (
          <>
            <div className="card">
              <label className="switch-row">
                <span>
                  {t('Take orders for pickup')}
                  <span className="muted small co-switch-sub">
                    {d.enabled
                      ? t(
                          'On: clients order what is on your Menu, in New products and in App prices, and pay when they pick it up.',
                        )
                      : t('Off: clients cannot order ahead.')}
                  </span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={d.enabled}
                  disabled={!admin || act.busy}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    void run(() => put('/checkout/pickup-orders/switch', { enabled }));
                  }}
                  data-testid="pickup-switch"
                />
              </label>
              {admin ? null : (
                <span className="muted small">{t('An admin turns this on or off.')}</span>
              )}
            </div>
            <div className="seg" role="tablist">
              {(['open', 'done'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={filter === id ? 'on' : ''}
                  onClick={() => setFilter(id)}
                  data-testid={`pickup-${id}`}
                >
                  {id === 'open' ? t('To prepare') : t('Done')}
                </button>
              ))}
            </div>
            <ErrorNote error={act.error} />
            {d.orders.length ? null : (
              <div className="empty">
                {filter === 'open' ? t('No orders for pickup now.') : t('Nothing here yet.')}
              </div>
            )}
            {d.orders.map((o) => (
              <div className="card stack" key={o.id} data-testid="pickup-order">
                <div className="row between">
                  <b className="pickup-time">
                    {new Date(o.pickupAt).toLocaleString(intl(), {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'Asia/Seoul',
                    })}
                  </b>
                  <span className={`pill ${STATUS[o.status][1]}`}>{t(STATUS[o.status][0])}</span>
                </div>
                <div>
                  {o.client.name} <CallClient userId={o.client.userId} />
                </div>
                <ul className="pickup-lines">
                  {o.lines.map((l) => (
                    <li key={l.id}>
                      <span>{l.name}</span>
                      <b>× {l.quantity}</b>
                    </li>
                  ))}
                </ul>
                {o.note ? <div className="notice">“{o.note}”</div> : null}
                {o.declineReason ? <span className="muted small">“{o.declineReason}”</span> : null}
                <div className="row between">
                  <span className="muted small">{t('To pay at pickup')}</span>
                  <b>{won(o.total)}</b>
                </div>
                {o.status !== 'placed' && o.status !== 'ready' ? null : declining === o.id ? (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void answer(o, 'declined');
                    }}
                  >
                    <input
                      value={why}
                      maxLength={300}
                      autoFocus
                      placeholder={t('Why not? The client sees this.')}
                      onChange={(e) => setWhy(e.target.value)}
                      data-testid="pickup-reason"
                    />
                    <div className="row">
                      <button type="submit" disabled={act.busy || !why.trim()}>
                        {t('Decline')}
                      </button>
                      <button type="button" className="ghost" onClick={() => setDeclining(null)}>
                        {t('Back')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      disabled={act.busy}
                      onClick={() => void answer(o, o.status === 'placed' ? 'ready' : 'collected')}
                      data-testid="pickup-next"
                    >
                      {o.status === 'placed' ? t('Ready') : t('Handed over')}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setDeclining(o.id);
                        setWhy('');
                      }}
                      data-testid="pickup-decline"
                    >
                      {t('Decline')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}
