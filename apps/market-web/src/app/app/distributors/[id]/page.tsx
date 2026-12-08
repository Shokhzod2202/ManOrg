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
import { t } from '../../../../lib/i18n';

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
        <Icon name="back" size={16} /> {t('Suppliers')}
      </Link>
      <Loaded state={list}>
        {() =>
          !s ? (
            <div className="empty">
              {t('This supplier is not in your list, or has not approved you yet.')}{' '}
              <Link href="/app/distributors">{t('Back to Suppliers')}</Link>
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
                    {s.tier
                      ? ' ' +
                        t('· {name} −{discountPercent}%', {
                          name: s.tier.name,
                          discountPercent: s.tier.discountPercent,
                        })
                      : ''}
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
                  aria-label={t('More about {name}', { name: s.organization.name })}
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
                      <span>{t('Order placed.')}</span>
                      <button className="ghost" onClick={() => setTab('orders')}>
                        {t('See orders')}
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
                  onTab={(next) => {
                    setTab(next);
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
      empty={t('No orders to them from two weeks ago to three weeks ahead.')}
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
        {(sums) => (
          <div className="grid2">
            <section className="card">
              <span className="muted small">{t('You owe')}</span>
              <p className="big" style={{ margin: '4px 0' }}>
                {won(sums.totals.outstanding)}
              </p>
              <span className="muted small">
                {sums.totals.pendingPayments
                  ? t('{pendingPayments} sent, waiting for them to confirm', {
                      pendingPayments: won(sums.totals.pendingPayments),
                    })
                  : t('No payments waiting')}
              </span>
            </section>
            <section className="card">
              <span className="muted small">{t('Delivered in all')}</span>
              <p className="big" style={{ margin: '4px 0' }}>
                {won(sums.totals.deliveredValue)}
              </p>
              <span className="muted small">
                {t('Paid {approvedPayments}', {
                  approvedPayments: won(sums.totals.approvedPayments),
                })}
              </span>
            </section>
          </div>
        )}
      </Loaded>
      <div className="row">
        <button onClick={() => setSending(!sending)}>
          {sending ? t('Close') : t('Send a payment')}
        </button>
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
      <h2 className="group-name">{t('Payments')}</h2>
      <Loaded state={payments} isEmpty={(d) => !d.length} empty={t('No payments to them yet.')}>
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
  onTab: (tab: Tab) => void;
}) {
  const o = s.organization;
  const go = (to: Tab, icon: Parameters<typeof Icon>[0]['name'], label: string, sub: string) => (
    <button type="button" className="sheet-row" onClick={() => onTab(to)}>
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

        <h2>{t('Contact')}</h2>
        {o.phone ? (
          <a className="sheet-row" href={`tel:${o.phone.replace(/[^\d+]/g, '')}`}>
            <span className="ico">
              <Icon name="pos" />
            </span>
            <span className="grow">
              <b>{t('Call')}</b>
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
            <span className="muted small">{o.address ?? t('No address given')}</span>
          </span>
        </div>

        <h2>{t('Buying terms')}</h2>
        <div className="sheet-row">
          <span className="ico">
            <Icon name="tag" />
          </span>
          <span className="grow">
            <b>
              {s.tier ? t('{name} price tier', { name: s.tier.name }) : t(t('Standard prices'))}
            </b>
            <span className="muted small">
              {s.tier
                ? t('{discountPercent}% off their list price.', {
                    discountPercent: s.tier.discountPercent,
                  }) + ' '
                : ''}
              {o.type === 'distributor' ? termsText(s.terms) : t('Prices set by the bakery.')}
            </span>
          </span>
        </div>
        {o.type === 'distributor' ? (
          <div className="sheet-row">
            <span className="ico">
              <Icon name="cal" />
            </span>
            <span className="grow">
              <b>{t('Next delivery days')}</b>
              <span className="muted small">
                {s.nextDeliveryDays.length
                  ? s.nextDeliveryDays
                      .slice(0, 4)
                      .map((d) =>
                        d.open
                          ? t('{day} (order by {date} {time})', {
                              day: dayLabel(d.date),
                              date: dayLabel(d.orderBy.date),
                              time: d.orderBy.time,
                            })
                          : t('{day} (closed)', { day: dayLabel(d.date) }),
                      )
                      .join(' · ')
                  : t('None set for you yet')}
              </span>
            </span>
          </div>
        ) : null}

        <h2>{t('With {name}', { name: o.name })}</h2>
        {go('order', 'plus', t('New order'), t('Their catalog at your price'))}
        {go('orders', 'orders', t('Orders'), t('Sent, confirmed and delivered'))}
        {go('invoices', 'receipt', t('Invoices'), t('One per delivery, to open or print'))}
        {go('money', 'wallet', t('Money'), t('What you owe, payments, send a payment'))}
        <Link className="sheet-row" href="/app/inventory" onClick={onClose}>
          <span className="ico">
            <Icon name="stock" />
          </span>
          <span className="grow">
            <b>{t('Stock')}</b>
            <span className="muted small">{t('What you have, and what expires soon')}</span>
          </span>
          <Icon name="right" size={18} />
        </Link>
        <button type="button" className="ghost" onClick={onClose} style={{ marginTop: 8 }}>
          {t('Close')}
        </button>
      </div>
    </div>
  );
}
