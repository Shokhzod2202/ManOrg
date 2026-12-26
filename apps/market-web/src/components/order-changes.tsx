'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { shortDate } from '../lib/format';
import { runsStore, useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { intl, t } from '../lib/i18n';
import { localDate } from '../lib/dates';

/**
 * Decided 2026-12-07 (owner): order changes, as in the Bakery app. The store asks for a change to
 * an order (more, less, remove, add); the seller accepts or rejects each item. Additions can be
 * accepted by any of the seller's staff, lower quantities and removals by its admins only, and a
 * rejected change can still be accepted later until the delivery is recorded.
 */
export interface Change {
  id: string;
  orderId: string;
  contractor: { id: string; name: string };
  deliveryDate: string;
  note: string | null;
  status: 'open' | 'closed';
  requestedBy?: { id: string; name: string } | null;
  items: {
    id: string;
    productId: string;
    productName: string;
    fromQuantity: number;
    toQuantity: number;
    kind: 'add' | 'increase' | 'decrease' | 'remove';
    status: 'pending' | 'accepted' | 'rejected';
    needsAdmin: boolean;
    decidedAt: string | null;
    decidedBy?: { id: string; name: string } | null;
    autoAccepted?: boolean;
  }[];
  createdAt: string;
}

const KIND = { add: 'Add', increase: 'More', decrease: 'Less', remove: 'Remove' } as const;
const when = (iso: string) =>
  localDate(new Date(iso), intl(), {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });

function ItemLine({ i }: { i: Change['items'][number] }) {
  return (
    <span>
      <span className={`pill ${i.needsAdmin ? 'warn' : ''}`}>{KIND[i.kind]}</span> {i.productName}:{' '}
      {i.fromQuantity} → <b>{i.toQuantity}</b>
    </span>
  );
}

function outcome(i: Change['items'][number]): [string, string] {
  if (i.autoAccepted) return [t('Accepted automatically'), 'ok'];
  if (i.status === 'accepted') return ['Accepted', 'ok'];
  if (i.status === 'rejected') return ['Rejected', 'bad'];
  return ['Waiting', 'warn'];
}

/**
 * Open change requests. The seller decides each item here; the store sees what it asked and that
 * it waits for the seller.
 */
export function ChangesWaiting({
  seller,
  onChanged,
  supplierOf,
}: {
  seller: boolean;
  onChanged?: () => void;
  /** The store's supplier for an order, to name it on the store side. */
  supplierOf?: (orderId: string) => string | undefined;
}) {
  const { org } = useSession();
  const admin = runsStore(org);
  const state = useLoad(() => get<{ items: Change[] }>('/order-change-requests?status=open'));
  const act = useAction();
  const items = state.data?.items ?? [];
  if (!items.length) return null;

  const decide = async (id: string, ok: boolean) => {
    const r = await act.run(() => post(`/order-change-items/${id}/${ok ? 'accept' : 'reject'}`));
    if (r !== undefined) {
      await state.reload();
      onChanged?.();
    }
  };

  return (
    <section className="card stack notice-card" data-testid="changes-waiting">
      <div>
        <h2 style={{ margin: 0 }}>
          {seller ? t('Order changes to decide') : t('Your changes waiting')}
        </h2>
        <span className="muted small">
          {seller
            ? t('A store asked to change an order. Accept or reject each line.')
            : t('Your supplier accepts or rejects each line. You get a notice.')}
        </span>
      </div>
      {items.map((c) => (
        <div key={c.id} className="stack change-entry" data-testid="change">
          <div className="row between wrap">
            <b>
              {seller ? c.contractor.name : (supplierOf?.(c.orderId) ?? t('Delivery'))} ·{' '}
              {shortDate(c.deliveryDate)}
            </b>
            {c.note ? <span className="muted small">“{c.note}”</span> : null}
          </div>
          {c.items
            .filter((i) => i.status === 'pending')
            .map((i) => (
              <div key={i.id} className="row between wrap" data-testid="change-item">
                <ItemLine i={i} />
                {!seller ? (
                  <span className="pill warn">{t('Waiting')}</span>
                ) : admin || !i.needsAdmin ? (
                  <span className="row">
                    <button
                      type="button"
                      disabled={act.busy}
                      onClick={() => void decide(i.id, true)}
                    >
                      {t('Accept')}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      disabled={act.busy}
                      onClick={() => void decide(i.id, false)}
                    >
                      {t('Reject')}
                    </button>
                  </span>
                ) : (
                  <span className="pill warn">{t('Waiting for an admin')}</span>
                )}
              </div>
            ))}
        </div>
      ))}
      <ErrorNote error={act.error ?? state.error} />
    </section>
  );
}

/**
 * Every decided change, newest first: what was asked, by whom, and what happened. The seller's
 * admins can still accept a rejected change until the delivery is recorded.
 */
export function ChangeHistory({
  seller,
  onChanged,
  supplierOf,
}: {
  seller: boolean;
  onChanged?: () => void;
  supplierOf?: (orderId: string) => string | undefined;
}) {
  const { org } = useSession();
  const canUndo = seller && org?.role === 'admin';
  const state = useLoad(() => get<{ items: Change[] }>('/order-change-requests?status=closed'));
  const act = useAction();
  const items = state.data?.items ?? [];
  if (!items.length) return null;
  const rejected = items.reduce(
    (n, c) => n + c.items.filter((i) => i.status === 'rejected').length,
    0,
  );

  const acceptNow = async (c: Change, i: Change['items'][number]) => {
    if (
      !window.confirm(
        t('Accept {productName}: {fromQuantity} → {toQuantity} for {name} now?', {
          productName: i.productName,
          fromQuantity: i.fromQuantity,
          toQuantity: i.toQuantity,
          name: c.contractor.name,
        }),
      )
    )
      return;
    const r = await act.run(() => post(`/order-change-items/${i.id}/accept-rejected`));
    if (r !== undefined) {
      await state.reload();
      onChanged?.();
    }
  };

  return (
    <details className="card change-history" data-testid="change-history">
      <summary>
        <b>{t('Order change history')}</b>{' '}
        <span className="muted small">
          {items.length} {items.length === 1 ? 'change' : 'changes'}
          {rejected ? ' ' + t('· {rejected} rejected', { rejected }) : ''}
        </span>
      </summary>
      <div className="stack" style={{ marginTop: 10 }}>
        {items.map((c) => (
          <div key={c.id} className="stack change-entry">
            <div className="row between wrap">
              <b>
                {seller
                  ? `${c.contractor.name} · `
                  : supplierOf?.(c.orderId)
                    ? `${supplierOf(c.orderId)} · `
                    : ''}
                {shortDate(c.deliveryDate)}
              </b>
              <span className="muted small">
                {t('asked by')} {c.requestedBy?.name ?? '?'}, {when(c.createdAt)}
              </span>
            </div>
            {c.note ? <span className="muted small">“{c.note}”</span> : null}
            {c.items.map((i) => {
              const [label, tone] = outcome(i);
              return (
                <div key={i.id} className="row between wrap" data-testid="change-item">
                  <ItemLine i={i} />
                  <span className="row wrap" style={{ gap: 6 }}>
                    <span className={`pill ${tone}`}>{label}</span>
                    {i.decidedBy && i.decidedAt ? (
                      <span className="muted small">
                        {t('by {name}, {decidedAt}', {
                          name: i.decidedBy.name,
                          decidedAt: when(i.decidedAt),
                        })}
                      </span>
                    ) : null}
                    {canUndo && i.status === 'rejected' ? (
                      <button
                        type="button"
                        className="ghost"
                        disabled={act.busy}
                        onClick={() => void acceptNow(c, i)}
                      >
                        {t('Accept now')}
                      </button>
                    ) : null}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
        <ErrorNote error={act.error} />
      </div>
    </details>
  );
}

interface OrderLike {
  id: string;
  provider: { id: string; name: string };
  lines: { productId: string; productName: string; quantity: number }[];
}

/** What the seller answered: every item accepted at once when it accepts changes automatically. */
export interface SentChange {
  items: { status: 'pending' | 'accepted' | 'rejected' }[];
}

/**
 * The store asks to change an order: the quantities start at what was ordered (smart default),
 * 0 removes a line, and products from the supplier's catalog can be added.
 *
 * Decided 2026-12-14 (owner): from an order already placed for a day, the products the store has
 * just picked (`extra`) start added on top of what was ordered, so one request carries both.
 */
export function RequestChange({
  order,
  onDone,
  extra = [],
  onSent,
}: {
  order: OrderLike;
  onDone: () => void;
  extra?: { productId: string; productName: string; quantity: number }[];
  onSent?: (r: SentChange) => void;
}) {
  const [qty, setQty] = useState<Record<string, number>>(() => {
    const start: Record<string, number> = Object.fromEntries(
      order.lines.map((l) => [l.productId, l.quantity]),
    );
    for (const l of extra) start[l.productId] = (start[l.productId] ?? 0) + l.quantity;
    return start;
  });
  const [names, setNames] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      [...extra, ...order.lines].map((l) => [l.productId, l.productName] as const),
    ),
  );
  const [adding, setAdding] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  const catalog = useLoad(
    () =>
      get<{ items: { id: string; name: string; available: boolean }[] }>(
        `/market/suppliers/${order.provider.id}/catalog`,
      ),
    [order.provider.id],
  );
  const addable = (catalog.data?.items ?? []).filter((i) => i.available && !(i.id in qty));
  const changed =
    order.lines.some((l) => qty[l.productId] !== l.quantity) ||
    Object.keys(qty).length !== order.lines.length;

  const step = (id: string, by: number) =>
    setQty({ ...qty, [id]: Math.max(0, (qty[id] ?? 0) + by) });

  const send = async () => {
    const r = await act.run(() =>
      post<SentChange>(`/orders/${order.id}/change-requests`, {
        lines: Object.entries(qty)
          .filter(([, q]) => q > 0)
          .map(([productId, quantity]) => ({ productId, quantity })),
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    );
    if (r !== undefined) {
      onSent?.(r);
      onDone();
    }
  };

  return (
    <div className="stack" data-testid="request-change">
      <p className="muted small" style={{ margin: 0 }}>
        {t(
          'Set 0 to remove an item. {name} accepts or rejects each line; more of an item can be accepted by their staff, less only by their admin.',
          { name: order.provider.name },
        )}
      </p>
      <div className="list" style={{ padding: 0 }}>
        {Object.keys(qty).map((id) => (
          <div key={id} className="list-row">
            <span className="grow">{names[id] ?? t('Item')}</span>
            <span className="stepper">
              <button
                type="button"
                className="ghost"
                aria-label={t('Less {names}', { names: names[id] ?? '' })}
                onClick={() => step(id, -1)}
              >
                −
              </button>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={t('Quantity {names}', { names: names[id] ?? '' })}
                value={qty[id] ?? 0}
                onChange={(e) => setQty({ ...qty, [id]: Math.max(0, Number(e.target.value) || 0) })}
              />
              <button
                type="button"
                className="ghost"
                aria-label={t('More {names}', { names: names[id] ?? '' })}
                onClick={() => step(id, 1)}
              >
                +
              </button>
            </span>
          </div>
        ))}
      </div>
      {addable.length ? (
        <div className="row">
          <select
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            aria-label={t('Add an item')}
            style={{ flex: 1, minWidth: 0 }}
          >
            <option value="">{t('Add an item…')}</option>
            {addable.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="ghost"
            disabled={!adding}
            onClick={() => {
              const item = addable.find((i) => i.id === adding);
              if (!item) return;
              setNames({ ...names, [item.id]: item.name });
              setQty({ ...qty, [item.id]: 1 });
              setAdding('');
            }}
          >
            {t('Add')}
          </button>
        </div>
      ) : null}
      <label>
        {t('Note for')} {order.provider.name} {t('(optional)')}
        <textarea maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" disabled={act.busy || !changed} onClick={() => void send()}>
          {t('Send change request')}
        </button>
        <button type="button" className="ghost" onClick={onDone}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}
