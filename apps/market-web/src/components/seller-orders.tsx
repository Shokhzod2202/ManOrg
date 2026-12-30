'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorNote, Loaded, PageHead } from './ui';
import { get, post } from '../lib/api';
import { seoulDate, shortDate, won } from '../lib/format';
import { CorrectionsWaiting } from './delivery-changes';
import { ChangeHistory, ChangesWaiting } from './order-changes';
import { delivered, type Order, stage } from './order-process';

import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

const addDays = (iso: string, n: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Monday of the week holding `iso`. */
function monday(iso: string): string {
  const wd = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return addDays(iso, wd === 0 ? -6 : 1 - wd);
}

/**
 * Decided 2026-12-10 (owner): a distributor's work list. New orders (not yet processed) sit at the
 * very top with Process, then open orders being processed, then what is waiting on stores, and at
 * the bottom the week's order history by store, moved with a week shifter.
 */
export function SellerOrders({ embedded = false }: { embedded?: boolean }) {
  const router = useRouter();
  const today = seoulDate();
  // Every order not yet delivered, whatever its day, so nothing new is ever off screen.
  const open = useLoad(() =>
    get<{ items: Order[] }>(`/orders?from=${addDays(today, -21)}&to=${addDays(today, 41)}`),
  );
  const [week, setWeek] = useState(monday(today));
  const history = useLoad(
    () => get<{ items: Order[] }>(`/orders?from=${week}&to=${addDays(week, 6)}`),
    [week],
  );
  const [bump, setBump] = useState(0);
  const changed = () => {
    setBump((n) => n + 1);
    void open.reload();
    void history.reload();
  };
  const act = useAction();
  const process = (o: Order) =>
    act.run(async () => {
      await post(`/orders/${o.id}/process`);
      router.push(`/app/orders/${o.id}`);
    });

  const waiting = (open.data?.items ?? []).filter((o) => o.status === 'placed' && !delivered(o));
  const fresh = waiting.filter((o) => !o.processingAt);
  const working = waiting.filter((o) => o.processingAt);
  const byStore = useMemo(() => {
    const done = (history.data?.items ?? []).filter(
      (o) => o.status === 'cancelled' || delivered(o),
    );
    const m = new Map<string, Order[]>();
    for (const o of done) m.set(o.contractor.name, [...(m.get(o.contractor.name) ?? []), o]);
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [history.data]);
  const thisWeek = week === monday(today);

  return (
    <div className="stack">
      {/* Decided 2026-12-15 (owner): the same list sits on Today, under the four cards. */}
      {embedded ? (
        <div className="row between" data-testid="today-seller-orders">
          <h2 style={{ margin: 0 }}>{t('Orders')}</h2>
          <Link href="/app/orders/automation" className="small" data-testid="oa-open">
            {t('Order automation')}
          </Link>
        </div>
      ) : (
        <PageHead
          title={t('Orders')}
          actions={
            <>
              <Link href="/app/route" className="small" data-testid="route-open">
                {t('Delivery route')}
              </Link>
              <Link href="/app/orders/automation" className="small" data-testid="oa-open">
                {t('Order automation')}
              </Link>
            </>
          }
        />
      )}
      <ErrorNote error={act.error} />

      <section className="card stack" data-testid="new-orders">
        <div className="row between">
          <h2 style={{ margin: 0 }}>{t('New orders')}</h2>
          {fresh.length ? <span className="pill warn">{fresh.length}</span> : null}
        </div>
        <Loaded state={open}>
          {() =>
            fresh.length ? (
              <div className="list">
                {fresh.map((o) => (
                  <div key={o.id} className="list-row order-row" data-testid="new-order">
                    <span className="grow">
                      <b>{o.contractor.name}</b>
                      <span className="muted small">
                        {t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
                        {' · '}
                        {o.lines.length === 1
                          ? t('1 product')
                          : t('{n} products', { n: o.lines.length })}
                        {o.value ? ` · ${won(o.value.amount)}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="small-btn"
                      disabled={act.busy}
                      onClick={() => void process(o)}
                      data-testid="process-order"
                    >
                      {t('Process')}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>
                {t('No new orders. New ones appear here first.')}
              </p>
            )
          }
        </Loaded>
      </section>

      {working.length ? (
        <section className="card stack" data-testid="open-orders">
          <h2 style={{ margin: 0 }}>{t('Open orders')}</h2>
          <div className="list">
            {working.map((o) => {
              const [label, tone] = stage(o);
              return (
                <Link
                  key={o.id}
                  href={`/app/orders/${o.id}`}
                  className="list-row order-row"
                  data-testid="open-order"
                >
                  <span className="grow">
                    <b>{o.contractor.name}</b>
                    <span className="muted small">
                      {t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
                      {o.expectedTime ? ` · ${o.expectedTime}` : ''}
                      {o.driver ? ` · ${o.driver.name}` : ''}
                    </span>
                  </span>
                  {o.openChangeRequestIds?.length ? (
                    <span className="pill warn">{t('Change waiting')}</span>
                  ) : null}
                  <span className={`pill ${tone}`}>{label}</span>
                  <span aria-hidden>›</span>
                </Link>
              );
            })}
          </div>
        </section>
      ) : null}

      {/* On Today these two already sit at the top of the page. */}
      {embedded ? null : (
        <>
          <CorrectionsWaiting key={`c${bump}`} onChanged={changed} />
          <ChangesWaiting key={`w${bump}`} seller onChanged={changed} />
        </>
      )}

      <section className="card stack" data-testid="order-history">
        <h2 style={{ margin: 0 }}>{t('Order history')}</h2>
        <div className="week-shift" role="group" aria-label={t('Week')}>
          <button
            type="button"
            className="ghost small-btn"
            aria-label={t('Previous week')}
            onClick={() => setWeek(addDays(week, -7))}
          >
            ‹
          </button>
          <span className="week-label" data-testid="week-label">
            {thisWeek ? t('This week') : `${shortDate(week)} – ${shortDate(addDays(week, 6))}`}
          </span>
          <button
            type="button"
            className="ghost small-btn"
            aria-label={t('Next week')}
            onClick={() => setWeek(addDays(week, 7))}
          >
            ›
          </button>
        </div>
        {!thisWeek ? (
          <button type="button" className="ghost small-btn" onClick={() => setWeek(monday(today))}>
            {t('Back to this week')}
          </button>
        ) : null}
        <Loaded state={history}>
          {() =>
            byStore.length ? (
              <div className="stack">
                {byStore.map(([store, list]) => (
                  <details key={store} className="history-store">
                    <summary>
                      <b>{store}</b>
                      <span className="muted small">
                        {' '}
                        · {list.length === 1 ? t('1 order') : t('{n} orders', { n: list.length })}
                        {' · '}
                        {won(list.reduce((n, o) => n + (o.value?.amount ?? 0), 0))}
                      </span>
                    </summary>
                    <div className="list">
                      {list.map((o) => {
                        const [label, tone] = stage(o);
                        return (
                          <Link
                            key={o.id}
                            href={`/app/orders/${o.id}`}
                            className="list-row order-row"
                          >
                            <span className="grow">
                              {shortDate(o.deliveryDate)}
                              <span className="muted small">
                                {o.lines.length === 1
                                  ? t('1 product')
                                  : t('{n} products', { n: o.lines.length })}
                                {o.value ? ` · ${won(o.value.amount)}` : ''}
                              </span>
                            </span>
                            <span className={`pill ${tone}`}>{label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  </details>
                ))}
              </div>
            ) : (
              <p className="muted small" style={{ margin: 0 }}>
                {t('No delivered orders in this week.')}
              </p>
            )
          }
        </Loaded>
      </section>
      <ChangeHistory key={`h${bump}`} seller onChanged={changed} />
    </div>
  );
}
