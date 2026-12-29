'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { InvoiceList, useInvoices } from '../../../../components/invoices';
import { Chat } from '../../../../components/chat';
import { OrderForm } from '../../../../components/order-form';
import { SharedDocs } from '../../../../components/shared-docs';
import { SupplierHead, type SupplierTab, SupplierTabs } from '../../../../components/supplier-page';
import {
  ConfirmLogged,
  type Payment,
  PaymentRow,
  SendPayment,
  toConfirm,
  Withdraw,
} from '../../../../components/payments';
import {
  DeliveryValues,
  MoneyHistory,
  type Period,
  PeriodCards,
  PeriodPicker,
  SettlementList,
  usePeriodChoice,
} from '../../../../components/money';
import {
  OrderRows,
  RangePicker,
  supplierParty,
  useStoreOrders,
} from '../../../../components/store-orders';
import { ErrorNote, Loaded } from '../../../../components/ui';
import { get, post } from '../../../../lib/api';
import { runsStore, useSession } from '../../../../lib/session';
import {
  nextCutoff,
  type PastSupplier,
  pastAsSupplier,
  type Supplier,
} from '../../../../lib/suppliers';
import { useAction, useLoad } from '../../../../lib/use-load';
import { shortDate } from '../../../../lib/format';
import { mark, t } from '../../../../lib/i18n';

type Tab = 'catalog' | 'invoices' | 'finance' | 'chat' | 'documents';
const TABS: SupplierTab<Tab>[] = [
  ['catalog', mark('Order'), 'tag'],
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];
const PAST_TABS: SupplierTab<'invoices' | 'finance'>[] = [
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
];
/** Older links (Payments, notifications) use these names. */
const ALIASES: Record<string, Tab> = { order: 'catalog', orders: 'invoices', money: 'finance' };

interface Totals {
  totals: {
    deliveredValue: number;
    approvedPayments: number;
    pendingPayments: number;
    outstanding: number;
  };
}

/**
 * Decided 2026-12-08 (owner): one supplier's page in the store app, five tabs: Order (order
 * from it, starred products first), Invoices (open orders, then invoices), Finance, Chat and
 * Documents (both sides' details and documents; contact details live there too).
 * Decided 2026-12-29 (owner, issue 167): the gear opens its settings, where Disconnect moved.
 */
export default function DistributorPage() {
  const { id } = useParams<{ id: string }>();
  const { org } = useSession();
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const chats = useLoad(() =>
    get<{ items: { partnerId: string; unread: number }[] }>('/market/chats'),
  );
  const seesMoney = org?.role === 'admin';
  const [picked, setTab] = useState<Tab>('catalog');
  // An old link to Finance opens Invoices for someone who may not see the money.
  const tab: Tab = picked === 'finance' && !seesMoney ? 'invoices' : picked;
  const [placed, setPlaced] = useState(false);
  const s = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');
  const admin = runsStore(org);
  // Decided 2026-12-26 (owner): money with a supplier is for admins, not for a store's Manager.
  const tabs = TABS.filter(([k]) => k !== 'finance' || seesMoney);
  // Decided 2026-12-22 (owner): a disconnected supplier opens read-only, for old records.
  const past = useLoad(
    async () =>
      admin
        ? ((await get<{ items: PastSupplier[] }>('/market/suppliers/disconnected')).items.find(
            (p) => p.organization.id === id,
          ) ?? null)
        : null,
    [admin, id],
  );
  const unread = chats.data?.items.find((c) => c.partnerId === id)?.unread ?? 0;

  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('tab') ?? '';
    const next = ALIASES[want] ?? (TABS.some(([k]) => k === want) ? (want as Tab) : null);
    if (next) setTab(next);
  }, []);

  const choose = (k: Tab) => {
    setTab(k);
    setPlaced(false);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url);
    if (k === 'chat') void chats.reload();
  };

  return (
    <div className="stack">
      <Loaded state={list}>
        {() =>
          !s && past.data ? (
            <PastSupplierPage p={past.data} storeName={org?.organization.name ?? ''} />
          ) : !s ? (
            <div className="empty">
              {t('This supplier is not in your list, or has not approved you yet.')}{' '}
              <Link href="/app/distributors">{t('Back to Suppliers')}</Link>
            </div>
          ) : (
            <>
              <SupplierHead
                org={s.organization}
                name={s.organization.name}
                sub={[
                  t(s.organization.typeLabel),
                  s.tier
                    ? t('{name} −{discountPercent}%', {
                        name: s.tier.name,
                        discountPercent: s.tier.discountPercent,
                      })
                    : null,
                  s.organization.type === 'distributor' ? nextCutoff(s) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                settingsHref={admin ? `/app/distributors/${id}/settings` : undefined}
              />
              {/* Decided 2026-12-15 (owner): Auto Stock In is switched only in the Suppliers list,
                  beside each supplier; this page keeps to ordering. */}
              <SupplierTabs
                label={s.organization.name}
                tabs={tabs}
                tab={tab}
                onPick={choose}
                badges={{ chat: unread }}
              />

              {tab === 'catalog' ? (
                <>
                  {placed ? (
                    <div className="notice ok row between">
                      <span>{t('Order placed.')}</span>
                      <button className="ghost" onClick={() => choose('invoices')}>
                        {t('See invoices')}
                      </button>
                    </div>
                  ) : null}
                  <OrderForm supplier={s} onPlaced={() => setPlaced(true)} />
                </>
              ) : null}
              {tab === 'invoices' ? (
                <SupplierInvoices s={s} storeName={org?.organization.name ?? ''} />
              ) : null}
              {tab === 'finance' ? <Money s={s} /> : null}
              {tab === 'chat' ? (
                <Chat partnerId={s.organization.id} partnerName={s.organization.name} />
              ) : null}
              {tab === 'documents' ? <SharedDocs partnerId={s.organization.id} /> : null}
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/** A disconnected supplier: its invoices and money only, and a way to connect again. */
function PastSupplierPage({ p, storeName }: { p: PastSupplier; storeName: string }) {
  const s = pastAsSupplier(p);
  const seesMoney = useSession().org?.role === 'admin';
  const [tab, setTab] = useState<'invoices' | 'finance'>('invoices');
  const act = useAction();
  const [asked, setAsked] = useState(false);
  return (
    <>
      <SupplierHead
        org={s.organization}
        name={s.organization.name}
        sub={t(s.organization.typeLabel)}
      />
      <div className="notice row between" data-testid="supplier-disconnected">
        <span>
          {t('Disconnected on {date}. Old invoices and payments only.', {
            date: shortDate(p.disconnectedAt.slice(0, 10)),
          })}
        </span>
        {asked ? (
          <span className="pill">{t('Waiting for approval')}</span>
        ) : (
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            onClick={() =>
              void act
                .run(() => post(`/organizations/${s.organization.id}/applications`))
                .then((r) => r && setAsked(true))
            }
          >
            {t('Connect again')}
          </button>
        )}
      </div>
      <ErrorNote error={act.error} />
      <SupplierTabs
        label={s.organization.name}
        tabs={PAST_TABS.filter(([k]) => k !== 'finance' || seesMoney)}
        tab={tab}
        onPick={setTab}
      />
      {tab === 'invoices' ? <SupplierInvoices s={s} storeName={storeName} /> : <Money s={s} />}
    </>
  );
}

/** Open orders (not delivered yet) on top, then the invoices of delivered ones. */
function SupplierInvoices({ s, storeName }: { s: Supplier; storeName: string }) {
  const [days, setDays] = useState(90);
  const orders = useStoreOrders(s.organization.id);
  const invoices = useInvoices([supplierParty(s)], days);
  const delivered = new Set((invoices.data ?? []).map((i) => `${i.supplier.id}${i.deliveryDate}`));
  const open = (orders.data ?? []).filter(
    (o) => o.status === 'placed' && !delivered.has(`${o.provider.id}${o.deliveryDate}`),
  );
  return (
    <div className="stack">
      {open.length ? (
        <section className="stack" style={{ gap: 8 }}>
          <h2 className="group-name">{t('Open orders')}</h2>
          <OrderRows
            orders={open}
            invoices={invoices.data ?? []}
            showSupplier={false}
            onChanged={() => void orders.reload()}
          />
        </section>
      ) : null}
      <section className="stack" style={{ gap: 8 }}>
        <h2 className="group-name">{t('Invoices')}</h2>
        <RangePicker days={days} onDays={setDays} />
        <InvoiceList state={invoices} storeName={storeName} showSupplier={false} />
      </section>
    </div>
  );
}

/**
 * What the store owes this supplier, as the old contractor account showed it (F-001): payments the
 * supplier logged to confirm, the dates' delivered value next to what was paid, each delivery's
 * value and what is left, the history, the settlement periods, and the store's own payments.
 */
function Money({ s }: { s: Supplier }) {
  const id = s.organization.id;
  const periods = useLoad(
    () => get<{ items: Period[] }>(`/settlement-schedules?provider_id=${id}`),
    [id],
  );
  const dates = usePeriodChoice(periods.data?.items ?? null);
  const { from, to } = dates.range;
  const totals = useLoad(
    () => get<Totals>(`/finance/summary?provider_id=${id}&from=${from}&to=${to}`),
    [id, from, to],
  );
  const payments = useLoad(
    async () =>
      (await get<{ items: Payment[] }>(`/payments?provider_id=${id}`)).items.filter(
        (p) => p.provider?.id === id,
      ),
    [id],
  );
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [view, setView] = useState<'deliveries' | 'history'>('deliveries');
  const [bump, setBump] = useState(0);
  const reload = () => {
    void totals.reload();
    void payments.reload();
    void periods.reload();
    setBump((n) => n + 1);
  };
  const confirmList = (payments.data ?? []).filter(toConfirm);
  return (
    <div className="stack" data-testid="supplier-money">
      {msg ? <div className="notice ok">{msg}</div> : null}
      {confirmList.length ? (
        <section className="card stack" data-testid="please-confirm">
          <h2 style={{ margin: 0 }}>{t('Please confirm')}</h2>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              '{name} recorded these payments from you. They do not lower what you owe until you confirm them.',
              { name: s.organization.name },
            )}
          </p>
          <div className="list">
            {confirmList.map((p) => (
              <PaymentRow key={p.id} p={p} seller={false}>
                <ConfirmLogged
                  p={p}
                  onDone={(m) => {
                    setMsg(m);
                    reload();
                  }}
                />
              </PaymentRow>
            ))}
          </div>
        </section>
      ) : null}
      <PeriodPicker
        value={dates.choice}
        options={dates.options}
        onChange={dates.setChoice}
        range={dates.range}
      />
      <Loaded state={totals}>{(sums) => <PeriodCards totals={sums.totals} />}</Loaded>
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
            setMsg(t('Sent. It counts once {name} confirms it.', { name: s.organization.name }));
            reload();
          }}
        />
      ) : null}
      <div className="seg" role="tablist" aria-label={t('Deliveries or history')}>
        {(
          [
            ['deliveries', t('Deliveries')],
            ['history', t('History')],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={view === k}
            className={view === k ? 'on' : ''}
            onClick={() => setView(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {view === 'deliveries' ? (
        <DeliveryValues key={bump} providerId={id} range={dates.range} />
      ) : (
        <MoneyHistory key={bump} providerId={id} range={dates.range} />
      )}
      <h2 className="group-name">{t('Settlement periods')}</h2>
      <Loaded state={periods}>{(d) => <SettlementList periods={d.items} />}</Loaded>
      <h2 className="group-name">{t('Payments')}</h2>
      <Loaded
        state={payments}
        isEmpty={(d) => !d.some((p) => !toConfirm(p))}
        empty={t('No payments to them yet.')}
      >
        {(d) => (
          <div className="list">
            {d
              .filter((p) => !toConfirm(p))
              .map((p) => (
                <PaymentRow key={p.id} p={p} seller={false}>
                  {p.status === 'pending' && p.origin !== 'provider' ? (
                    <Withdraw p={p} onDone={reload} />
                  ) : null}
                </PaymentRow>
              ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
