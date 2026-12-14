'use client';
import { useState } from 'react';
import { Icon } from './icons';
import { RequestChange, type SentChange } from './order-changes';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { count } from '../lib/format';
import { dayLabel } from '../lib/suppliers';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

export interface PlacedOrder {
  id: string;
  provider: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  openChangeRequestIds?: string[];
}

/** A product the store has just picked, to add to the placed order. */
export interface NewLine {
  productId: string;
  productName: string;
  quantity: number;
}

/**
 * The store's order from this supplier for one delivery day, while it still stands. A cancelled
 * order, or one changed down to nothing (which the server cancels), does not count: that day is
 * free to order again (decided 2026-12-14, owner).
 */
export function usePlacedOrder(supplierId: string, date: string) {
  const state = useLoad(
    () =>
      date
        ? get<{ items: PlacedOrder[] }>(`/orders?from=${date}&to=${date}`)
        : Promise.resolve({ items: [] as PlacedOrder[] }),
    [date],
  );
  const order =
    state.data?.items.find(
      (o) =>
        o.provider.id === supplierId &&
        o.deliveryDate === date &&
        o.status === 'placed' &&
        o.lines.some((l) => l.quantity > 0),
    ) ?? null;
  return { order, reload: state.reload, loading: state.loading };
}

/**
 * The words to show once a change went to the supplier: done at once when the supplier accepts
 * changes automatically, otherwise waiting for it.
 */
export function sentNote(r: SentChange, supplierName: string): string {
  return r.items.length > 0 && r.items.every((i) => i.status === 'accepted')
    ? t('Your order is updated.')
    : t('Sent to {name}. They accept or reject each line, and you get a notice.', {
        name: supplierName,
      });
}

/**
 * Decided 2026-12-14 (owner): a store that already ordered for a day sees "Order is Already
 * Placed!" with that order's list, and Change the order and Add new products above and below the
 * list. Both go through the change request (ORD-3): the supplier accepts or rejects each line,
 * unless it accepts changes automatically.
 *
 * With `adding` (the products picked in the catalog), Add new products sends them as additions to
 * the order. Without, it calls `onAddProducts` so the store can pick products first.
 */
export function PlacedOrderCard({
  order,
  adding = [],
  boxOf,
  onAddProducts,
  onSent,
}: {
  order: PlacedOrder;
  adding?: NewLine[];
  /** Items in a box of the product, to show "2 boxes" when the quantity is whole boxes. */
  boxOf?: (productId: string) => number | null | undefined;
  onAddProducts?: () => void;
  onSent: (r: SentChange) => void;
}) {
  const [changing, setChanging] = useState(false);
  const act = useAction();
  const lines = order.lines.filter((l) => l.quantity > 0);
  const waiting = (order.openChangeRequestIds?.length ?? 0) > 0;
  const pieces = lines.reduce((n, l) => n + l.quantity, 0);

  /** The whole new list: what was ordered, plus the new products on top. */
  async function addNew() {
    if (!adding.length) {
      onAddProducts?.();
      return;
    }
    const sum = new Map(lines.map((l) => [l.productId, l.quantity]));
    for (const l of adding) sum.set(l.productId, (sum.get(l.productId) ?? 0) + l.quantity);
    const r = await act.run(() =>
      post<SentChange>(`/orders/${order.id}/change-requests`, {
        lines: [...sum].map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (r) onSent(r);
  }

  const buttons = (where: 'top' | 'bottom') => (
    <div className="row wrap" style={{ gap: 8 }} data-testid={`placed-actions-${where}`}>
      <button
        type="button"
        className="ghost"
        disabled={act.busy}
        onClick={() => setChanging(true)}
        data-testid={`placed-change-${where}`}
      >
        {t('Change the order')}
      </button>
      <button
        type="button"
        disabled={act.busy}
        onClick={() => void addNew()}
        data-testid={`placed-add-${where}`}
      >
        {act.busy
          ? t('Sending…')
          : adding.length
            ? t('Add new products ({n})', { n: adding.length })
            : t('Add new products')}
      </button>
    </div>
  );

  const shown = (productId: string, n: number) => {
    const box = boxOf?.(productId);
    if (!box || n % box !== 0) return String(n);
    const b = n / box;
    return `${b === 1 ? t('1 box') : t('{n} boxes', { n: b })} · ${n}`;
  };

  return (
    <section className="card stack notice-card" data-testid="placed-order">
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <Icon name="orders" size={22} />
        <div className="grow">
          <h3 style={{ margin: 0 }}>{t('Order is Already Placed!')}</h3>
          <span className="muted small">
            {t('For {day} · {items} · {pieces}', {
              day: dayLabel(order.deliveryDate),
              items: count(lines.length, 'item'),
              pieces: count(pieces, 'piece'),
            })}
          </span>
        </div>
        {waiting ? <span className="pill warn">{t('Change waiting')}</span> : null}
      </div>
      {changing ? (
        <RequestChange
          order={order}
          extra={adding}
          onSent={onSent}
          onDone={() => setChanging(false)}
        />
      ) : (
        <>
          <span className="small">
            {adding.length
              ? t('Add the products you picked to this order, or change it.')
              : t('Change this order or add new products to it. {name} confirms each change.', {
                  name: order.provider.name,
                })}
          </span>
          {buttons('top')}
          <div className="list" style={{ padding: 0 }} data-testid="placed-lines">
            {lines.map((l) => (
              <div key={l.productId} className="list-row">
                <span className="grow">{l.productName}</span>
                <b>{shown(l.productId, l.quantity)}</b>
              </div>
            ))}
          </div>
          {buttons('bottom')}
          <ErrorNote error={act.error} />
        </>
      )}
    </section>
  );
}
