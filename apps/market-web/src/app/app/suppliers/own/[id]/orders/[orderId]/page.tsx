'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ErrorNote, Loaded } from '../../../../../../../components/ui';
import { get, patch } from '../../../../../../../lib/api';
import { count, shortDate, won } from '../../../../../../../lib/format';
import { t } from '../../../../../../../lib/i18n';
import { useAction, useLoad } from '../../../../../../../lib/use-load';

interface Line {
  id: string;
  name: string;
  barcode: string | null;
  imageUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  quantity: number;
  pieces: number;
  price: number | null;
  amount: number | null;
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
  unpricedLines: number;
  version: number;
  store: { name: string; phone: string | null; address: string | null };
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
 * or cancel it.
 */
export default function OwnSupplierOrder() {
  const { id, orderId } = useParams<{ id: string; orderId: string }>();
  const state = useLoad(() => get<Order>(`/market/custom-supplier-orders/${orderId}`), [orderId]);
  const act = useAction();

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
                            {l.barcode ? <div className="muted small">{l.barcode}</div> : null}
                          </div>
                        </div>
                      </td>
                      <td className="num">
                        {l.unit === 'box'
                          ? t('{n} box ({pieces} pcs)', { n: l.quantity, pieces: l.pieces })
                          : t('{n} pcs', { n: l.quantity })}
                      </td>
                      <td className="num">{l.price !== null ? won(l.price) : '–'}</td>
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
                {o.unpricedLines ? (
                  <div className="muted small">
                    {t('{n} items have no price yet and are not in the total.', {
                      n: o.unpricedLines,
                    })}
                  </div>
                ) : null}
              </div>
              {o.note ? <p className="small">{o.note}</p> : null}
              <div className="row wrap no-print">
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
