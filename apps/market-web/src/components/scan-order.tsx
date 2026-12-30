'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { type SentChange } from './order-changes';
import { sentNote } from './placed-order';
import { ErrorNote, Loaded } from './ui';
import { get, patch, post, put } from '../lib/api';
import { won } from '../lib/format';
import { addOwn, ownPrice, type OwnSold, type OwnUnit, switchedOwn } from '../lib/own-items';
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
    lines: { productId: string; quantity: number; unit?: OwnUnit }[];
    /** A Manual supplier's order only. */
    number?: number;
    version?: number;
    unit?: OwnUnit;
  }[];
  /**
   * Set for a Manual supplier: amounts and the price are per box or piece, as its unit says. An
   * item sold both ways can be added either way (decided 2026-12-29, issue 163).
   */
  manual?: OwnSold & { onTruckUnit: OwnUnit };
}

/** One of the store's Manual suppliers with the item on its list. */
export interface ManualOffer extends OwnSold {
  supplier: Offer['supplier'];
  itemId: string;
  onTruck: number;
  /** What `onTruck` counts. */
  onTruckUnit: OwnUnit;
  openOrders: {
    id: string;
    number: number;
    pickupOn: string;
    version: number;
    quantity: number;
    unit: OwnUnit;
    lines: { itemId: string; quantity: number; unit: OwnUnit }[];
  }[];
}

/** A Manual supplier's offer in the shape the cards use. */
const fromManual = (o: ManualOffer, name: string): Offer => ({
  supplier: o.supplier,
  product: {
    id: o.itemId,
    name,
    sellUnit: 'item',
    caseQuantity: null,
    available: true,
    imageUrl: null,
  },
  yourPrice: o.price,
  regularPrice: o.price,
  sale: null,
  onTruck: o.onTruck,
  openOrders: o.openOrders.map((p) => ({
    id: p.id,
    deliveryDate: p.pickupOn,
    quantity: p.quantity,
    unit: p.unit,
    lines: p.lines.map((l) => ({ productId: l.itemId, quantity: l.quantity, unit: l.unit })),
    number: p.number,
    version: p.version,
  })),
  manual: {
    unit: o.unit,
    unitsPerBox: o.unitsPerBox,
    price: o.price,
    pricePerPiece: o.pricePerPiece,
    alsoByPiece: o.alsoByPiece,
    onTruckUnit: o.onTruckUnit,
  },
});

/** Compares a box with a piece; no price goes last. */
const perPiece = (o: Offer) =>
  o.yourPrice == null ? Infinity : o.yourPrice / (o.manual?.unitsPerBox ?? 1);

function allOffers(d: { items: Offer[]; manual?: ManualOffer[] }, name: string): Offer[] {
  const all = [...d.items, ...(d.manual ?? []).map((o) => fromManual(o, name))];
  return all.sort((a, b) => {
    const [x, y] = [perPiece(a), perPiece(b)];
    return x === y ? 0 : x - y;
  });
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
 *
 * Decided 2026-12-27 (owner): the store's Manual suppliers show too when the item is on their list.
 * Adding to their placed order changes it at once, as on the order's own page.
 */
export function ScanOrderSheet({
  productId,
  code,
  productName,
  onClose,
  suggest,
  onAdded,
}: {
  productId?: string;
  /**
   * Decided 2026-12-30 (owner, issue 209): instead of a product, the barcode of an item only a
   * Manual supplier's list has.
   */
  code?: string;
  productName: string;
  onClose: () => void;
  /** Items to start at, e.g. the reorder suggestion from Stock (decided 2026-12-23). */
  suggest?: number;
  /** After it went on a truck or into an order. */
  onAdded?: () => void;
}) {
  const state = useLoad(
    () =>
      get<{ items?: Offer[]; manual?: ManualOffer[] }>(
        code
          ? `/market/barcodes/${encodeURIComponent(code)}/offers`
          : `/market/products/${productId}/offers`,
      ).then((d) => ({
        items: allOffers({ items: d.items ?? [], manual: d.manual }, productName),
      })),
    [productId, code],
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
                'No supplier sells this item yet. A supplier product with the same barcode shows here, and so does an item on a Manual supplier’s list.',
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
                  onReload={() => void state.reload()}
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
  onReload,
  suggest,
}: {
  offer: Offer;
  onChanged: () => void;
  onReload: () => void;
  suggest?: number;
}) {
  const step = stepOf(o);
  const box = o.product.caseQuantity;
  const [by, setBy] = useState<OwnUnit>(o.manual?.unit ?? 'piece');
  const price = o.manual ? ownPrice(o.manual, by) : o.yourPrice;
  const soldInBox = o.manual?.unit === 'box' ? o.manual.unitsPerBox : null;
  const manualBox = by === 'box' ? soldInBox : null;
  const inBoxes = step > 1 || manualBox !== null;
  /** An amount in words; a Manual supplier's is already counted in boxes. */
  const say = (n: number, unit: OwnUnit = by) => {
    if (soldInBox !== null && unit === 'piece') return t('{n} pcs', { n });
    if (soldInBox === null) return shown(n, box);
    const boxes = n === 1 ? t('1 box') : t('{n} boxes', { n });
    return soldInBox > 1 ? `${boxes} · ${n * soldInBox}` : boxes;
  };
  /**
   * Decided 2026-12-18 (owner): the amount can be typed as well as stepped with − and +. It is
   * counted in what the supplier sells by: boxes for a box product (so it stays whole boxes),
   * otherwise items.
   */
  const maxUnits = Math.floor(100000 / step);
  // A suggestion is only where the amount starts; nothing is added until the button is tapped.
  const start =
    suggest && suggest > 0 ? Math.min(maxUnits, Math.ceil(suggest / (manualBox ?? step))) : 1;
  const [units, setUnits] = useState(String(start));
  const n = Number(units);
  const valid = /^\d+$/.test(units) && n >= 1 && n <= maxUnits;
  const qty = valid ? n * step : 0;
  const nudge = (d: number) =>
    setUnits((u) => String(Math.min(maxUnits, Math.max(1, (Number(u) || 0) + d))));
  const switchTo = (to: OwnUnit) => {
    if (to === by || !soldInBox) return;
    setBy(to);
    setUnits((u) => String(Math.min(maxUnits, switchedOwn(Number(u) || 1, to, soldInBox))));
  };
  const [done, setDone] = useState<{ text: string; truck: boolean } | null>(null);
  const act = useAction();
  const onSale =
    o.sale && o.regularPrice != null && o.yourPrice != null && o.yourPrice < o.regularPrice;

  async function toTruck() {
    const ok = await act.run(async () => {
      const drafts = await loadDrafts();
      const lines = drafts.items.find((d) => d.supplier.id === o.supplier.id)?.lines ?? [];
      const had = lines.find((l) => l.productId === o.product.id);
      const m = o.manual;
      if (m) {
        // Boxes added to pieces, or pieces to boxes, wait on the truck as pieces.
        const sum = addOwn(
          had && { quantity: had.quantity, unit: had.unit ?? m.unit },
          { quantity: qty, unit: by },
          m.unitsPerBox,
        );
        const line = {
          productId: o.product.id,
          name: had?.name ?? o.product.name,
          unitPrice: ownPrice(m, sum.unit),
          ...sum,
        };
        return put(`/market/order-drafts/${o.supplier.id}`, {
          lines: had ? lines.map((l) => (l === had ? line : l)) : [...lines, line],
        });
      }
      const has = had !== undefined;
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
      text: t('Added {q} to the truck for {name}.', { q: say(qty), name: o.supplier.name }),
      truck: true,
    });
    onChanged();
  }

  async function toOrder(order: Offer['openOrders'][number]) {
    const m = o.manual;
    if (m) {
      const had = order.lines.find((l) => l.productId === o.product.id);
      const line = {
        productId: o.product.id,
        ...addOwn(
          had && { quantity: had.quantity, unit: had.unit ?? m.unit },
          { quantity: qty, unit: by },
          m.unitsPerBox,
        ),
      };
      const next = had ? order.lines.map((l) => (l === had ? line : l)) : [...order.lines, line];
      const saved = await act.run(() =>
        patch(
          `/market/custom-supplier-orders/${order.id}`,
          { lines: next.map(({ productId, ...l }) => ({ itemId: productId, ...l })) },
          { ifMatch: order.version ?? 0 },
        ),
      );
      // Someone else may have changed the order; the next tap then starts from the latest.
      if (saved === undefined) return onReload();
      setDone({
        text: t('Added {q} to order #{n} for {name}.', {
          q: say(qty),
          n: order.number ?? 0,
          name: o.supplier.name,
        }),
        truck: false,
      });
      return onChanged();
    }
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
          <b data-testid="scan-offer-price">{price == null ? '—' : won(price)}</b>
          {onSale ? (
            <div className="muted small">
              <s>{won(o.regularPrice)}</s>
            </div>
          ) : null}
        </div>
      </div>
      <span className="muted small">
        {o.manual
          ? `${t('Manual supplier')} · ${
              soldInBox === null ? t('By the piece') : t('Box of {n}', { n: soldInBox })
            }${
              manualBox !== null && manualBox > 1 && o.manual.pricePerPiece != null
                ? ` · ${t('{price} a piece', { price: won(o.manual.pricePerPiece) })}`
                : ''
            }`
          : step > 1
            ? t('Sold by the box of {n}', { n: step })
            : t('Price per item')}
        {o.sale?.until ? ` · ${t('Sale until {date}', { date: dayLabel(o.sale.until) })}` : ''}
      </span>
      {o.onTruck ? (
        <span className="small" data-testid="scan-offer-on-truck">
          {t('On the truck: {q}', { q: say(o.onTruck, o.manual?.onTruckUnit) })}
        </span>
      ) : null}
      {o.openOrders
        .filter((p) => p.quantity > 0)
        .map((p) => (
          <span className="small" key={p.id}>
            {t('In the order for {date}: {q}', {
              date: dayLabel(p.deliveryDate),
              q: say(p.quantity, p.unit),
            })}
          </span>
        ))}
      {o.product.available ? (
        <>
          {o.manual?.alsoByPiece ? (
            <div
              className="unit-switch"
              role="group"
              aria-label={t('Order {name} by', { name: o.product.name })}
            >
              {(['box', 'piece'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  className={by === u ? 'on' : ''}
                  aria-pressed={by === u}
                  onClick={() => switchTo(u)}
                >
                  {u === 'box' ? t('Box') : t('Piece')}
                </button>
              ))}
            </div>
          ) : null}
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
              aria-label={inBoxes ? t('Boxes') : t('Quantity')}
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
            {price != null ? (
              <span className="muted small" style={{ marginLeft: 'auto' }}>
                {won(price * qty)}
              </span>
            ) : null}
          </div>
          {start > 1 && Number(units) === start ? (
            <span className="muted small" data-testid="scan-offer-suggested">
              {t('Suggested from your sales. Change it if you like.')}
            </span>
          ) : null}
          {inBoxes ? (
            <span className="muted small" data-testid="scan-offer-qty">
              {valid ? say(qty) : t('Type how many boxes.')}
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
              {p.number ? ` (#${p.number})` : ''}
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
