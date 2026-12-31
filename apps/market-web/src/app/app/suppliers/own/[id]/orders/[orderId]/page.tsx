'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { OwnOrderCorrect } from '../../../../../../../components/own-order-correct';
import { OwnOrderReceive } from '../../../../../../../components/own-order-receive';
import { OwnOrderShare } from '../../../../../../../components/own-order-share';
import { PosBadge, type StockStatus } from '../../../../../../../components/pos-badge';
import { ErrorNote, Loaded } from '../../../../../../../components/ui';
import { get, patch } from '../../../../../../../lib/api';
import { count, shortDate, won } from '../../../../../../../lib/format';
import { t } from '../../../../../../../lib/i18n';
import { useAction, useLoad } from '../../../../../../../lib/use-load';

interface Line {
  id: string;
  name: string;
  /** Null: the store has no product for it (issue 209). */
  productId?: string | null;
  stockStatus?: StockStatus;
  /** The store's own product name now (issue 164). */
  productName: string;
  barcode: string | null;
  imageUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  supplierPrice: number | null;
  finalQuantity: number;
  pieces: number;
  unitPrice: number | null;
  amount: number | null;
  receivedPieces: number | null;
}
interface Order {
  id: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string | null;
  number: number;
  pickupOn: string;
  note: string | null;
  status: 'placed' | 'cancelled' | 'received';
  placedAt: string;
  total: number;
  /** Once taken into stock: the pieces that came, at their price (issue 167). */
  owed: number | null;
  unpricedLines: number;
  sharePath: string | null;
  supplierUpdatedAt: string | null;
  supplierNote: string | null;
  receivedAt: string | null;
  version: number;
  store: { name: string; phone: string | null; address: string | null };
  posName?: string | null;
  lines: Line[];
}

function StatusPill({ status }: { status: Order['status'] }) {
  if (status === 'cancelled') return <span className="pill bad">{t('Cancelled')}</span>;
  if (status === 'received') return <span className="pill grey">{t('Taken into stock')}</span>;
  return <span className="pill">{t('Order placed')}</span>;
}

/**
 * Decided 2026-12-13 (owner): the invoice for an order to one of the store's own suppliers. It keeps
 * the names and prices the order was placed with. While the order is placed, the store can change it
 * or cancel it, and take it into stock when the goods arrive.
 * Decided 2026-12-14 (owner): the store corrects the invoice itself, with no request to the
 * supplier, while it is placed or after it was taken into stock.
 */
export default function OwnSupplierOrder() {
  const { id, orderId } = useParams<{ id: string; orderId: string }>();
  const state = useLoad(() => get<Order>(`/market/custom-supplier-orders/${orderId}`), [orderId]);
  const act = useAction();
  const [receiving, setReceiving] = useState(false);
  const [correcting, setCorrecting] = useState(false);

  const cancel = (o: Order) => {
    if (!window.confirm(t('Cancel order #{n}?', { n: o.number }))) return;
    void act
      .run(() =>
        patch(
          `/market/custom-supplier-orders/${o.id}`,
          { cancelled: true },
          { ifMatch: o.version },
        ),
      )
      .then((r) => {
        if (r) state.reload();
      });
  };

  return (
    <div className="stack">
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {(o) => {
          const pieces = o.lines.reduce((n, l) => n + l.pieces, 0);
          return (
            <div className="invoice" data-testid="own-supplier-order">
              <div className="inv-head">
                <div>
                  <div className="inv-title">{t('Order #{n}', { n: o.number })}</div>
                  <div className="muted small">
                    {t('Placed {date}', { date: shortDate(o.placedAt) })}
                  </div>
                  {o.receivedAt ? (
                    <div className="muted small">
                      {t('Taken into stock {date}', { date: shortDate(o.receivedAt) })}
                    </div>
                  ) : null}
                </div>
                <StatusPill status={o.status} />
              </div>
              <div className="inv-parties">
                <div>
                  <div className="inv-label">{t('Supplier')}</div>
                  <b>{o.supplierName}</b>
                  {o.supplierPhone ? <div className="small">{o.supplierPhone}</div> : null}
                </div>
                <div>
                  <div className="inv-label">{t('Store')}</div>
                  <b>{o.store.name}</b>
                  {o.store.address ? <div className="small">{o.store.address}</div> : null}
                  {o.store.phone ? <div className="small">{o.store.phone}</div> : null}
                </div>
                <div>
                  <div className="inv-label">{t('Pickup day')}</div>
                  <b>{shortDate(o.pickupOn)}</b>
                  <div className="small muted">
                    {count(o.lines.length, 'item')} · {count(pieces, 'piece')}
                  </div>
                </div>
              </div>
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>{t('Item')}</th>
                    <th className="num">{t('Qty')}</th>
                    <th className="num">{t('Unit price')}</th>
                    <th className="num">{t('Amount')}</th>
                  </tr>
                </thead>
                <tbody>
                  {o.lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        <div className="row" style={{ gap: 8 }}>
                          {l.imageUrl ? (
                            <img
                              src={l.imageUrl}
                              alt=""
                              width={36}
                              height={36}
                              style={{ objectFit: 'cover', borderRadius: 6 }}
                            />
                          ) : null}
                          <div>
                            <div>{l.name}</div>
                            {l.productName && l.productName !== l.name ? (
                              <div className="muted small no-print">
                                {t('Your name: {name}', { name: l.productName })}
                              </div>
                            ) : null}
                            {l.barcode ? <div className="muted small">{l.barcode}</div> : null}
                            <div className="no-print">
                              <PosBadge status={l.stockStatus} posName={o.posName} />
                            </div>
                          </div>
                        </div>
                      </td>
                      {/* Wraps, so the table fits a phone (it was wider than the screen). */}
                      <td className="num" style={{ whiteSpace: 'normal' }}>
                        {l.outOfStock ? (
                          <span className="danger-text">{t('Out of stock')}</span>
                        ) : l.unit === 'box' ? (
                          t('{n} box ({pieces} pcs)', { n: l.finalQuantity, pieces: l.pieces })
                        ) : (
                          t('{n} pcs', { n: l.finalQuantity })
                        )}
                        {l.finalQuantity !== l.quantity ? (
                          <div className="muted small">{t('Ordered {n}', { n: l.quantity })}</div>
                        ) : null}
                        {l.receivedPieces !== null && l.receivedPieces !== l.pieces ? (
                          <div className="muted small">
                            {t('Taken in: {n} pcs', { n: l.receivedPieces })}
                          </div>
                        ) : null}
                      </td>
                      <td className="num">
                        {l.unitPrice !== null ? won(l.unitPrice) : '–'}
                        {l.supplierPrice !== null &&
                        l.price !== null &&
                        l.supplierPrice !== l.price ? (
                          <div className="muted small">
                            {t('Yours: {price}', { price: won(l.price) })}
                          </div>
                        ) : null}
                      </td>
                      <td className="num">{l.amount !== null ? won(l.amount) : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="inv-totals">
                <div className="row between inv-due">
                  <span>{t('Total')}</span>
                  <b>{won(o.total)}</b>
                </div>
                {o.owed !== null && o.owed !== o.total ? (
                  <div className="row between muted small" data-testid="order-owed">
                    <span>{t('For what really came')}</span>
                    <b>{won(o.owed)}</b>
                  </div>
                ) : null}
                {o.unpricedLines ? (
                  <div className="muted small">
                    {t('{n} items have no price yet and are not in the total.', {
                      n: o.unpricedLines,
                    })}
                  </div>
                ) : null}
              </div>
              {o.note ? <p className="small">{o.note}</p> : null}
              {o.supplierUpdatedAt ? (
                <div className="notice small">
                  {t('{name} checked this order on {date}.', {
                    name: o.supplierName,
                    date: shortDate(o.supplierUpdatedAt),
                  })}
                  {o.supplierNote ? <div>{o.supplierNote}</div> : null}
                </div>
              ) : null}
              {o.status === 'placed' ? (
                <OwnOrderShare
                  orderId={o.id}
                  supplierName={o.supplierName}
                  sharePath={o.sharePath}
                  onMade={() => void state.reload()}
                />
              ) : null}
              {correcting && o.status !== 'cancelled' ? (
                <OwnOrderCorrect
                  orderId={o.id}
                  version={o.version}
                  supplierName={o.supplierName}
                  received={o.status === 'received'}
                  lines={o.lines}
                  onCancel={() => setCorrecting(false)}
                  onDone={() => {
                    setCorrecting(false);
                    void state.reload();
                  }}
                />
              ) : null}
              {receiving && o.status === 'placed' ? (
                <OwnOrderReceive
                  orderId={o.id}
                  version={o.version}
                  posName={o.posName}
                  lines={o.lines}
                  onDone={() => {
                    setReceiving(false);
                    void state.reload();
                  }}
                />
              ) : null}
              <div className="row wrap no-print">
                {o.status === 'placed' ? (
                  <button
                    type="button"
                    aria-expanded={receiving}
                    onClick={() => {
                      setCorrecting(false);
                      setReceiving(!receiving);
                    }}
                  >
                    {t('Take into stock')}
                  </button>
                ) : null}
                {o.status !== 'cancelled' && !correcting ? (
                  <button
                    type="button"
                    className="ghost"
                    data-testid="correct-invoice"
                    onClick={() => {
                      setReceiving(false);
                      setCorrecting(true);
                    }}
                  >
                    {t('Correct invoice')}
                  </button>
                ) : null}
                <button type="button" className="ghost" onClick={() => window.print()}>
                  {t('Print')}
                </button>
                {o.status === 'placed' ? (
                  <>
                    <Link
                      className="btn ghost"
                      href={`/app/suppliers/own/${id}/order?edit=${o.id}`}
                    >
                      {t('Change order')}
                    </Link>
                    <button
                      type="button"
                      className="ghost danger-text"
                      disabled={act.busy}
                      onClick={() => cancel(o)}
                    >
                      {t('Cancel order')}
                    </button>
                  </>
                ) : null}
                <Link className="btn ghost" href={`/app/suppliers/own/${id}/order`}>
                  {t('New order')}
                </Link>
              </div>
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
