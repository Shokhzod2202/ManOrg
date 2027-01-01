'use client';
import { type PointerEvent, useDeferredValue, useRef, useState } from 'react';
import { AiPrompt } from '../../../../components/ai-prompt';
import { Icon } from '../../../../components/icons';
import { ShowMore, useParts } from '../../../../components/show-more';
import { Loaded, PageHead } from '../../../../components/ui';
import { STOCK_PROMPT } from '../../../../lib/ai-prompts';
import { get } from '../../../../lib/api';
import { dayMonth, won } from '../../../../lib/format';
import { useHabit } from '../../../../lib/habits';
import { t } from '../../../../lib/i18n';
import { mark } from '../../../../lib/mark';
import { matchesSearch } from '../../../../lib/search';
import { useSession } from '../../../../lib/session';
import {
  levelPoints,
  runOutDay,
  SOON,
  soonCount,
  STAT_ORDERS,
  type StatItem,
  statItems,
  type Statistics,
  type StatOrder,
  type StockHistory,
  totals,
} from '../../../../lib/stock-statistics';
import { useLoad } from '../../../../lib/use-load';

const RANGES = ['7', '30', '90'] as const;
type Range = (typeof RANGES)[number];
const RANGE_LABEL: Record<Range, string> = {
  '7': mark('7 days'),
  '30': mark('30 days'),
  '90': mark('90 days'),
};
type Product = { id: string; name: string };
const n = (x: number) => x.toLocaleString();
const signed = (x: number) => (x > 0 ? `+${n(x)}` : n(x));

/**
 * Owner, 2027-01-01: "Put a Stock Statistics button to see stock level numbers, prices, forecasts,
 * history". Numbers with a word each, no explanations. Money only for people who may see sales.
 */
export default function StockStatistics() {
  const { org } = useSession();
  const orgId = org?.organization.id;
  const state = useLoad(() => get<Statistics>('/market/stock/status'), [orgId]);
  const [product, setProduct] = useState<Product | null>(null);
  const top = useRef<HTMLDivElement>(null);

  return (
    <div className="stack">
      <PageHead title={t('Stock Statistics')} />
      <Loaded state={state} isEmpty={(s) => !s.items.length} empty={t('No products yet.')}>
        {(s) => (
          <>
            {s.money ? <Worth s={s} /> : null}
            <section className="card stat-grid" data-testid="stat-levels">
              <Figure label={t('Items in stock')} value={n(s.summary.inStock)} />
              <Figure label={t('Units')} value={n(s.summary.units)} />
              <Figure label={t('Running out')} value={n(s.summary.low)} />
              <Figure label={t('Out of stock')} value={n(s.summary.out)} />
              <Figure label={t('To order')} value={n(s.summary.toOrder)} />
              <Figure label={t('Not selling')} value={n(s.summary.notSelling)} />
            </section>
            <div ref={top} style={{ scrollMarginTop: 80 }} />
            <History product={product} onAll={() => setProduct(null)} />
            <Products
              s={s}
              onPick={(p) => {
                setProduct(p);
                top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
            />
          </>
        )}
      </Loaded>
      <AiPrompt
        title={t('Let your AI assistant count in your stock or plan what to order')}
        intro={t(
          'Copy this prompt, then give your assistant your shelf count, or just ask what to order.',
        )}
        prompt={STOCK_PROMPT}
        testId="ai-stock"
      />
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <b>{value}</b>
      <span className="muted small">{label}</span>
    </div>
  );
}

function Worth({ s }: { s: Statistics }) {
  const { valueAtCost, valueAtPrice, uncostedUnits, unpricedUnits } = s.summary;
  return (
    <section className="card" data-testid="stat-worth">
      <div className="stat-worth">
        <Figure label={t('At bought prices')} value={won(valueAtCost)} />
        <Figure label={t('At shelf prices')} value={won(valueAtPrice)} />
      </div>
      {uncostedUnits ? (
        <div className="stat-line">
          <span className="muted">{t('Units without a bought price')}</span>
          <b>{n(uncostedUnits)}</b>
        </div>
      ) : null}
      {unpricedUnits ? (
        <div className="stat-line">
          <span className="muted">{t('Units without a shelf price')}</span>
          <b>{n(unpricedUnits)}</b>
        </div>
      ) : null}
    </section>
  );
}

function History({ product, onAll }: { product: Product | null; onAll: () => void }) {
  const { org } = useSession();
  const [range, setRange, learned] = useHabit<Range>('stock.history', '30', RANGES);
  const q = new URLSearchParams({ days: range });
  if (product) q.set('productId', product.id);
  const state = useLoad(
    () => get<StockHistory>(`/market/stock/history?${q.toString()}`),
    [q.toString(), org?.organization.id],
  );
  return (
    <section className="card stack" data-testid="stat-history">
      <div className="row between">
        <h2 style={{ margin: 0 }} data-testid="stat-history-of">
          {product?.name ?? t('In stock by day')}
        </h2>
        {product ? (
          <button type="button" className="link" onClick={onAll} data-testid="stat-all">
            {t('All products')}
          </button>
        ) : null}
      </div>
      <div className="chips" role="group" aria-label={t('Dates')}>
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            className={`chip-btn${range === r ? ' on' : ''}`}
            aria-pressed={range === r}
            onClick={() => setRange(r)}
            data-testid={`stat-days-${r}`}
          >
            {t(RANGE_LABEL[r])}
          </button>
        ))}
      </div>
      {learned ? (
        <span className="muted small" data-testid="smart-default-note">
          {t('✨ Opened on what you usually pick. Change it any time.')}
        </span>
      ) : null}
      <Loaded state={state}>
        {(h) => <Level key={`${h.product?.id}-${h.days.length}`} h={h} />}
      </Loaded>
    </section>
  );
}

const W = 320;
const H = 120;

/** The level as a line; the day under the finger is read out above it. */
function Level({ h }: { h: StockHistory }) {
  const [at, setAt] = useState<number | null>(null);
  const i = at ?? h.days.length - 1;
  const d = h.days[i]!;
  const points = levelPoints(h.days, W, H);
  const line = points.map(([x, y]) => `${x},${y}`).join(' ');
  const sum = totals(h.days);
  const [x, y] = points[i]!;
  const pick = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const part = (e.clientX - box.left) / box.width;
    setAt(Math.min(h.days.length - 1, Math.max(0, Math.round(part * (h.days.length - 1)))));
  };
  return (
    <>
      <div className="stat-read" aria-live="polite" data-testid="stat-day">
        <b>{n(d.onHand)}</b>
        <span className="muted small">{dayMonth(d.date)}</span>
        {d.received ? (
          <span className="small">{t('Stocked in {n}', { n: n(d.received) })}</span>
        ) : null}
        {d.sold ? <span className="small">{t('{n} sold', { n: n(d.sold) })}</span> : null}
      </div>
      <div
        className="stat-chart"
        role="img"
        aria-label={t('In stock by day')}
        onPointerDown={pick}
        onPointerMove={pick}
        onPointerLeave={() => setAt(null)}
        data-testid="stat-chart"
      >
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <polygon className="stat-area" points={`0,${H} ${line} ${W},${H}`} />
          <polyline className="stat-level" points={line} />
        </svg>
        <span className="stat-at" style={{ left: `${(x / W) * 100}%` }} />
        <span
          className="stat-dot"
          style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` }}
        />
      </div>
      <div className="row between muted small">
        <span>{dayMonth(h.days[0]!.date)}</span>
        <span>{dayMonth(h.days[h.days.length - 1]!.date)}</span>
      </div>
      <div className="stat-grid">
        <Figure label={t('Stocked in')} value={n(sum.received)} />
        <Figure label={t('Sold')} value={n(sum.sold)} />
        <Figure label={t('Counts and write-offs')} value={signed(sum.other)} />
      </div>
      <details className="stat-table">
        <summary>{t('By day')}</summary>
        <table className="rep-table" data-testid="stat-table">
          <thead>
            <tr>
              <th scope="col">{t('Day')}</th>
              <th scope="col">{t('Stocked in')}</th>
              <th scope="col">{t('Sold')}</th>
              <th scope="col">{t('Other')}</th>
              <th scope="col">{t('In stock')}</th>
            </tr>
          </thead>
          <tbody>
            {[...h.days].reverse().map((r) => (
              <tr key={r.date}>
                <td>{dayMonth(r.date)}</td>
                <td>{r.received ? n(r.received) : ''}</td>
                <td>{r.sold ? n(r.sold) : ''}</td>
                <td>{r.other ? signed(r.other) : ''}</td>
                <td>{n(r.onHand)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

function Products({ s, onPick }: { s: Statistics; onPick: (p: Product) => void }) {
  const [order, setOrder] = useState<StatOrder>('first');
  const [within, setWithin] = useState<number | null>(null);
  const [text, setText] = useState('');
  const q = useDeferredValue(text);
  const all = statItems(s.items, order, within);
  const list = q.trim() ? all.filter((i) => matchesSearch(q, [i.name, i.productCode])) : all;
  const part = useParts(list.length, 30, `${q}|${order}|${within}`);
  return (
    <section className="card stack" data-testid="stat-products">
      <h2 style={{ margin: 0 }}>{t('Runs out within')}</h2>
      <div className="stat-soon" role="group" aria-label={t('Runs out within')}>
        {SOON.map(([d, label]) => (
          <button
            key={d}
            type="button"
            className={`stock-tile${within === d ? ' on' : ''}`}
            aria-pressed={within === d}
            onClick={() => {
              setWithin(within === d ? null : d);
              setOrder('first');
            }}
            data-testid={`stat-soon-${d}`}
          >
            <b>{n(soonCount(s.items, d))}</b>
            <span>{t(label)}</span>
            <span className="stock-tile-go" aria-hidden="true">
              {within === d ? '✕' : '›'}
            </span>
          </button>
        ))}
      </div>
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={t('Search by name or code')}
            aria-label={t('Search stock')}
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            data-testid="stat-search"
          />
        </span>
      </div>
      <div className="chips" role="group" aria-label={t('Sort')}>
        {STAT_ORDERS.filter(([o]) => s.money || o !== 'worth').map(([o, l]) => (
          <button
            key={o}
            type="button"
            className={`chip-btn${order === o ? ' on' : ''}`}
            aria-pressed={order === o}
            onClick={() => setOrder(o)}
            data-testid={`stat-order-${o}`}
          >
            {t(l)}
          </button>
        ))}
      </div>
      {list.length ? (
        <div>
          {list.slice(0, part.n).map((i) => (
            <ProductRow key={i.productId} i={i} s={s} onPick={onPick} />
          ))}
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {t('Nothing here.')}
        </p>
      )}
      <ShowMore n={part.n} total={list.length} more={part.more} />
    </section>
  );
}

function ProductRow({
  i,
  s,
  onPick,
}: {
  i: StatItem;
  s: Statistics;
  onPick: (p: Product) => void;
}) {
  const out = runOutDay(s.asOf, i);
  return (
    <button
      type="button"
      className="stat-row"
      onClick={() => onPick({ id: i.productId, name: i.name })}
      data-testid={`stat-${i.name}`}
    >
      <span className="stat-row-top">
        <b>{i.name}</b>
        <b>{t('{n} left', { n: n(i.onHand) })}</b>
      </span>
      <span className="stat-row-top muted small">
        <span>{i.perDay > 0 ? t('sells {n} a day', { n: n(i.perDay) }) : t('Not selling')}</span>
        {out ? (
          <span className={i.daysLeft! < s.lowDays ? 'stat-low' : undefined}>
            {t('runs out {date}', { date: dayMonth(out) })}
          </span>
        ) : i.onHand <= 0 ? (
          <span className="stat-low">{t('Out of stock')}</span>
        ) : null}
      </span>
      {s.money && (i.cost !== null || i.price !== null) ? (
        <span className="stat-row-top muted small">
          <span>
            {[
              i.cost === null ? null : t('bought {price}', { price: won(i.cost) }),
              i.price === null ? null : t('shelf {price}', { price: won(i.price) }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          {i.onHand > 0 ? <span>{won(i.valueAtCost ?? i.valueAtPrice)}</span> : null}
        </span>
      ) : null}
    </button>
  );
}
