'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { type SentChange } from './order-changes';
import { sentNote } from './placed-order';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { won } from '../lib/format';
import { orderUnit } from '../lib/sell-unit';
import { dayLabel } from '../lib/suppliers';
import { loadDrafts, truckChanged } from '../lib/truck';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

export interface Offer {
  supplier: { id: string; name: string; logoUrl: string | null };
  product: {
    id: string;
    name: string;
    sellUnit: string;
    caseQuantity: number | null;
    available: boolean;
    imageUrl: string | null;
  };
  yourPrice: number | null;
  regularPrice: number | null;
  sale: { salePrice: number; until: string | null } | null;
  onTruck: number;
  openOrders: {
    id: string;
    deliveryDate: string;
    quantity: number;
    lines: { productId: string; quantity: number }[];
  }[];
}

/** A box product is ordered in whole boxes; the server checks again. */
const stepOf = (o: Offer) =>
  orderUnit(o.product.caseQuantity, o.product.sellUnit) === 'box' ? o.product.caseQuantity! : 1;

/** "2 boxes · 24" when the items are whole boxes, else the items. */
function shown(n: number, box: number | null) {
  if (!box || box === 1 || n % box !== 0) return String(n);
  const b = n / box;
  return `${b === 1 ? t('1 box') : t('{n} boxes', { n: b })} · ${n}`;
}

/**
 * Decided 2026-12-17 (owner): Order from the Scan screen. Every supplier that sells the scanned
 * item (same barcode, or matched by hand), with its price for this store. The item goes on that
 * supplier's truck, or into a placed order for them that can still change (a change request,
 * which the supplier accepts unless it accepts changes automatically).
 */
export function ScanOrderSheet({
  productId,
  productName,
  onClose,
  suggest,
  onAdded,
}: {
  productId: string;
  productName: string;
  onClose: () => void;
  /** Items to start at, e.g. the reorder suggestion from Stock (decided 2026-12-23). */
  suggest?: number;
  /** After it went on a truck or into an order. */
  onAdded?: () => void;
}) {
  const state = useLoad(
    () => get<{ items: Offer[] }>(`/market/products/${productId}/offers`),
    [productId],
  );
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = panel.current;
    const previously =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    root?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      previously?.focus();
    };
  }, [onClose]);

  return (
    <div
      className="sheet-wrap scan-order-wrap"
      data-testid="scan-order-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="sheet scan-order"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-order-title"
        tabIndex={-1}
        ref={panel}
        data-testid="scan-order"
      >
        <div className="grab" />
        <div className="row between" style={{ gap: 8 }}>
          <h3 id="scan-order-title" style={{ margin: 0 }}>
            {t('Order {name}', { name: productName })}
          </h3>
          <button
            type="button"
            className="ghost"
            onClick={onClose}
            aria-label={t('Close')}
            data-testid="scan-order-close"
          >
            ✕
          </button>
        </div>
        <Loaded
          state={state}
          isEmpty={(d) => d.items.length === 0}
          empty={
            <span data-testid="scan-order-empty">
              {t(
                'No supplier sells this item yet. A supplier product with the same barcode shows here.',
              )}
            </span>
          }
        >
          {(d) => (
            <div className="stack" style={{ gap: 10 }}>
              {d.items.length > 1 ? (
                <span className="muted small">
                  {t('{n} suppliers sell it. Cheapest first.', { n: d.items.length })}
                </span>
              ) : null}
              {d.items.map((o) => (
                <OfferCard
                  key={`${o.supplier.id}:${o.product.id}`}
                  offer={o}
                  suggest={suggest}
                  onChanged={() => {
                    onAdded?.();
                    void state.reload();
                  }}
                />
              ))}
            </div>
          )}
        </Loaded>
      </div>
    </div>
  );
}

function OfferCard({
  offer: o,
  onChanged,
  suggest,
}: {
  offer: Offer;
  onChanged: () => void;
  suggest?: number;
}) {
  const step = stepOf(o);
  const box = o.product.caseQuantity;
  /**
   * Decided 2026-12-18 (owner): the amount can be typed as well as stepped with − and +. It is
   * counted in what the supplier sells by: boxes for a box product (so it stays whole boxes),
   * otherwise items.
   */
  const maxUnits = Math.floor(100000 / step);
  // A suggestion is only where the amount starts; nothing is added until the button is tapped.
  const start = suggest && suggest > 0 ? Math.min(maxUnits, Math.ceil(suggest / step)) : 1;
  const [units, setUnits] = useState(String(start));
  const n = Number(units);
  const valid = /^\d+$/.test(units) && n >= 1 && n <= maxUnits;
  const qty = valid ? n * step : 0;
  const nudge = (d: number) =>
    setUnits((u) => String(Math.min(maxUnits, Math.max(1, (Number(u) || 0) + d))));
  const [done, setDone] = useState<{ text: string; truck: boolean } | null>(null);
  const act = useAction();
  const onSale =
    o.sale && o.regularPrice != null && o.yourPrice != null && o.yourPrice < o.regularPrice;

  async function toTruck() {
    const ok = await act.run(async () => {
      const drafts = await loadDrafts();
      const lines = drafts.items.find((d) => d.supplier.id === o.supplier.id)?.lines ?? [];
      const has = lines.some((l) => l.productId === o.product.id);
      const next = has
        ? lines.map((l) =>
            l.productId === o.product.id ? { ...l, quantity: l.quantity + qty } : l,
          )
        : [
            ...lines,
            {
              productId: o.product.id,
              quantity: qty,
              name: o.product.name,
              unitPrice: o.yourPrice,
            },
          ];
      return put(`/market/order-drafts/${o.supplier.id}`, { lines: next });
    });
    if (ok === undefined) return;
    truckChanged();
    setDone({
      text: t('Added {q} to the truck for {name}.', { q: shown(qty, box), name: o.supplier.name }),
      truck: true,
    });
    onChanged();
  }

  async function toOrder(order: Offer['openOrders'][number]) {
    const sum = new Map(order.lines.map((l) => [l.productId, l.quantity]));
    sum.set(o.product.id, (sum.get(o.product.id) ?? 0) + qty);
    const r = await act.run(() =>
      post<SentChange>(`/orders/${order.id}/change-requests`, {
        lines: [...sum].map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (!r) return;
    setDone({ text: sentNote(r, o.supplier.name), truck: false });
    onChanged();
  }

  return (
    <div className="card stack scan-offer" data-testid="scan-offer">
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        {o.supplier.logoUrl ? (
          <img className="scan-offer-logo" src={o.supplier.logoUrl} alt="" />
        ) : (
          <span className="scan-offer-logo" aria-hidden>
            {o.supplier.name.slice(0, 1)}
          </span>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <b data-testid="scan-offer-supplier">{o.supplier.name}</b>
          <div className="muted small">{o.product.name}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <b data-testid="scan-offer-price">{o.yourPrice == null ? '—' : won(o.yourPrice)}</b>
          {onSale ? (
            <div className="muted small">
              <s>{won(o.regularPrice)}</s>
            </div>
          ) : null}
        </div>
      </div>
      <span className="muted small">
        {step > 1 ? t('Sold by the box of {n}', { n: step }) : t('Price per item')}
        {o.sale?.until ? ` · ${t('Sale until {date}', { date: dayLabel(o.sale.until) })}` : ''}
      </span>
      {o.onTruck ? (
        <span className="small" data-testid="scan-offer-on-truck">
          {t('On the truck: {q}', { q: shown(o.onTruck, box) })}
        </span>
      ) : null}
      {o.openOrders
        .filter((p) => p.quantity > 0)
        .map((p) => (
          <span className="small" key={p.id}>
            {t('In the order for {date}: {q}', {
              date: dayLabel(p.deliveryDate),
              q: shown(p.quantity, box),
            })}
          </span>
        ))}
      {o.product.available ? (
        <>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="ghost"
              aria-label={t('Decrease quantity')}
              disabled={valid && n <= 1}
              onClick={() => nudge(-1)}
            >
              −
            </button>
            <input
              className="scan-offer-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              enterKeyHint="done"
              value={units}
              onChange={(e) => setUnits(e.target.value.replace(/\D/g, '').slice(0, 6))}
              onFocus={(e) => e.target.select()}
              onBlur={() => {
                if (!valid) setUnits(String(Math.min(maxUnits, Math.max(1, n || 1))));
              }}
              aria-label={step > 1 ? t('Boxes') : t('Quantity')}
              aria-invalid={!valid}
              data-testid="scan-offer-qty-input"
            />
            <button
              type="button"
              className="ghost"
              aria-label={t('Increase quantity')}
              disabled={valid && n >= maxUnits}
              onClick={() => nudge(1)}
            >
              +
            </button>
            {o.yourPrice != null ? (
              <span className="muted small" style={{ marginLeft: 'auto' }}>
                {won(o.yourPrice * qty)}
              </span>
            ) : null}
          </div>
          {start > 1 && Number(units) === start ? (
            <span className="muted small" data-testid="scan-offer-suggested">
              {t('Suggested from your sales. Change it if you like.')}
            </span>
          ) : null}
          {step > 1 ? (
            <span className="muted small" data-testid="scan-offer-qty">
              {valid ? shown(qty, box) : t('Type how many boxes.')}
            </span>
          ) : null}
          <button
            type="button"
            disabled={act.busy || !valid}
            onClick={() => void toTruck()}
            data-testid="scan-offer-truck"
          >
            {t('Add to truck')}
          </button>
          {o.openOrders.map((p) => (
            <button
              type="button"
              className="ghost"
              key={p.id}
              disabled={act.busy || !valid}
              onClick={() => void toOrder(p)}
              data-testid="scan-offer-order"
            >
              {t('Add to the order for {date}', { date: dayLabel(p.deliveryDate) })}
            </button>
          ))}
        </>
      ) : (
        <span className="pill warn">{t('Not available now')}</span>
      )}
      <ErrorNote error={act.error} />
      {done ? (
        <div className="notice" data-testid="scan-offer-done">
          {done.text} {done.truck ? <Link href="/app/truck">{t('Open the truck')}</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
