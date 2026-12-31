'use client';
import Link from 'next/link';
import { type CSSProperties, useEffect, useState } from 'react';
import { AiPrompt } from '../../../components/ai-prompt';
import { SALES_PROMPT } from '../../../lib/ai-prompts';
import { Loaded, PageHead } from '../../../components/ui';
import { get } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { intl, mark, t } from '../../../lib/i18n';
import { useLoad } from '../../../lib/use-load';
import { useHabit } from '../../../lib/habits';
import { useSession } from '../../../lib/session';
import { DeliveryTrends } from '../../../components/delivery-trends';

type By = 'day' | 'hour' | 'month' | 'product';
interface Sum {
  total: number;
  units: number;
  profit: number;
}
interface Row extends Sum {
  key: string;
  label: string;
  share?: number;
  /** Profit as a percent of the sales whose bought price is known. */
  margin?: number | null;
  productId?: string;
}
interface Breakdown extends Sum {
  by: By;
  from: string;
  to: string;
  productId: string | null;
  unpricedUnits: number;
  uncostedUnits: number;
  costedTotal: number;
  timeUnknown?: Sum;
  rows: Row[];
}

const VIEWS: [By, string][] = [
  ['day', mark('By day')],
  ['hour', mark('By hour')],
  ['month', mark('By month')],
  ['product', mark('By product')],
];
/** Decided 2026-12-30: which products make money, and what stands on the shelf. */
type Order = 'sales' | 'profit' | 'margin' | 'slow';
const ORDERS: [Order, string][] = [
  ['sales', mark('Most sales')],
  ['profit', mark('Most profit')],
  ['margin', mark('Lowest margin')],
  ['slow', mark('Slow sellers')],
];
type Preset = '7' | '30' | 'month' | '12m' | 'custom';
type Range = Exclude<Preset, 'custom'>;
const BYS: readonly By[] = ['day', 'hour', 'month', 'product'];
const RANGES: readonly Range[] = ['7', '30', 'month', '12m'];
const PRESETS: [Preset, string][] = [
  ['7', mark('7 days')],
  ['30', mark('30 days')],
  ['month', mark('This month')],
  ['12m', mark('12 months')],
  ['custom', mark('Dates')],
];

function rangeOf(p: Preset): { from: string; to: string } {
  const to = seoulDate();
  if (p === '7') return { from: seoulDate(-6), to };
  if (p === 'month') return { from: `${to.slice(0, 8)}01`, to };
  if (p === '12m') {
    const d = new Date(`${to.slice(0, 8)}01T00:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() - 11);
    return { from: d.toISOString().slice(0, 10), to };
  }
  return { from: seoulDate(-29), to };
}

function label(by: By, key: string): string {
  if (by === 'day')
    return new Intl.DateTimeFormat(intl(), {
      day: 'numeric',
      month: 'short',
      weekday: 'short',
    }).format(new Date(`${key}T00:00:00Z`));
  if (by === 'month')
    return new Intl.DateTimeFormat(intl(), { month: 'short', year: 'numeric' }).format(
      new Date(`${key}-01T00:00:00Z`),
    );
  if (by === 'hour') return `${key}:00`;
  return key;
}

/** Short labels under the columns. */
function tick(by: By, key: string, i: number, n: number): string {
  if (by === 'hour') return i % 3 === 0 ? key : '';
  if (by === 'month')
    return new Intl.DateTimeFormat(intl(), { month: 'short' }).format(
      new Date(`${key}-01T00:00:00Z`),
    );
  if (n > 62) {
    // Long ranges: the 1st of every other month, by name.
    const m = Number(key.slice(5, 7));
    return key.endsWith('-01') && m % 2 === 1
      ? new Intl.DateTimeFormat(intl(), { month: 'short' }).format(new Date(`${key}T00:00:00Z`))
      : '';
  }
  // Counted back from the newest day, so today always has its number.
  const every = n <= 10 ? 1 : n <= 31 ? 5 : 10;
  return (n - 1 - i) % every === 0 ? String(Number(key.slice(8))) : '';
}

/**
 * Decided 2026-12-10 (owner): sales by hour, by day, by month and by product, over any range, for
 * one product or all. Sales brought in from the POS count on the day and hour they happened.
 */
function SalesReports() {
  // Decided 2026-12-10 (owner): smart defaults open on the view and dates this person usually picks.
  const [by, setBy, byLearned] = useHabit<By>('reports.view', 'day', BYS);
  const [usualRange, setRange, rangeLearned] = useHabit<Range>('reports.range', '30', RANGES);
  const [order, setOrder, orderLearned] = useHabit<Order>(
    'reports.order',
    'sales',
    ORDERS.map(([o]) => o),
  );
  const [customOn, setCustomOn] = useState(false);
  const preset: Preset = customOn ? 'custom' : usualRange;
  const setPreset = (p: Preset, record = true) => {
    setCustomOn(p === 'custom');
    if (p !== 'custom') setRange(p, record);
  };
  const [custom, setCustom] = useState(() => rangeOf('30'));
  const [product, setProduct] = useState<{ id: string; name: string } | null>(null);
  // Decided 2026-12-11 (owner): a day tapped on Today opens here with ?by=hour&from=&to=; a
  // link is not a pick, so it is not learned.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const v = p.get('by');
    if (v && (BYS as readonly string[]).includes(v)) setBy(v as By, false);
    const from = p.get('from');
    const to = p.get('to');
    const day = /^\d{4}-\d{2}-\d{2}$/;
    if (from && to && day.test(from) && day.test(to) && from <= to) {
      setCustom({ from, to });
      setCustomOn(true);
    }
    // Once, on opening.
  }, []);
  const range = preset === 'custom' ? custom : rangeOf(preset);
  const query = new URLSearchParams({ by, from: range.from, to: range.to });
  if (product) query.set('productId', product.id);
  const state = useLoad(
    () => get<Breakdown>(`/market/sales/breakdown?${query.toString()}`),
    [query.toString()],
  );

  const slow = by === 'product' && !product && order === 'slow';

  const pickView = (v: By) => {
    setBy(v);
    // Smart default: months need more than a month to compare.
    if (v === 'month' && (preset === '7' || preset === '30' || preset === 'month'))
      setPreset('12m', false);
    if (v !== 'month' && preset === '12m') setPreset('30', false);
  };

  return (
    <div className="stack">
      <PageHead
        title={t('Sales reports')}
        sub={t(
          'What sold, when, in money and units. Sales brought in from the POS count on the day and hour they happened.',
        )}
      />
      {/* Decided 2026-12-30: a kiosk or POS that cannot connect gives a file instead. */}
      <Link href="/app/reports/import" className="card list-row" data-testid="rep-import">
        <span className="grow">
          <b>{t('Bring in a sales file')}</b>
          <span className="muted small pos-note">
            {t('From a kiosk or POS that cannot connect')}
          </span>
        </span>
        <span aria-hidden>›</span>
      </Link>
      <AiPrompt
        title={t('Let your AI assistant bring in sales from your POS')}
        intro={t(
          'Copy this prompt, then give your assistant the sales export from your POS back office.',
        )}
        prompt={SALES_PROMPT}
        testId="ai-sales"
      />
      <div className="seg" role="tablist" aria-label={t('Report')}>
        {VIEWS.map(([v, l]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={by === v}
            className={by === v ? 'on' : ''}
            onClick={() => pickView(v)}
            data-testid={`rep-${v}`}
          >
            {t(l)}
          </button>
        ))}
      </div>
      {by === 'product' && !product ? (
        <div className="chips" role="group" aria-label={t('Sort')} data-testid="rep-order">
          {ORDERS.map(([o, l]) => (
            <button
              key={o}
              type="button"
              className={`chip-btn${order === o ? ' on' : ''}`}
              aria-pressed={order === o}
              onClick={() => setOrder(o)}
              data-testid={`rep-order-${o}`}
            >
              {t(l)}
            </button>
          ))}
        </div>
      ) : null}
      {slow ? null : (
        <div className="chips" role="group" aria-label={t('Dates')}>
          {PRESETS.map(([p, l]) => (
            <button
              key={p}
              type="button"
              className={`chip-btn${preset === p ? ' on' : ''}`}
              aria-pressed={preset === p}
              onClick={() => {
                if (p === 'custom') setCustom(range);
                setPreset(p);
              }}
            >
              {t(l)}
            </button>
          ))}
        </div>
      )}
      {byLearned || rangeLearned || (by === 'product' && orderLearned) ? (
        <span className="muted small" data-testid="smart-default-note">
          {t('✨ Opened on what you usually pick. Change it any time.')}
        </span>
      ) : null}
      {preset === 'custom' && !slow ? (
        <div className="row">
          <label style={{ flex: 1 }}>
            {t('From')}
            <input
              type="date"
              value={custom.from}
              max={custom.to}
              onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))}
            />
          </label>
          <label style={{ flex: 1 }}>
            {t('To')}
            <input
              type="date"
              value={custom.to}
              min={custom.from}
              max={seoulDate()}
              onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))}
            />
          </label>
        </div>
      ) : null}
      {product ? (
        <div className="row">
          <span className="pill ok" data-testid="rep-product">
            {t('Only {name}', { name: product.name })}
          </span>
          <button type="button" className="link" onClick={() => setProduct(null)}>
            {t('All products')}
          </button>
        </div>
      ) : null}
      {slow ? (
        <SlowSellers />
      ) : (
        <Loaded
          state={state}
          isEmpty={(r) => r.units === 0}
          empty={t(
            'No sales in these dates. Sales recorded with Sold on Scan, or brought in from the POS, show here.',
          )}
        >
          {(r) => (
            <ReportBody
              r={r}
              order={order}
              onProduct={(row) => {
                setProduct({ id: row.key, name: row.label });
                setBy('day');
              }}
            />
          )}
        </Loaded>
      )}
    </div>
  );
}

/**
 * Decided 2026-12-30: a distributor sells by delivery, so its reports open on what it delivered to
 * stores. What it sold on the spot, recorded with Sold, is one tap away.
 */
export default function Reports() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const [spot, setSpot] = useState(false);
  if (!seller) return <SalesReports />;
  return (
    <div className="stack">
      <div className="seg" role="tablist" aria-label={t('Report')}>
        {[false, true].map((v) => (
          <button
            key={String(v)}
            type="button"
            role="tab"
            aria-selected={spot === v}
            className={spot === v ? 'on' : ''}
            onClick={() => setSpot(v)}
            data-testid={v ? 'rep-spot' : 'rep-delivered'}
          >
            {v ? t('Sold on the spot') : t('Delivered to stores')}
          </button>
        ))}
      </div>
      {spot ? <SalesReports /> : <DeliveryTrends />}
    </div>
  );
}

/** A product with no known margin goes after the ones that have it. */
function ordered(rows: Row[], order: Order): Row[] {
  if (order === 'profit') return [...rows].sort((a, b) => b.profit - a.profit);
  if (order === 'margin')
    return [...rows].sort((a, b) => (a.margin ?? Infinity) - (b.margin ?? Infinity) || 0);
  return rows;
}

interface Slow {
  days: number;
  newDays: number;
  value: number;
  uncosted: number;
  items: {
    productId: string;
    name: string;
    onHand: number;
    sold: number;
    lastSoldOn: string | null;
    daysLeft: number | null;
    value: number | null;
  }[];
}

/**
 * Decided 2026-12-30: what stands on the shelf and hardly sells, most money first. Nothing changes
 * from here; the person marks it down, returns it or stops selling it.
 */
function SlowSellers() {
  const state = useLoad(() => get<Slow>('/market/sales/slow'), []);
  return (
    <Loaded
      state={state}
      isEmpty={(s) => !s.items.length}
      empty={t('Nothing is slow. Items show here when the shelf would last more than 90 days.')}
    >
      {(s) => (
        <div className="stack">
          <section className="card stack" data-testid="slow-summary">
            <div className="sales-total">{won(s.value)}</div>
            <div className="muted small">
              {t('paid for {n} items that hardly sell', { n: s.items.length })}
            </div>
          </section>
          <section className="card stack" data-testid="slow-items">
            {s.items.map((i) => (
              <div key={i.productId} className="rep-slow">
                <span className="rep-prod-head">
                  <b>{i.name}</b>
                  <b>{i.value === null ? '—' : won(i.value)}</b>
                </span>
                <span className="muted small">
                  {[
                    t('{n} left', { n: i.onHand.toLocaleString() }),
                    i.sold
                      ? t('{n} sold in {days} days', { n: i.sold, days: s.days })
                      : t('none sold in {days} days', { days: s.days }),
                    i.lastSoldOn && !i.sold
                      ? t('last sold {date}', { date: label('day', i.lastSoldOn) })
                      : null,
                    i.daysLeft === null
                      ? null
                      : t('lasts about {n} days', { n: i.daysLeft.toLocaleString() }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            ))}
          </section>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'At this pace the shelf lasts more than {days} days. Items first stocked in the last {n} days are left out. A price cut, or asking the supplier to take some back, can free the money.',
              { days: s.days, n: s.newDays },
            )}
            {s.uncosted
              ? ` ${t('Not in the money, with no bought price: {n}.', { n: s.uncosted })}`
              : ''}
          </p>
        </div>
      )}
    </Loaded>
  );
}

function ReportBody({
  r,
  order,
  onProduct,
}: {
  r: Breakdown;
  order: Order;
  onProduct: (row: Row) => void;
}) {
  const rows = r.by === 'product' ? ordered(r.rows, order) : r.rows;
  const best = rows.reduce<Row | null>((b, x) => (!b || x.total > b.total ? x : b), null);
  const withSales = rows.filter((x) => x.units > 0).length;
  const average = r.by === 'product' || withSales === 0 ? null : Math.round(r.total / withSales);
  return (
    <div className="stack">
      <section className="card stack" data-testid="rep-summary">
        <div className="row between">
          <div>
            <div className="sales-total">{won(r.total)}</div>
            <div className="muted small">
              {t('{n} sold', { n: r.units.toLocaleString() })}
              {r.costedTotal > 0 ? ` · ${t('profit {amount}', { amount: won(r.profit) })}` : ''}
            </div>
          </div>
        </div>
        {best && best.total > 0 && withSales > 1 && r.by !== 'product' ? (
          <p className="muted small" style={{ margin: 0 }}>
            {t('Best: {label}, {amount}.', {
              label: label(r.by, best.key),
              amount: won(best.total),
            })}{' '}
            {average !== null
              ? t('Average {amount} when anything sold.', { amount: won(average) })
              : null}
          </p>
        ) : null}
      </section>
      {r.by === 'product' ? (
        <section className="card stack" data-testid="rep-products">
          {rows.map((p) => (
            <button
              key={p.key}
              type="button"
              className="rep-prod"
              onClick={() => onProduct(p)}
              aria-label={t('{name}: see by day', { name: p.label })}
            >
              <span className="rep-prod-head">
                <span>
                  {p.label} <span className="muted small">· {p.units.toLocaleString()}</span>
                </span>
                <b>{won(p.total)}</b>
              </span>
              <span className="mbar-track">
                <span
                  className="mbar-fill"
                  style={{ '--w': `${p.share ?? 0}%`, '--d': '0ms' } as CSSProperties}
                />
              </span>
              <span className="muted small">
                {t('{pct}% of sales', { pct: p.share ?? 0 })}
                {p.margin == null ? (
                  ` · ${t('no bought price')}`
                ) : (
                  <>
                    {` · ${t('profit {amount}', { amount: won(p.profit) })} · `}
                    <b className={p.margin < 0 ? 'rep-loss' : undefined} data-testid="rep-margin">
                      {t('{pct}% margin', { pct: p.margin })}
                    </b>
                  </>
                )}
              </span>
            </button>
          ))}
        </section>
      ) : (
        <>
          <Columns r={r} />
          {r.by === 'hour' && r.timeUnknown && r.timeUnknown.units > 0 ? (
            <p className="muted small" data-testid="rep-time-unknown">
              {t('{amount} ({n} sold) has only a day, no time, so it is not in the hours above.', {
                amount: won(r.timeUnknown.total),
                n: r.timeUnknown.units.toLocaleString(),
              })}
            </p>
          ) : null}
          <section className="card">
            <table className="rep-table">
              <thead>
                <tr>
                  <th scope="col">
                    {r.by === 'hour' ? t('Hour') : r.by === 'month' ? t('Month') : t('Day')}
                  </th>
                  <th scope="col">{t('Sold')}</th>
                  <th scope="col">{t('Sales')}</th>
                  <th scope="col">{t('Profit')}</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((x) => x.units > 0)
                  .map((x) => (
                    <tr key={x.key}>
                      <td>{label(r.by, x.key)}</td>
                      <td>{x.units.toLocaleString()}</td>
                      <td>{won(x.total)}</td>
                      <td>{x.profit ? won(x.profit) : '—'}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      {r.unpricedUnits > 0 ? (
        <p className="muted small">
          {t('{n} sold items have no price, so they are not in the money.', {
            n: r.unpricedUnits,
          })}
        </p>
      ) : null}
      {r.uncostedUnits > 0 ? (
        <p className="muted small">
          {t('{n} sold items have no bought price, so they are not in the profit.', {
            n: r.uncostedUnits,
          })}
        </p>
      ) : null}
    </div>
  );
}

/** Columns for days, hours or months, always fitting the width so the newest stay in view. */
function Columns({ r }: { r: Breakdown }) {
  const max = Math.max(1, ...r.rows.map((x) => x.total));
  const n = r.rows.length;
  return (
    <section className="card">
      <div
        className="rep-cols"
        role="img"
        aria-label={r.rows
          .filter((x) => x.total > 0)
          .map((x) => `${label(r.by, x.key)} ${won(x.total)}`)
          .join(', ')}
        data-testid="rep-chart"
        style={{ '--n': n, '--gap': n > 60 ? '0px' : n > 31 ? '1px' : '3px' } as CSSProperties}
      >
        {r.rows.map((x, i) => (
          <div key={x.key} className="rep-col" title={`${label(r.by, x.key)} · ${won(x.total)}`}>
            <div className="rep-bar-wrap">
              <div
                className={`rep-bar${x.total ? '' : ' zero'}`}
                style={{ height: `${(x.total / max) * 100}%` }}
              />
            </div>
            <span className="rep-tick">{tick(r.by, x.key, i, n)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
