'use client';
import { type CSSProperties, useState } from 'react';
import { get } from '../lib/api';
import { won } from '../lib/format';
import { useHabit } from '../lib/habits';
import { intl, mark, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { Loaded, PageHead } from './ui';

interface Trend {
  id: string;
  name: string;
  total: number;
  units: number;
  previousTotal: number;
  change: number | null;
  lastOn: string | null;
}
interface Trends {
  days: number;
  total: number;
  units: number;
  previousTotal: number;
  change: number | null;
  byDate: { date: string; total: number }[];
  stores: Trend[];
  products: Trend[];
}
type Days = '7' | '30' | '90';
type Order = 'most' | 'fell';
const DAYS: [Days, string][] = [
  ['7', mark('7 days')],
  ['30', mark('30 days')],
  ['90', mark('90 days')],
];
const ORDERS: [Order, string][] = [
  ['most', mark('Most sold')],
  ['fell', mark('Fell most')],
];
type Only = { kind: 'store' | 'product'; id: string; name: string };

const short = (iso: string) =>
  new Intl.DateTimeFormat(intl(), { day: 'numeric', month: 'short' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

/** Days as they are; longer ranges as weeks, the last one ending today. */
function barsOf(byDate: Trends['byDate']) {
  if (byDate.length <= 31) return byDate.map((d) => ({ from: d.date, total: d.total }));
  const out: { from: string; total: number }[] = [];
  for (let end = byDate.length; end > 0; end -= 7) {
    const week = byDate.slice(Math.max(0, end - 7), end);
    out.unshift({ from: week[0]!.date, total: week.reduce((n, d) => n + d.total, 0) });
  }
  return out;
}

function Change({ now, before, change }: { now: number; before: number; change: number | null }) {
  if (change === null) return now > 0 ? <span className="pill">{t('New')}</span> : null;
  return (
    <span
      className={`pill ${change < 0 ? 'bad' : 'ok'}`}
      style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
      title={won(before)}
    >
      {change === 0 ? '= 0%' : `${change > 0 ? '▲' : '▼'} ${Math.abs(change)}%`}
    </span>
  );
}

/**
 * Decided 2026-12-30: a distributor sees which stores and products grow or fall, against the same
 * number of days before. Tapping a store shows its products; tapping a product shows its stores.
 */
export function DeliveryTrends() {
  const [days, setDays, daysLearned] = useHabit<Days>(
    'trends.days',
    '30',
    DAYS.map(([d]) => d),
  );
  const [order, setOrder, orderLearned] = useHabit<Order>(
    'trends.order',
    'most',
    ORDERS.map(([o]) => o),
  );
  const [only, setOnly] = useState<Only | null>(null);
  const query = `days=${days}${only ? `&${only.kind}Id=${only.id}` : ''}`;
  const state = useLoad(() => get<Trends>(`/market/delivery-trends?${query}`), [query]);
  const chips = <T extends string>(
    label: string,
    list: [T, string][],
    on: T,
    pick: (v: T) => void,
  ) => (
    <div className="chips" role="group" aria-label={label}>
      {list.map(([v, l]) => (
        <button
          key={v}
          type="button"
          className={`chip-btn${on === v ? ' on' : ''}`}
          aria-pressed={on === v}
          onClick={() => pick(v)}
          data-testid={`trend-${v}`}
        >
          {t(l)}
        </button>
      ))}
    </div>
  );
  return (
    <div className="stack" data-testid="delivery-trends">
      <PageHead
        title={t('Sales reports')}
        sub={t('What you delivered, against the same number of days before.')}
      />
      {chips(t('Dates'), DAYS, days, setDays)}
      {daysLearned || orderLearned ? (
        <span className="muted small" data-testid="smart-default-note">
          {t('✨ Opened on what you usually pick. Change it any time.')}
        </span>
      ) : null}
      {only ? (
        <div className="row">
          <span className="pill ok" data-testid="trend-only">
            {t('Only {name}', { name: only.name })}
          </span>
          <button type="button" className="link" onClick={() => setOnly(null)}>
            {only.kind === 'store' ? t('All stores') : t('All products')}
          </button>
        </div>
      ) : null}
      <Loaded
        state={state}
        isEmpty={(d) => !d.stores.length}
        empty={t('Nothing was delivered in these days or the days before them.')}
      >
        {(d) => {
          const bars = barsOf(d.byDate);
          const max = Math.max(1, ...bars.map((b) => b.total));
          return (
            <div className="stack">
              <section className="card stack" data-testid="trend-summary">
                <div className="sales-hero">
                  <div>
                    <div className="sales-total">{won(d.total)}</div>
                    <div className="muted small">
                      {t('{amount} in the {days} days before', {
                        amount: won(d.previousTotal),
                        days: d.days,
                      })}
                    </div>
                  </div>
                  <Change now={d.total} before={d.previousTotal} change={d.change} />
                </div>
                <div
                  className="rep-cols"
                  role="img"
                  aria-label={bars
                    .filter((b) => b.total > 0)
                    .map((b) => `${short(b.from)} ${won(b.total)}`)
                    .join(', ')}
                  style={{ '--n': bars.length, '--gap': '3px' } as CSSProperties}
                >
                  {bars.map((b, i) => (
                    <div
                      key={b.from}
                      className="rep-col"
                      title={`${short(b.from)} · ${won(b.total)}`}
                    >
                      <div className="rep-bar-wrap">
                        <div
                          className={`rep-bar${b.total ? '' : ' zero'}`}
                          style={{ height: `${(b.total / max) * 100}%` }}
                        />
                      </div>
                      <span className="rep-tick">
                        {bars.length <= 7 ||
                        (bars.length - 1 - i) % (bars.length > 20 ? 7 : 4) === 0
                          ? String(Number(b.from.slice(8)))
                          : ''}
                      </span>
                    </div>
                  ))}
                </div>
                {d.days > 31 ? (
                  <span className="muted small">{t('One bar is a week.')}</span>
                ) : null}
              </section>
              {chips(t('Sort'), ORDERS, order, setOrder)}
              {only?.kind !== 'store' ? (
                <Rows
                  title={t('Stores')}
                  rows={d.stores}
                  order={order}
                  testId="trend-stores"
                  onPick={
                    only ? undefined : (r) => setOnly({ kind: 'store', id: r.id, name: r.name })
                  }
                />
              ) : null}
              {only?.kind !== 'product' ? (
                <Rows
                  title={t('Products')}
                  rows={d.products}
                  order={order}
                  testId="trend-products"
                  onPick={
                    only ? undefined : (r) => setOnly({ kind: 'product', id: r.id, name: r.name })
                  }
                />
              ) : null}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}

function Rows({
  title,
  rows,
  order,
  testId,
  onPick,
}: {
  title: string;
  rows: Trend[];
  order: Order;
  testId: string;
  onPick?: (r: Trend) => void;
}) {
  const [all, setAll] = useState(false);
  const sorted =
    order === 'fell'
      ? // By money, not percent: a small store that halved matters less than a big one that slipped.
        [...rows].sort((a, b) => a.total - a.previousTotal - (b.total - b.previousTotal))
      : rows;
  const shown = all ? sorted : sorted.slice(0, 10);
  return (
    <section className="card stack" data-testid={testId}>
      <h3 className="sales-sub">{title}</h3>
      {shown.map((r) => (
        <button
          key={r.id}
          type="button"
          className="rep-prod"
          disabled={!onPick}
          onClick={() => onPick?.(r)}
        >
          <span className="rep-prod-head">
            <span>{r.name}</span>
            <b>{won(r.total)}</b>
          </span>
          <span className="rep-prod-head">
            <span className="muted small">
              {[
                r.units
                  ? t('{n} pcs', { n: r.units.toLocaleString() })
                  : r.lastOn
                    ? t('last on {date}', { date: short(r.lastOn) })
                    : null,
                r.previousTotal ? t('before: {amount}', { amount: won(r.previousTotal) }) : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <Change now={r.total} before={r.previousTotal} change={r.change} />
          </span>
        </button>
      ))}
      {sorted.length > shown.length ? (
        <button type="button" className="link" onClick={() => setAll(true)}>
          {t('Show all {n}', { n: sorted.length })}
        </button>
      ) : null}
    </section>
  );
}
