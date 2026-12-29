'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useSession } from '../../lib/session';
import { MyPunchCard } from './punch-card';
import { formatDate, formatMinutes, formatTime, type Schemas } from '../../lib/api';
import { useApi } from '../../lib/use-api';
import { OrdersBoard } from '../orders/board';
import { Empty, ErrorBox, Flag, Loading, PageHead } from '../ui';
import { StoreAppLink } from '../store-app-link';
import { flagText, t } from '../../lib/i18n';

type Today = Schemas['TodayDashboard'];
interface DeliveryRow {
  id: string;
  contractor: { id: string; name: string };
  status: string;
  windowStart: string | null;
  windowEnd: string | null;
}
interface TaskRow {
  id: string;
  title: string;
  type: string;
  dueDate: string | null;
}
interface TotalRow {
  productId: string;
  name: string;
  quantity: number;
}

const STATUS: Record<string, string> = {
  not_started: 'Not started',
  draft: 'Draft',
  completed: 'Waiting for store',
  confirmed: 'Confirmed',
  change_requested: 'Change requested',
};

/** DSH-1: everything an admin needs today on one screen, refreshed every 30 seconds. */
export function AdminToday() {
  // Decided 2026-11-29: contractor admins use this for their staff, without the selling parts.
  const { membership, provider } = useSession();
  const { data, error, loading, reload } = useApi<Today>('/dashboard/today', 30_000);
  // Decided 2026-11-28: tapping "On shift now" shows who, since when and for how long.
  const [showShift, setShowShift] = useState(false);
  if (loading && !data) return <Loading />;
  if (!data) return <ErrorBox error={error} onRetry={reload} />;
  const w = data.waiting;
  const waiting = [
    { n: w.applications ?? 0, label: 'Applications', href: '/app/people' },
    { n: w.punchChangeRequests ?? 0, label: 'Punch change requests', href: '/app/shifts' },
    ...(provider
      ? [
          { n: w.orderChangeRequests ?? 0, label: 'Order changes', href: '/app/orders' },
          {
            n: w.deliveryChangeRequests ?? 0,
            label: 'Delivery changes',
            // Decided 2026-11-29: opens the delivery waiting for an answer, on its own day.
            href: '/app/deliveries?changes=1',
          },
        ]
      : []),
    // Decided 2026-12-06: a store has no ingredient orders; they are bakery production.
    ...(provider
      ? [
          {
            n: w.ingredientOrders ?? 0,
            label: 'Ingredient orders',
            href: '/app/ingredient-orders',
            // Decided 2026-12-03: a red mark with how many wait to be bought.
            alert: w.ingredientOrdersToBuy ?? 0,
          },
        ]
      : []),
  ];
  const deliveries = data.deliveriesToday as unknown as DeliveryRow[];
  const tasks = (data.tasks.due ?? []) as unknown as TaskRow[];
  const output = data.outputTotals as unknown as TotalRow[];

  return (
    <div className="page wide">
      <PageHead title={t('Today')} sub={formatDate(data.today)} />
      <ErrorBox error={error} onRetry={reload} />
      {membership?.worksShifts ? <MyPunchCard /> : null}
      {!provider && membership ? <StoreAppCard orgId={membership.organization.id} /> : null}
      <div className="kpis">
        <button
          type="button"
          className={showShift ? 'kpi on' : 'kpi'}
          aria-expanded={showShift}
          aria-controls="on-shift-now"
          onClick={() => setShowShift(!showShift)}
        >
          <b>{data.onShift.length}</b>
          <span>{t('On shift now')}</span>
        </button>
        {waiting.map((k) => (
          <Link
            key={k.href}
            className={'alert' in k && k.alert ? 'kpi kpi-alert' : 'kpi'}
            href={k.href}
          >
            {'alert' in k && k.alert ? (
              <span
                className="kpi-mark"
                data-testid="kpi-mark"
                aria-label={t('{n} to buy', { n: k.alert })}
              >
                {k.alert}
              </span>
            ) : null}
            <b>{k.n}</b>
            <span>{t(k.label)}</span>
          </Link>
        ))}
      </div>
      {showShift ? (
        <section className="card" id="on-shift-now" data-testid="on-shift-now">
          <div className="row between">
            <h2>{t('On shift now')}</h2>
            <button
              type="button"
              className="btn ghost small-btn"
              onClick={() => setShowShift(false)}
              aria-label={t('Close the list')}
            >
              ✕
            </button>
          </div>
          <OnShiftTable rows={data.onShift} today={data.today} />
          <Link className="small" href="/app/shifts">
            {t('Open Shifts')}
          </Link>
        </section>
      ) : null}
      {provider ? (
        <section className="stack">
          <h2 className="center">{t('Orders due next')}</h2>
          <OrdersBoard />
        </section>
      ) : null}
      <div className="grid2">
        <section className="card">
          <h2>{t('On shift')}</h2>
          <OnShiftTable rows={data.onShift} today={data.today} />
          {data.flags.length ? (
            <div className="stack">
              <b>{t('Needs a look')}</b>
              {data.flags.map((f) => (
                <div key={f.employee?.id} className="row wrap">
                  <b>{f.employee?.name}</b>
                  {f.flags?.map((x) => (
                    <Flag key={x.code}>{flagText(x)}</Flag>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </section>
        {provider ? (
          <section className="card">
            <h2>{t('Deliveries today')}</h2>
            {deliveries.length ? (
              <table className="t cards">
                <thead>
                  <tr>
                    <th>{t('Store')}</th>
                    <th>{t('Time')}</th>
                    <th>{t('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td data-label={t('Store')}>
                        <Link href={`/app/deliveries?contractor=${d.contractor.id}`}>
                          <b>{d.contractor.name}</b>
                        </Link>
                      </td>
                      <td data-label={t('Time')}>
                        {d.windowStart
                          ? `${formatTime(d.windowStart)}–${formatTime(d.windowEnd)}`
                          : '—'}
                      </td>
                      <td data-label={t('Status')}>
                        <span
                          className={
                            d.status === 'confirmed'
                              ? 'pill ok'
                              : d.status === 'change_requested'
                                ? 'pill warn'
                                : 'pill'
                          }
                        >
                          {t(STATUS[d.status] ?? d.status)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty>{t('No deliveries started today.')}</Empty>
            )}
          </section>
        ) : null}
        <section className="card">
          <h2>{t('Tasks due')}</h2>
          <span className="muted small">
            {t('{n} done in the last 24 hours', { n: data.tasks.doneLast24h ?? 0 })}
          </span>
          {tasks.length ? (
            tasks.map((t) => (
              <Link key={t.id} href="/app/tasks" className="row between">
                <span>{t.title}</span>
                <span className="muted small">{t.dueDate ? formatDate(t.dueDate) : ''}</span>
              </Link>
            ))
          ) : (
            <Empty>{t('No open tasks due.')}</Empty>
          )}
        </section>
        {provider ? (
          <section className="card">
            <h2>{t('Output today')}</h2>
            {output.length ? (
              <table className="t">
                <tbody>
                  {output.map((o) => (
                    <tr key={o.productId}>
                      <td>{o.name}</td>
                      <td style={{ textAlign: 'right' }}>
                        <b>{o.quantity}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <Empty>{t('No output logged yet today.')}</Empty>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}

/**
 * Decided 2026-12-06: a store's stock, distributors and expenses live in the store app, with the
 * same sign-in. This card on a store's Today opens it in the same organization.
 */
export function StoreAppCard({ orgId }: { orgId: string }) {
  return (
    <section className="card stack" data-testid="store-app-card">
      <h2>{t('Stock, distributors and expenses')}</h2>
      <p className="muted">{t('These live in Haydar Store, with the same sign-in.')}</p>
      <StoreAppLink className="btn" orgId={orgId}>
        {t('Open Haydar Store')}
      </StoreAppLink>
    </section>
  );
}

/** The organization's local date of an instant (Asia/Seoul by default), as YYYY-MM-DD. */
const localDay = (iso: string, timeZone = 'Asia/Seoul') =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));

/** Who is on shift now: status, when they started (with the day if not today) and time worked. */
function OnShiftTable({ rows, today }: { rows: Today['onShift']; today: string }) {
  if (!rows.length) return <Empty>{t('Nobody is on shift.')}</Empty>;
  return (
    <table className="t cards">
      <thead>
        <tr>
          <th>{t('Name')}</th>
          <th>{t('Status')}</th>
          <th>{t('Since')}</th>
          <th>{t('Worked')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => {
          const day = p.startedAt ? localDay(p.startedAt) : today;
          return (
            <tr key={p.employee?.id}>
              <td data-label={t('Name')}>
                <b>{p.employee?.name}</b>
                {p.employee?.title ? (
                  <span className="muted small"> · {p.employee.title}</span>
                ) : null}
              </td>
              <td data-label={t('Status')}>
                <span className={p.status === 'working' ? 'pill ok' : 'pill warn'}>
                  {p.status === 'working' ? t('Working') : t('Paused')}
                </span>
              </td>
              <td data-label={t('Since')}>
                {day !== today ? `${formatDate(day)} ` : ''}
                {formatTime(p.startedAt)}
              </td>
              <td data-label={t('Worked')}>{formatMinutes(p.workedMinutes ?? 0)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
