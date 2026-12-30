'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Icon } from './icons';
import { RangePicker } from './store-orders';
import { Loaded } from './ui';
import { get } from '../lib/api';
import { seoulDate, shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useLoad } from '../lib/use-load';

interface OrderRow {
  id: string;
  number: number;
  pickupOn: string;
  status: 'placed' | 'cancelled' | 'received';
  lineCount: number;
  total: number;
  supplierUpdatedAt: string | null;
}

/**
 * Decided 2026-12-29 (owner, issue 167): a Manual supplier's Invoices tab, like a connected one's:
 * orders not taken into stock yet on top, whatever their day, then the rest by date. Each opens its
 * invoice, where it is taken into stock, changed or shared.
 */
export function OwnSupplierOrders({ supplierId }: { supplierId: string }) {
  const [days, setDays] = useState(90);
  const orders = useLoad(
    () => get<{ items: OrderRow[] }>(`/market/custom-suppliers/${supplierId}/orders`),
    [supplierId],
  );
  return (
    <Loaded state={orders}>
      {({ items }) => {
        const open = items.filter((o) => o.status === 'placed');
        const from = seoulDate(-days);
        const past = items.filter((o) => o.status !== 'placed' && o.pickupOn >= from);
        return (
          <div className="stack" data-testid="own-orders">
            {open.length ? (
              <section className="stack" style={{ gap: 8 }}>
                <h2 className="group-name">{t('Open orders')}</h2>
                <Rows supplierId={supplierId} rows={open} />
              </section>
            ) : null}
            <section className="stack" style={{ gap: 8 }}>
              <h2 className="group-name">{t('Invoices')}</h2>
              <RangePicker days={days} onDays={setDays} />
              {past.length ? (
                <Rows supplierId={supplierId} rows={past} />
              ) : (
                <div className="empty">{t('No invoices in these dates.')}</div>
              )}
            </section>
          </div>
        );
      }}
    </Loaded>
  );
}

function Rows({ supplierId, rows }: { supplierId: string; rows: OrderRow[] }) {
  return (
    <div className="list">
      {rows.map((o) => (
        <Link
          key={o.id}
          className="list-row"
          href={`/app/suppliers/own/${supplierId}/orders/${o.id}`}
          data-testid="own-order"
        >
          <span className="grow">
            <b>{t('Order #{n}', { n: o.number })}</b>
            <span className="muted small">
              {t('Pickup {date}', { date: shortDate(o.pickupOn) })}
            </span>
            {o.status !== 'placed' || o.supplierUpdatedAt ? (
              <span className="row" style={{ marginTop: 4, justifySelf: 'start' }}>
                {o.status === 'cancelled' ? (
                  <span className="pill bad">{t('Cancelled')}</span>
                ) : o.status === 'received' ? (
                  <span className="pill grey">{t('Taken into stock')}</span>
                ) : (
                  <span className="pill">{t('Checked by supplier')}</span>
                )}
              </span>
            ) : null}
          </span>
          {o.total ? <b>{won(o.total)}</b> : null}
          <Icon name="right" size={20} />
        </Link>
      ))}
    </div>
  );
}
