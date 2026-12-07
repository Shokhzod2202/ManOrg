'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Icon } from '../../../../components/icons';
import { InvoiceList, useInvoices } from '../../../../components/invoices';
import { OrderForm } from '../../../../components/order-form';
import { type Payment, PaymentRow, SendPayment } from '../../../../components/payments';
import {
  OrderRows,
  RangePicker,
  supplierParty,
  useStoreOrders,
} from '../../../../components/store-orders';
import { termsText } from '../../../../components/terms';
import { Loaded } from '../../../../components/ui';
import { get } from '../../../../lib/api';
import { won } from '../../../../lib/format';
import { useSession } from '../../../../lib/session';
import { dayLabel, nextCutoff, type Supplier } from '../../../../lib/suppliers';
import { useLoad } from '../../../../lib/use-load';

type Tab = 'order' | 'orders' | 'invoices' | 'money';
const TABS: [Tab, string][] = [
  ['order', 'Order'],
  ['orders', 'Orders'],
  ['invoices', 'Invoices'],
  ['money', 'Money'],
];

interface Totals {
  totals: {
    deliveredValue: number;
    approvedPayments: number;
    pendingPayments: number;
    outstanding: number;
  };
}

/**
 * Decided 2026-12-07 (owner): one distributor's or bakery's page in the store app. It opens on
 * their catalog to order from; Orders, Invoices and Money sit beside it, and ⋯ lists everything
 * else about them (contact, price tier, terms, delivery days).
 */
export default function DistributorPage() {
  const { id } = useParams<{ id: string }>();
  const { org } = useSession();
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const [tab, setTab] = useState<Tab>('order');
  const [menu, setMenu] = useState(false);
  const [placed, setPlaced] = useState(false);
  const s = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  return (
    <div className="stack">
      <Link href="/app/distributors" className="muted small row" style={{ gap: 4 }}>
        <Icon name="back" size={16} /> Suppliers
      </Link>
      <Loaded state={list}>
        {() =>
          !s ? (
            <div className="empty">
              This supplier is not in your list, or has not approved you yet.{' '}
              <Link href="/app/distributors">Back to Suppliers</Link>
            </div>
          ) : (
            <>
              <div className="sup-head">
                <span className="ico">
                  <Icon name={s.organization.type === 'distributor' ? 'truck' : 'store'} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <h1>{s.organization.name}</h1>
                  <span className="muted small">
                    {s.organization.typeLabel}
                    {s.tier ? ` · ${s.tier.name} −${s.tier.discountPercent}%` : ''}
                    {s.organization.type === 'distributor' && nextCutoff(s)
                      ? ` · ${nextCutoff(s)}`
                      : ''}
                  </span>
                </div>
              </div>
              <div className="sup-actions">
                <div className="seg" role="tablist" aria-label={s.organization.name}>
                  {TABS.map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      role="tab"
                      aria-selected={tab === k}
                      className={tab === k ? 'on' : ''}
                      onClick={() => {
                        setTab(k);
                        setPlaced(false);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`More about ${s.organization.name}`}
                  aria-haspopup="dialog"
                  onClick={() => setMenu(true)}
                  data-testid="supplier-more"
                >
                  <span aria-hidden style={{ fontSize: 22, lineHeight: 1 }}>
                    ⋯
                  </span>
                </button>
              </div>

              {tab === 'order' ? (
                <>
                  {placed ? (
                    <div className="notice ok row between">
                      <span>Order placed.</span>
                      <button className="ghost" onClick={() => setTab('orders')}>
                        See orders
                      </button>
                    </div>
                  ) : null}
                  <Suspense>
                    <OrderForm supplierId={s.organization.id} onPlaced={() => setPlaced(true)} />
                  </Suspense>
                </>
              ) : null}
              {tab === 'orders' ? <SupplierOrders s={s} /> : null}
              {tab === 'invoices' ? (
                <SupplierInvoices s={s} storeName={org?.organization.name ?? ''} />
              ) : null}
              {tab === 'money' ? <Money s={s} /> : null}
              {menu ? (
                <MoreSheet
                  s={s}
                  onClose={() => setMenu(false)}
                  onTab={(t) => {
                    setTab(t);
                    setMenu(false);
                  }}
                />
              ) : null}
            </>
          )
        }
      </Loaded>
    </div>
  );
}

function SupplierOrders({ s }: { s: Supplier }) {
  const orders = useStoreOrders(s.organization.id);
  const invoices = useInvoices([supplierParty(s)], 30);
  return (
    <Loaded
      state={orders}
      isEmpty={(d) => !d.length}
      empty="No orders to them from two weeks ago to three weeks ahead."
    >
      {(d) => (
        <OrderRows
          orders={d}
          invoices={invoices.data ?? []}
          showSupplier={false}
          onChanged={() => void orders.reload()}
        />
      )}
    </Loaded>
  );
}

function SupplierInvoices({ s, storeName }: { s: Supplier; storeName: string }) {
  const [days, setDays] = useState(90);
  const invoices = useInvoices([supplierParty(s)], days);
  return (
    <div className="stack">
      <RangePicker days={days} onDays={setDays} />
      <InvoiceList state={invoices} storeName={storeName} showSupplier={false} />
    </div>
  );
}

/** What the store owes this supplier, its payments to them, and sending one (F-001). */
function Money({ s }: { s: Supplier }) {
  const id = s.organization.id;
  const totals = useLoad(() => get<Totals>(`/finance/summary?provider_id=${id}`), [id]);
  const payments = useLoad(
    async () =>
      (await get<{ items: Payment[] }>('/payments')).items.filter((p) => p.provider?.id === id),
    [id],
  );
  const [sending, setSending] = useState(false);
  return (
    <div className="stack" data-testid="supplier-money">
      <Loaded state={totals}>
        {(t) => (
          <div className="grid2">
            <section className="card">
              <span className="muted small">You owe</span>
              <p className="big" style={{ margin: '4px 0' }}>
                {won(t.totals.outstanding)}
              </p>
              <span className="muted small">
                {t.totals.pendingPayments
                  ? `${won(t.totals.pendingPayments)} sent, waiting for them to confirm`
                  : 'No payments waiting'}
              </span>
            </section>
            <section className="card">
              <span className="muted small">Delivered in all</span>
              <p className="big" style={{ margin: '4px 0' }}>
                {won(t.totals.deliveredValue)}
              </p>
              <span className="muted small">Paid {won(t.totals.approvedPayments)}</span>
            </section>
          </div>
        )}
      </Loaded>
      <div className="row">
        <button onClick={() => setSending(!sending)}>{sending ? 'Close' : 'Send a payment'}</button>
      </div>
      {sending && totals.data ? (
        <SendPayment
          supplierId={id}
          suppliers={[
            {
              id,
              name: s.organization.name,
              outstanding: totals.data.totals.outstanding,
              pendingPayments: totals.data.totals.pendingPayments,
            },
          ]}
          onDone={() => {
            setSending(false);
            void totals.reload();
            void payments.reload();
          }}
        />
      ) : null}
      <h2 className="group-name">Payments</h2>
      <Loaded state={payments} isEmpty={(d) => !d.length} empty="No payments to them yet.">
        {(d) => (
          <div className="list">
            {d.map((p) => (
              <PaymentRow key={p.id} p={p} seller={false} />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

/** ⋯ : everything about this supplier in one sheet. */
function MoreSheet({
  s,
  onClose,
  onTab,
}: {
  s: Supplier;
  onClose: () => void;
  onTab: (t: Tab) => void;
}) {
  const o = s.organization;
  const go = (t: Tab, icon: Parameters<typeof Icon>[0]['name'], label: string, sub: string) => (
    <button type="button" className="sheet-row" onClick={() => onTab(t)}>
      <span className="ico">
        <Icon name={icon} />
      </span>
      <span className="grow">
        <b>{label}</b>
        <span className="muted small">{sub}</span>
      </span>
      <Icon name="right" size={18} />
    </button>
  );
  return (
    <div className="sheet-wrap" onClick={onClose}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`About ${o.name}`}
        onClick={(e) => e.stopPropagation()}
        data-testid="supplier-sheet"
      >
        <span className="grab" aria-hidden />
        <b style={{ fontSize: '1.15rem', padding: '0 4px' }}>{o.name}</b>

        <h2>Contact</h2>
        {o.phone ? (
          <a className="sheet-row" href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>
            <span className="ico">
              <Icon name="pos" />
            </span>
            <span className="grow">
              <b>Call</b>
              <span className="muted small">{o.phone}</span>
            </span>
          </a>
        ) : null}
        <div className="sheet-row">
          <span className="ico">
            <Icon name="store" />
          </span>
          <span className="grow">
            <b>{o.typeLabel}</b>
            <span className="muted small">{o.address ?? 'No address given'}</span>
          </span>
        </div>

        <h2>Buying terms</h2>
        <div className="sheet-row">
          <span className="ico">
            <Icon name="tag" />
          </span>
          <span className="grow">
            <b>{s.tier ? `${s.tier.name} price tier` : 'Standard prices'}</b>
            <span className="muted small">
              {s.tier ? `${s.tier.discountPercent}% off their list price. ` : ''}
              {o.type === 'distributor' ? termsText(s.terms) : 'Prices set by the bakery.'}
            </span>
          </span>
        </div>
        {o.type === 'distributor' ? (
          <div className="sheet-row">
            <span className="ico">
              <Icon name="cal" />
            </span>
            <span className="grow">
              <b>Next delivery days</b>
              <span className="muted small">
                {s.nextDeliveryDays.length
                  ? s.nextDeliveryDays
                      .slice(0, 4)
                      .map(
                        (d) =>
                          `${dayLabel(d.date)} (${d.open ? `order by ${dayLabel(d.orderBy.date)} ${d.orderBy.time}` : 'closed'})`,
                      )
                      .join(' · ')
                  : 'None set for you yet'}
              </span>
            </span>
          </div>
        ) : null}

        <h2>With {o.name}</h2>
        {go('order', 'plus', 'New order', 'Their catalog at your price')}
        {go('orders', 'orders', 'Orders', 'Sent, confirmed and delivered')}
        {go('invoices', 'receipt', 'Invoices', 'One per delivery, to open or print')}
        {go('money', 'wallet', 'Money', 'What you owe, payments, send a payment')}
        <Link className="sheet-row" href="/app/inventory" onClick={onClose}>
          <span className="ico">
            <Icon name="stock" />
          </span>
          <span className="grow">
            <b>Stock</b>
            <span className="muted small">What you have, and what expires soon</span>
          </span>
          <Icon name="right" size={18} />
        </Link>
        <button type="button" className="ghost" onClick={onClose} style={{ marginTop: 8 }}>
          Close
        </button>
      </div>
    </div>
  );
}
