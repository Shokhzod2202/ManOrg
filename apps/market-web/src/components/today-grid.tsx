'use client';
import Link from 'next/link';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { get } from '../lib/api';
import { count, seoulDate, shortDate, won } from '../lib/format';
import { countKey, intl, mark, t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';
import { Icon } from './icons';
import { useCountUp } from './sales-report';
import type { StockStatus } from './stock-status';

/**
 * Decided 2026-12-11 (owner): a distributor's Today opens on four small tiles in a 2 by 2 grid
 * (going out today, orders this week, stock, sales), each with a small animated chart. A tap opens
 * a tile across the full width with its details; another tap closes it. One open at a time.
 */

interface Delivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  status: string;
  lines: unknown[];
}
interface Order {
  id: string;
  contractor: { name: string };
  deliveryDate: string;
  status: string;
  lines: unknown[];
}
interface Valued {
  id: string | null;
  deliveryDate: string;
  status: string;
  totalValue?: number | null;
  contractor: { id: string; name: string };
}
/** Charged deliveries, as in money (F-001): completed, confirmed or with a correction asked. */
const VALUED = new Set(['completed', 'confirmed', 'change_requested']);
interface Summary {
  totals: { outstanding: number };
}

type TileId = 'out' | 'orders' | 'stock' | 'sales';

const STATUS: Record<string, [string, 'grey' | 'warn' | 'ok' | 'bad']> = {
  not_started: [mark('Not delivered yet'), 'grey'],
  draft: [mark('Being delivered'), 'warn'],
  completed: [mark('To approve'), 'warn'],
  confirmed: [mark('Confirmed'), 'ok'],
  change_requested: [mark('Change asked'), 'bad'],
};

/** Money short enough for half a phone: ₩1.1M, ₩1,109만. The full sum is in the open tile. */
function shortWon(n: number) {
  return `₩${new Intl.NumberFormat(intl(), { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`;
}

const ORDER: TileId[] = ['out', 'orders', 'stock', 'sales'];

/**
 * A tile face in the grid; its details open in a panel under the tile's row (across the full
 * width), so the 2 by 2 grid itself never changes shape.
 */
function Tile({
  id,
  open,
  onToggle,
  icon,
  title,
  figure,
  sub,
  chart,
  children,
}: {
  id: TileId;
  open: boolean;
  onToggle: (id: TileId) => void;
  icon: Parameters<typeof Icon>[0]['name'];
  title: string;
  figure: ReactNode;
  sub: ReactNode;
  chart: ReactNode;
  children: ReactNode;
}) {
  const i = ORDER.indexOf(id);
  const row = Math.floor(i / 2);
  return (
    <>
      <section
        className={`tg-tile${open ? ' open' : ''}`}
        style={{ order: i * 10 }}
        data-testid={`today-${id}`}
      >
        <button
          type="button"
          className="tg-face"
          aria-expanded={open}
          aria-controls={`tg-panel-${id}`}
          onClick={() => onToggle(id)}
        >
          <span className="tg-head">
            <span className="tg-icon">
              <Icon name={icon} size={16} />
            </span>
            <span className="tg-title">{title}</span>
            <span className="tg-chev" aria-hidden="true">
              <Icon name="down" size={14} />
            </span>
          </span>
          <span className="tg-figure">{figure}</span>
          <span className="tg-sub">{sub}</span>
          <span className="tg-chart">{chart}</span>
        </button>
      </section>
      {open ? (
        <section
          id={`tg-panel-${id}`}
          className={`tg-panel tg-panel-${i % 2 ? 'right' : 'left'}`}
          style={{ '--o': row * 20 + 15 } as CSSProperties}
          aria-label={title}
          data-testid={`today-${id}-panel`}
        >
          {children}
        </section>
      ) : null}
    </>
  );
}

function Num({ value, money }: { value: number; money?: boolean }) {
  const n = useCountUp(value);
  return <>{money ? shortWon(n) : n.toLocaleString()}</>;
}

/** A ring that draws itself to the share done. */
function Ring({ done, total }: { done: number; total: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const share = total ? done / total : 0;
  return (
    <svg className="tg-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r={r} className="tg-ring-bg" />
      <circle
        cx="18"
        cy="18"
        r={r}
        className="tg-ring-fg"
        style={{ '--c': c, '--to': c * (1 - share) } as CSSProperties}
      />
    </svg>
  );
}

/** Bars that rise one after another; `lit` is highlighted. Each bar names its value. */
function MiniBars({
  values,
  labels,
  lit,
  format,
  big,
}: {
  values: number[];
  labels: string[];
  lit?: number;
  format: (n: number) => string;
  big?: boolean;
}) {
  const max = Math.max(1, ...values);
  return (
    <span
      className={`tg-bars${big ? ' big' : ''}`}
      role="img"
      aria-label={labels.map((l, i) => `${l} ${format(values[i]!)}`).join(', ')}
    >
      <span className="tg-bars-stage">
        {values.map((v, i) => (
          <span
            key={i}
            className={`tg-bar${i === lit ? ' lit' : ''}${v ? '' : ' zero'}`}
            style={{ '--h': `${Math.max(v ? 6 : 0, (v / max) * 100)}%`, '--i': i } as CSSProperties}
            title={`${labels[i]} · ${format(v)}`}
          >
            {big && v ? <span className="tg-bar-val">{format(v)}</span> : null}
          </span>
        ))}
      </span>
      {big ? (
        <span className="tg-bars-labels">
          {labels.map((l, i) => (
            <span key={i} className={i === lit ? 'lit' : ''}>
              {l}
            </span>
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** One bar split into labelled parts (status colours always come with their names). */
function Split({ parts }: { parts: { label: string; n: number; tone: string }[] }) {
  const total = parts.reduce((s, p) => s + p.n, 0);
  return (
    <span className="tg-split" aria-hidden="true">
      {total
        ? parts
            .filter((p) => p.n)
            .map((p, i) => (
              <span
                key={p.label}
                className={`tg-seg ${p.tone}`}
                style={{ '--w': `${(p.n / total) * 100}%`, '--i': i } as CSSProperties}
              />
            ))
        : null}
    </span>
  );
}

function Legend({ parts }: { parts: { label: string; n: number; tone: string; href?: string }[] }) {
  return (
    <div className="tg-legend">
      {parts.map((p) => {
        const body = (
          <>
            <i className={`tg-dot ${p.tone}`} />
            <span className="grow">{p.label}</span>
            <b>{p.n.toLocaleString()}</b>
          </>
        );
        return p.href ? (
          <Link key={p.label} href={p.href} className="tg-legend-row">
            {body}
            <Icon name="right" size={16} />
          </Link>
        ) : (
          <div key={p.label} className="tg-legend-row">
            {body}
          </div>
        );
      })}
    </div>
  );
}

function wait(s: { data?: unknown; error?: unknown }) {
  return s.data ? null : s.error ? '—' : '…';
}

const weekday = (iso: string) =>
  new Intl.DateTimeFormat(intl(), { weekday: 'narrow', timeZone: 'UTC' }).format(
    new Date(`${iso}T00:00:00Z`),
  );

export function SellerToday() {
  const [open, setOpen] = useState<TileId | null>(null);
  const toggle = (id: TileId) => setOpen(open === id ? null : id);
  const today = seoulDate();
  const week = Array.from({ length: 7 }, (_, i) => seoulDate(i));
  const past = Array.from({ length: 7 }, (_, i) => seoulDate(i - 6));

  const deliveries = useLoad(() =>
    get<{ items: Delivery[] }>(`/deliveries?from=${today}&to=${today}`),
  );
  const orders = useLoad(() => get<{ items: Order[] }>(`/orders?from=${today}&to=${seoulDate(7)}`));
  const stock = useLoad(() => get<StockStatus>('/market/stock/status'));
  const expiring = useLoad(() => get<{ items: unknown[] }>('/market/stock/expiring?days=3'));
  const sales = useLoad(() =>
    get<{ items: Valued[] }>(`/deliveries?from=${seoulDate(-13)}&to=${today}`),
  );
  const money = useLoad(() => get<Summary>('/finance/summary'));

  // Going out today
  const outItems = deliveries.data?.items ?? [];
  const outDone = outItems.filter((d) => d.status === 'completed' || d.status === 'confirmed');

  // Orders this week, by delivery day
  const placed = (orders.data?.items ?? []).filter((o) => o.status === 'placed');
  const perDay = week.map((d) => placed.filter((o) => o.deliveryDate === d).length);

  // Stock
  const sum = stock.data?.summary;
  const okCount = sum ? Math.max(0, sum.inStock - sum.low) : 0;
  const stockParts = sum
    ? [
        { label: t('In stock'), n: okCount, tone: 'ok', href: '/app/inventory' },
        { label: t('Running out'), n: sum.low, tone: 'warn', href: '/app/inventory' },
        { label: t('Out of stock'), n: sum.out, tone: 'bad', href: '/app/inventory' },
      ]
    : [];
  const worth = sum ? (sum.valueAtCost ?? 0) || (sum.valueAtPrice ?? 0) : 0;
  const worthAtShelf = Boolean(sum && !sum.valueAtCost && sum.valueAtPrice);

  // Sales: what was delivered (charged) in the last 7 days, against the 7 before
  const valued = (sales.data?.items ?? [])
    .filter((x) => x.id && VALUED.has(x.status))
    .map((x) => ({ ...x, value: x.totalValue ?? 0, day: x.deliveryDate.slice(0, 10) }));
  const byDay = (d: string) => valued.filter((x) => x.day === d).reduce((s, x) => s + x.value, 0);
  const salesDays = past.map(byDay);
  const salesNow = salesDays.reduce((s, n) => s + n, 0);
  const before = valued.filter((x) => x.day < past[0]!).reduce((s, x) => s + x.value, 0);
  const change = before ? Math.round(((salesNow - before) / before) * 100) : null;
  const byStore = new Map<string, number>();
  for (const x of valued)
    if (x.day >= past[0]!)
      byStore.set(x.contractor.name, (byStore.get(x.contractor.name) ?? 0) + x.value);
  const topStores = [...byStore].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const topMax = Math.max(1, ...topStores.map(([, v]) => v));

  return (
    <div className="tg-grid">
      <Tile
        id="out"
        open={open === 'out'}
        onToggle={toggle}
        icon="truck"
        title={t('Going out today')}
        figure={wait(deliveries) ?? <Num value={outItems.length} />}
        sub={
          deliveries.data
            ? outItems.length
              ? t('{done} of {n} delivered', { done: outDone.length, n: outItems.length })
              : t('No deliveries today.')
            : ''
        }
        chart={<Ring done={outDone.length} total={outItems.length} />}
      >
        {outItems.length ? (
          <div className="list" style={{ padding: 0 }}>
            {outItems.map((x) => {
              const [label, tone] = STATUS[x.status] ?? [x.status, 'grey'];
              return (
                <Link
                  key={`${x.provider.id}${x.contractor.id}`}
                  href="/app/orders"
                  className="list-row"
                >
                  <span className="grow">
                    <b>{x.contractor.name}</b>
                    <span className="muted small">{count(x.lines.length, 'item')}</span>
                  </span>
                  <span className={`pill ${tone}`}>{t(label)}</span>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="empty">{t('No deliveries today.')}</div>
        )}
      </Tile>

      <Tile
        id="orders"
        open={open === 'orders'}
        onToggle={toggle}
        icon="orders"
        title={t('Orders this week')}
        figure={wait(orders) ?? <Num value={placed.length} />}
        sub={orders.data ? t('next 7 days') : ''}
        chart={<MiniBars values={perDay} labels={week.map(weekday)} lit={0} format={String} />}
      >
        <MiniBars values={perDay} labels={week.map(weekday)} lit={0} format={String} big />
        {placed.length ? (
          <div className="list" style={{ padding: 0 }}>
            {placed.slice(0, 6).map((o) => (
              <Link key={o.id} href="/app/orders" className="list-row">
                <span className="grow">
                  <b>{o.contractor.name}</b>
                  <span className="muted small">
                    {`${shortDate(o.deliveryDate)} · ${count(o.lines.length, 'item')}`}
                  </span>
                </span>
                <Icon name="right" size={20} />
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty">{t('No orders for the next 7 days.')}</div>
        )}
      </Tile>

      <Tile
        id="stock"
        open={open === 'stock'}
        onToggle={toggle}
        icon="stock"
        title={t('Stock')}
        figure={wait(stock) ?? <Num value={worth} money />}
        sub={
          sum
            ? worthAtShelf
              ? t('at shelf prices')
              : t(countKey(sum.inStock, 'item in stock'), { n: sum.inStock.toLocaleString() })
            : ''
        }
        chart={<Split parts={stockParts} />}
      >
        {sum ? (
          <>
            <div className="tg-big-money">
              {won(worth)}
              <span className="muted small">
                {worthAtShelf ? t('at shelf prices') : t('at bought prices')}
              </span>
            </div>
            <Legend
              parts={[
                ...stockParts,
                {
                  label: t('Expiring in 3 days'),
                  n: expiring.data?.items.length ?? 0,
                  tone: 'warn',
                  href: '/app/inventory',
                },
              ]}
            />
            {sum.uncostedUnits && !worthAtShelf ? (
              <p className="muted small" style={{ margin: 0 }}>
                {t('{n} units without a bought price are left out.', {
                  n: sum.uncostedUnits.toLocaleString(),
                })}
              </p>
            ) : null}
            <Link href="/app/inventory">{t('Warehouse')} →</Link>
          </>
        ) : null}
      </Tile>

      <Tile
        id="sales"
        open={open === 'sales'}
        onToggle={toggle}
        icon="chart"
        title={t('Sales')}
        figure={wait(sales) ?? <Num value={salesNow} money />}
        sub={
          sales.data ? (
            <>
              {t('last 7 days')}
              {change !== null ? (
                <span className={`tg-delta ${change >= 0 ? 'up' : 'down'}`}>
                  {change >= 0 ? '▲' : '▼'} {Math.abs(change)}%
                </span>
              ) : null}
            </>
          ) : (
            ''
          )
        }
        chart={<MiniBars values={salesDays} labels={past.map(weekday)} lit={6} format={won} />}
      >
        <div className="tg-big-money">
          {won(salesNow)}
          <span className="muted small">
            {change === null
              ? t('delivered in the last 7 days')
              : t('{change} against the 7 days before', {
                  change: `${change >= 0 ? '+' : ''}${change}%`,
                })}
          </span>
        </div>
        <MiniBars values={salesDays} labels={past.map(weekday)} lit={6} format={shortWon} big />
        {topStores.length ? (
          <div className="stack" style={{ gap: 8 }}>
            <b className="small">{t('Top stores')}</b>
            {topStores.map(([name, v], i) => (
              <div key={name} className="tg-hbar" style={{ '--i': i } as CSSProperties}>
                <span className="tg-hbar-head">
                  <span>{name}</span>
                  <b>{won(v)}</b>
                </span>
                <span className="tg-hbar-track">
                  <span style={{ '--w': `${(v / topMax) * 100}%` } as CSSProperties} />
                </span>
              </div>
            ))}
          </div>
        ) : null}
        <div className="tg-legend-row">
          <span className="grow">{t('Stores owe you')}</span>
          <b>{money.data ? won(money.data.totals.outstanding) : (wait(money) ?? '')}</b>
        </div>
        <Link href="/app/orders">{t('Orders and money')} →</Link>
      </Tile>
    </div>
  );
}
