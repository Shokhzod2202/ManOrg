'use client';
import { type ReactNode, useState } from 'react';
import { StockLine, StockLineHead } from './stock-line';
import { inStockLine, won } from '../lib/format';
import { mark, t } from '../lib/i18n';

export type StockState = 'out' | 'low' | 'ok' | 'not_selling' | 'not_stocked' | 'stopped';
export type StockFilter =
  'all' | 'to_order' | 'low' | 'out' | 'expiring' | 'not_selling' | 'needs_count' | 'stopped';
export interface StatusItem {
  productId: string;
  name: string;
  productCode: string | null;
  onHand: number;
  state: StockState;
  soldLast: number;
  perDay: number;
  daysLeft: number | null;
  suggest: number;
  caseQuantity: number | null;
  suggestBoxes: number | null;
  expired: boolean;
  expiringSoon: boolean;
}
export interface StockStatus {
  cover: number;
  lowDays: number;
  salesDays: number;
  money: boolean;
  summary: {
    products: number;
    inStock: number;
    units: number;
    valueAtCost: number | null;
    valueAtPrice: number | null;
    uncostedUnits: number | null;
    unpricedUnits: number | null;
    out: number;
    low: number;
    notSelling: number;
    toOrder: number;
    expiring: number;
    expired: number;
    neverStocked: boolean;
  };
  items: StatusItem[];
}

/** Which rows a filter keeps. Needs count is on the stock row, not the pace status. */
export function keeps(f: StockFilter, s: StatusItem | undefined): boolean {
  if (f === 'all' || f === 'needs_count') return true;
  if (!s) return false;
  if (f === 'to_order') return s.suggest > 0;
  if (f === 'expiring') return s.expiringSoon || s.expired;
  return s.state === f;
}

/** A stock row under the current filter. Needs count ignores the pace tiles. */
export function rowMatchesFilter(
  filter: StockFilter,
  needsCount: boolean,
  status: StatusItem | undefined,
): boolean {
  if (filter === 'needs_count') return needsCount;
  return keeps(filter, status);
}

/**
 * Decided 2026-12-29 (owner): what the store stopped selling is out of every list but its own. It
 * still shows when searched for, and as expiring while some is on the shelf. An item just stopped
 * or started (`justChanged`) stays where it was tapped, so a slip can be undone in place.
 */
export function showsInList(
  filter: StockFilter,
  row: { stopped: boolean; needsCount: boolean; justChanged: boolean; searching: boolean },
  status: StatusItem | undefined,
): boolean {
  if (row.justChanged) return true;
  if (filter === 'stopped') return row.stopped;
  if (row.stopped && filter === 'all') return row.searching;
  if (row.stopped && filter !== 'expiring') return false;
  return rowMatchesFilter(filter, row.needsCount, status);
}

/** One line under an item's name: how fast it goes and how long it lasts. */
export function paceLine(s: StatusItem | undefined, salesDays: number): string | null {
  if (!s) return null;
  if (s.state === 'not_selling') return t('not sold in {n} days', { n: salesDays });
  if (s.perDay <= 0) return null;
  const pace = t('sells {n} a day', { n: s.perDay.toLocaleString() });
  if (s.state === 'out') return pace;
  const left = s.daysLeft ?? 0;
  return `${pace} · ${left === 1 ? t('about 1 day left') : t('about {n} days left', { n: left })}`;
}

const TILES: [StockFilter, string, string][] = [
  ['to_order', mark('To order'), 'var(--green)'],
  ['low', mark('Running out'), 'var(--warn-ink)'],
  ['out', mark('Out of stock'), 'var(--red)'],
  ['expiring', mark('Expiring'), 'var(--warn-ink)'],
  ['not_selling', mark('Not selling'), 'var(--muted)'],
];

/**
 * Decided 2026-12-10 (owner: "How can I know about status of my stock? How much worth products do
 * I have? Which items are running out?"): the top of the Stock tab. What the stock is worth, and
 * tiles that show what needs doing; each tile filters the list below.
 */
export function StockOverview({
  s,
  filter,
  onFilter,
  onCount,
  onStockIn,
}: {
  s: StockStatus;
  filter: StockFilter;
  onFilter: (f: StockFilter) => void;
  onCount: () => void;
  onStockIn: () => void;
}) {
  const sum = s.summary;
  const counts: Record<StockFilter, number> = {
    all: sum.products,
    to_order: sum.toOrder,
    low: sum.low,
    out: sum.out,
    expiring: sum.expiring,
    not_selling: sum.notSelling,
    needs_count: 0,
    stopped: 0,
  };
  return (
    <section className="card stack stock-overview" data-testid="stock-overview">
      {sum.neverStocked ? (
        <div className="stock-start" data-testid="stock-start">
          <b>{t('Your stock starts at 0')}</b>
          <span className="small">
            {t(
              'Nothing was stocked in or counted yet, so the numbers start from 0. A sale of more than you have stays at 0 and the item needs a count. Count what is on your shelves once; after that, deliveries you take in and sales keep it right.',
            )}
          </span>
          <div className="row">
            <button type="button" onClick={onCount}>
              {t('Count my shelves')}
            </button>
            <button type="button" className="ghost" onClick={onStockIn}>
              {t('Stock in')}
            </button>
          </div>
        </div>
      ) : null}
      <div>
        {sum.neverStocked ? null : s.money && sum.valueAtCost !== null ? (
          <>
            <div className="stock-worth-line">
              <span className="muted small">{t('Your stock is worth')}</span>
              <b className="stock-worth" data-testid="stock-worth">
                {won(sum.valueAtCost)}
              </b>
            </div>
            <div className="muted small">
              {t('{amount} at shelf prices', { amount: won(sum.valueAtPrice ?? 0) })} ·{' '}
              {inStockLine(sum.inStock, sum.units)}
            </div>
            {sum.uncostedUnits ? (
              <div className="muted small">
                {t('{n} units without a bought price are left out.', {
                  n: sum.uncostedUnits.toLocaleString(),
                })}
              </div>
            ) : null}
          </>
        ) : (
          <div className="muted">{inStockLine(sum.inStock, sum.units)}</div>
        )}
      </div>
      {/* Decided 2026-12-10 (owner): a short card, so the list below peeks out; the tiles look
          like buttons (arrow, hint) and a tap shows those items. */}
      <div className="muted small">{t('Tap one to see those items')}</div>
      <div className="stock-tiles" role="group" aria-label={t('Show')}>
        {TILES.map(([f, label, color]) => (
          <button
            key={f}
            type="button"
            className={`stock-tile${filter === f ? ' on' : ''}`}
            aria-pressed={filter === f}
            onClick={() => {
              onFilter(filter === f ? 'all' : f);
              requestAnimationFrame(() =>
                document
                  .getElementById('stock-results')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }),
              );
            }}
            data-testid={`tile-${f}`}
          >
            <b style={{ color: counts[f] ? color : 'var(--muted)' }}>{counts[f]}</b>
            <span>{t(label)}</span>
            <span className="stock-tile-go" aria-hidden="true">
              {filter === f ? '✕' : '›'}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

const COVERS: [number, string][] = [
  [7, mark('1 week')],
  [14, mark('2 weeks')],
  [28, mark('4 weeks')],
];

/**
 * What to order: enough of each item that is out or running out to last the chosen time, from how
 * fast it sold over the last weeks. The list can be shared with a supplier as text.
 */
export function ToOrder({
  s,
  items,
  cover,
  onCover,
  open,
  onToggle,
  onOrder,
  onPrepare,
  ordered,
  isStopped,
  onSelling,
  detail,
}: {
  s: StockStatus;
  items: StatusItem[];
  cover: number;
  onCover: (n: number) => void;
  open: string | null;
  onToggle: (id: string) => void;
  /** Decided 2026-12-26 (owner): each item can go on a truck from here. Store admins only. */
  onOrder?: (i: { productId: string; name: string }) => void;
  /** Decided 2026-12-30: the whole list as orders by supplier, to check. Store admins only. */
  onPrepare?: () => void;
  /** Items put on a truck or into an order while this page was open. */
  ordered: ReadonlySet<string>;
  /** Stopped selling from this list; it stays in place until the list is opened again. */
  isStopped: (productId: string) => boolean;
  /** Decided 2026-12-29 (owner): stop selling an item, or sell it again. Store admins only. */
  onSelling?: (productId: string, selling: boolean) => void;
  /** The opened item: its picture, lots and recent changes. */
  detail: (productId: string) => ReactNode;
}) {
  const [note, setNote] = useState<string | null>(null);
  const amount = (i: StatusItem) =>
    i.suggestBoxes
      ? t('{boxes} boxes ({n})', { boxes: i.suggestBoxes, n: i.suggestBoxes * i.caseQuantity! })
      : String(i.suggest);
  const share = async () => {
    const text = items
      .filter((i) => !isStopped(i.productId))
      .map((i) => `${i.name}: ${amount(i)}`)
      .join('\n');
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setNote(t('Copied.'));
      }
    } catch {
      /* closed the share sheet */
    }
  };
  return (
    <section className="card stack" data-testid="to-order">
      <div className="to-order-cover">
        <b>{t('Order enough for')}</b>
        <div className="chips" role="group" aria-label={t('Order enough for')}>
          {COVERS.map(([n, l]) => (
            <button
              key={n}
              type="button"
              className={`chip-btn${cover === n ? ' on' : ''}`}
              aria-pressed={cover === n}
              onClick={() => onCover(n)}
            >
              {t(l)}
            </button>
          ))}
        </div>
      </div>
      {items.length ? (
        <>
          {onPrepare ? (
            <button type="button" onClick={onPrepare} data-testid="prepare-orders">
              {t('Prepare the orders')}
            </button>
          ) : null}
          <div className="stock-lines">
            <StockLineHead number={t('To order')} truck={!!onOrder} selling={!!onSelling} />
            {items.map((i) => (
              <StockLine
                key={i.productId}
                testId={`order-${i.name}`}
                name={i.name}
                meta={[
                  i.onHand > 0 ? t('{n} left', { n: i.onHand }) : t('none left'),
                  i.perDay > 0 ? t('sells {n} a day', { n: i.perDay.toLocaleString() }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                number={
                  i.suggestBoxes ? (
                    <>
                      <b>{i.suggestBoxes * i.caseQuantity!}</b>
                      <span className="muted small">
                        {i.suggestBoxes === 1 ? t('1 box') : t('{n} boxes', { n: i.suggestBoxes })}
                      </span>
                    </>
                  ) : (
                    <b>{i.suggest}</b>
                  )
                }
                open={open === i.productId}
                onToggle={() => onToggle(i.productId)}
                onOrder={onOrder ? () => onOrder(i) : undefined}
                ordered={ordered.has(i.productId)}
                stopped={isStopped(i.productId)}
                onSelling={onSelling ? (on) => onSelling(i.productId, on) : undefined}
              >
                {detail(i.productId)}
              </StockLine>
            ))}
          </div>
          <div className="row">
            <button type="button" onClick={() => void share()}>
              {t('Share the list')}
            </button>
            {note ? <span className="muted small">{note}</span> : null}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'From how fast each item sold over the last {n} days, minus what is on the shelf. Check it before you order.',
              { n: s.salesDays },
            )}
          </p>
        </>
      ) : (
        <p className="muted" style={{ margin: 0 }}>
          {s.summary.neverStocked
            ? t('Nothing to suggest until sales are recorded.')
            : t('Nothing is running out. Items show here when fewer than {n} days are left.', {
                n: s.lowDays,
              })}
        </p>
      )}
    </section>
  );
}
