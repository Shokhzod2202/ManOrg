'use client';
import { useState } from 'react';
import { Icon } from './icons';
import { type Invoice, InvoiceList, type Party, useInvoices } from './invoices';
import { CorrectionsWaiting } from './delivery-changes';
import { ChangeHistory, ChangesWaiting, RequestChange } from './order-changes';
import { ErrorNote } from './ui';
import { get } from '../lib/api';
import { count, seoulDate, shortDate, won } from '../lib/format';
import { useSession } from '../lib/session';
import type { Supplier } from '../lib/suppliers';
import { useLoad } from '../lib/use-load';
import { mark, t } from '../lib/i18n';

export interface Order {
  id: string;
  provider: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  value?: { kind: 'estimate' | 'actual'; amount: number } | null;
  confirmedAt?: string | null;
  sellerNote?: string | null;
  openChangeRequestIds?: string[];
}

/** Sent, Confirmed, Delivered: where a store's order is (decided 2026-12-06, store plan). */
function stage(o: Order, delivered: boolean): [string, string] {
  if (o.status === 'cancelled') return ['Cancelled', 'grey'];
  if (delivered) return ['Delivered', 'ok'];
  if (o.confirmedAt) return ['Confirmed', ''];
  return ['Sent', 'warn'];
}

/**
 * The store's orders as a short list: supplier, delivery day, items and status. A tap shows the
 * lines. Delivered ones are on the invoices below (decided 2026-12-07, owner).
 */
export function OrderRows({
  orders,
  invoices,
  showSupplier,
  onChanged,
}: {
  orders: Order[];
  invoices: Invoice[];
  showSupplier: boolean;
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const [changing, setChanging] = useState<string | null>(null);
  const delivered = new Set(invoices.map((i) => `${i.supplier.id}${i.deliveryDate}`));
  return (
    <div className="list" data-testid="orders">
      {orders.map((o) => {
        const isDelivered = delivered.has(`${o.provider.id}${o.deliveryDate}`);
        const [label, tone] = stage(o, isDelivered);
        const on = open === o.id;
        const waiting = (o.openChangeRequestIds?.length ?? 0) > 0;
        const canChange = o.status === 'placed' && !isDelivered && o.value?.kind !== 'actual';
        const pieces = o.lines.reduce((n, l) => n + l.quantity, 0);
        return (
          <div key={o.id} className="inv-item" data-testid="order">
            <button
              type="button"
              className="list-row as-button"
              aria-expanded={on}
              onClick={() => setOpen(on ? null : o.id)}
            >
              <span className="ico">
                <Icon name="orders" />
              </span>
              <span className="grow">
                <b>
                  {showSupplier
                    ? o.provider.name
                    : t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
                </b>
                <span className="muted small">
                  {showSupplier
                    ? `${t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })} · `
                    : ''}
                  {count(o.lines.length, 'item')} · {count(pieces, 'piece')}
                </span>
              </span>
              <span className="inv-amount">
                {o.value ? <b>{won(o.value.amount)}</b> : null}
                <span className={`pill ${tone}`}>{label}</span>
                {waiting ? <span className="pill warn">{t('Change waiting')}</span> : null}
              </span>
              <Icon name={on ? 'down' : 'right'} size={18} />
            </button>
            {on ? (
              <div className="stack" style={{ padding: '0 0 14px' }}>
                <table className="inv-table">
                  <thead>
                    <tr>
                      <th>{t('Item')}</th>
                      <th className="num">{t('Ordered')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.lines.map((l) => (
                      <tr key={l.productId}>
                        <td>{l.productName}</td>
                        <td className="num">{l.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {o.sellerNote ? (
                  <div className="notice small">
                    <b>{t('From the supplier:')}</b> {o.sellerNote}
                  </div>
                ) : null}
                {o.value ? (
                  <div className="row between small">
                    <span className="muted">
                      {o.value.kind === 'estimate'
                        ? t('Estimate at today’s prices')
                        : t('Delivered')}
                    </span>
                    <b>{won(o.value.amount)}</b>
                  </div>
                ) : null}
                {canChange && changing === o.id ? (
                  <RequestChange
                    order={o}
                    onDone={() => {
                      setChanging(null);
                      onChanged?.();
                    }}
                  />
                ) : canChange ? (
                  <div className="row">
                    <button type="button" className="ghost" onClick={() => setChanging(o.id)}>
                      {waiting ? t('Ask for another change') : t('Request a change')}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

/** Orders from 2 weeks back to 3 weeks ahead, newest delivery first. */
export function useStoreOrders(supplierId?: string) {
  return useLoad(async () => {
    const r = await get<{ items: Order[] }>(`/orders?from=${seoulDate(-14)}&to=${seoulDate(21)}`);
    return r.items
      .filter((o) => !supplierId || o.provider.id === supplierId)
      .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate));
  }, [supplierId]);
}

export function supplierParty(s: Supplier): Party {
  return {
    id: s.organization.id,
    name: s.organization.name,
    address: s.organization.address,
    phone: s.organization.phone,
  };
}

const RANGES = [
  [30, mark('30 days')],
  [90, mark('3 months')],
  [365, mark('A year')],
] as const;

/** Pick how far back invoices go (the server answers at most 400 days at a time). */
export function RangePicker({ days, onDays }: { days: number; onDays: (d: number) => void }) {
  return (
    <div className="seg" role="tablist" aria-label={t('How far back')}>
      {RANGES.map(([d, label]) => (
        <button
          key={d}
          type="button"
          role="tab"
          aria-selected={days === d}
          className={days === d ? 'on' : ''}
          onClick={() => onDays(d)}
        >
          {t(label)}
        </button>
      ))}
    </div>
  );
}

/**
 * Decided 2026-12-08 (owner): the store's Invoices page replaces its Orders page. Orders not yet
 * delivered stay on top (as on a supplier's Invoices tab); everything delivered is an invoice,
 * one per delivery, from every supplier.
 */
export function StoreInvoices() {
  const { org } = useSession();
  const suppliers = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const parties =
    suppliers.data?.items.filter((s) => s.status === 'approved').map(supplierParty) ?? null;
  const [days, setDays] = useState(90);
  const invoices = useInvoices(parties, days);
  const orders = useStoreOrders();
  const [bump, setBump] = useState(0);
  const changed = () => {
    setBump((n) => n + 1);
    void orders.reload();
  };
  const supplierOf = (id: string) => orders.data?.find((o) => o.id === id)?.provider.name;
  const delivered = new Set((invoices.data ?? []).map((i) => `${i.supplier.id}${i.deliveryDate}`));
  const open = (orders.data ?? []).filter(
    (o) => o.status === 'placed' && !delivered.has(`${o.provider.id}${o.deliveryDate}`),
  );
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{t('Invoices')}</h1>
        </div>
      </div>
      <CorrectionsWaiting
        key={`c${bump}`}
        onChanged={() => {
          void invoices.reload();
        }}
      />
      <ChangesWaiting key={`w${bump}`} seller={false} supplierOf={supplierOf} />
      {open.length ? (
        <section className="stack" style={{ gap: 8 }} data-testid="open-orders">
          <h2 className="group-name">{t('Open orders')}</h2>
          <OrderRows
            orders={open}
            invoices={invoices.data ?? []}
            showSupplier
            onChanged={changed}
          />
        </section>
      ) : null}
      {orders.error ? <ErrorNote error={orders.error} /> : null}
      <div className="row between wrap">
        <h2 className="group-name">{t('Invoices')}</h2>
        <RangePicker days={days} onDays={setDays} />
      </div>
      <InvoiceList
        state={invoices}
        storeName={org?.organization.name ?? ''}
        showSupplier
        onChanged={() => setBump((n) => n + 1)}
      />
      <ChangeHistory key={`h${bump}`} seller={false} supplierOf={supplierOf} />
    </div>
  );
}
