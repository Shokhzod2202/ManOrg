'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Chat } from '../../../../components/chat';
import { Icon } from '../../../../components/icons';
import { OrderDetail } from '../../../../components/order-detail';
import { type Order, stage } from '../../../../components/order-process';
import { Switch } from '../../../../components/settings-sections';
import { StoreCreditCard } from '../../../../components/store-credit';
import { SharedDocs } from '../../../../components/shared-docs';
import { type Chats, ChatRow, Connect } from '../../../../components/telegram-chats';
import { TermsForm } from '../../../../components/terms';
import { ErrorNote, Loaded } from '../../../../components/ui';
import { get, put } from '../../../../lib/api';
import { seoulDate, shortDate, won } from '../../../../lib/format';
import type { Terms, TierOption } from '../../../../lib/store-terms';
import { type Customer, isOpen, openByStore } from '../../../../lib/stores';
import { dayLabel } from '../../../../lib/suppliers';
import { useSession } from '../../../../lib/session';
import { useAction, useLoad } from '../../../../lib/use-load';
import { tabLabel, mark, t } from '../../../../lib/i18n';

type Tab = 'order' | 'orders' | 'chat' | 'documents' | 'terms';
const TABS: [Tab, string, Parameters<typeof Icon>[0]['name']][] = [
  ['order', mark('Next order'), 'truck'],
  ['orders', mark('Orders'), 'orders'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
  // Decided 2026-12-15 (owner): named Store settings; the ?tab=terms address stays.
  ['terms', mark('Store settings'), 'gear'],
];

/**
 * Decided 2026-12-08 (owner): a distributor's page for one store. Decided 2026-12-14 (owner): it
 * mirrors a supplier's page in the store app. The store and its next delivery sit on top; the
 * order due next is the main content with every action (pick list with product codes or
 * barcodes, invoice, check and confirm, Complete the Delivery), then the store's other orders,
 * the chat, the documents both share, and its terms (price tier, delivery days, approval).
 */
export default function CustomerPage() {
  const { id } = useParams<{ id: string }>();
  const admin = useSession().org?.role === 'admin';
  const list = useLoad(() =>
    Promise.all([
      get<{ items: Customer[] }>('/market/customers'),
      get<{ items: TierOption[] }>('/market/price-tiers'),
    ]),
  );
  // The store's orders from three weeks back, so an undelivered older one still shows as due.
  const orders = useLoad(
    () =>
      get<{ items: Order[] }>(
        `/orders?from=${seoulDate(-21)}&to=${seoulDate(41)}&contractor_id=${id}`,
      ),
    [id],
  );
  const chats = useLoad(() =>
    get<{ items: { partnerId: string; unread: number }[] }>('/market/chats'),
  );
  const [tab, setTab] = useState<Tab>('order');
  const c = list.data?.[0].items.find((x) => x.organization.id === id && x.status === 'approved');
  const mine = openByStore(orders.data?.items ?? []).get(id);
  const unread = chats.data?.items.find((x) => x.partnerId === id)?.unread ?? 0;

  useEffect(() => {
    const want = new URLSearchParams(window.location.search).get('tab');
    if (TABS.some(([k]) => k === want)) setTab(want as Tab);
  }, []);

  const choose = (k: Tab) => {
    setTab(k);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url);
    if (k === 'chat') void chats.reload();
  };

  return (
    <div className="stack" data-testid="store-page">
      <Loaded state={list}>
        {([, tiers]) =>
          !c ? (
            <div className="empty">{t('This store is not in your list.')}</div>
          ) : (
            <>
              <div className="sup-head">
                <h1>{c.organization.name}</h1>
                <span className="muted small">
                  {[
                    t(c.organization.typeLabel),
                    c.tier
                      ? t('{name} −{discountPercent}%', {
                          name: c.tier.name,
                          discountPercent: c.tier.discountPercent,
                        })
                      : null,
                    mine
                      ? t('Next order {date}', { date: dayLabel(mine.due.deliveryDate) })
                      : t('No open order'),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <nav className="tabs" role="tablist" aria-label={c.organization.name}>
                {TABS.filter(([k]) => k !== 'terms' || admin).map(([k, label, icon]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    className={tab === k ? 'on' : ''}
                    onClick={() => choose(k)}
                  >
                    <Icon name={icon} size={18} />
                    <span>{tabLabel(label)}</span>
                    {k === 'order' && mine && tab !== 'order' ? (
                      <span
                        className="tab-badge"
                        aria-label={t('{n} open orders', { n: mine.dueCount })}
                      >
                        {mine.dueCount}
                      </span>
                    ) : null}
                    {k === 'chat' && unread && tab !== 'chat' ? (
                      <span className="tab-badge" aria-label={t('{n} unread', { n: unread })}>
                        {unread}
                      </span>
                    ) : null}
                  </button>
                ))}
              </nav>
              {tab === 'order' ? (
                <Loaded state={orders}>
                  {(d) =>
                    mine ? (
                      <>
                        <OrderDetail
                          key={mine.due.id}
                          o={mine.due}
                          reload={() => void orders.reload()}
                          set={(n) =>
                            orders.setData({ items: d.items.map((x) => (x.id === n.id ? n : x)) })
                          }
                        />
                        {mine.open.length > 1 ? (
                          <section className="card stack" data-testid="later-orders">
                            <h2 style={{ margin: 0 }}>{t('Later orders')}</h2>
                            <OrderLinks items={mine.open.slice(1)} />
                          </section>
                        ) : null}
                      </>
                    ) : (
                      <div className="empty" data-testid="no-due-order">
                        {t('No open order from {name}. Its next order shows here.', {
                          name: c.organization.name,
                        })}
                      </div>
                    )
                  }
                </Loaded>
              ) : tab === 'orders' ? (
                <Loaded state={orders}>{(d) => <StoreOrderList items={d.items} />}</Loaded>
              ) : tab === 'chat' ? (
                <Chat partnerId={c.organization.id} partnerName={c.organization.name} />
              ) : tab === 'documents' ? (
                <SharedDocs partnerId={c.organization.id} />
              ) : (
                <>
                  <StoreTerms c={c} tiers={tiers.items} onSaved={() => void list.reload()} />
                  <StoreCreditCard linkId={c.linkId} />
                  <StoreTelegram storeId={c.organization.id} storeName={c.organization.name} />
                </>
              )}
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/** Rows that open each order's own page. */
function OrderLinks({ items }: { items: Order[] }) {
  return (
    <div className="list">
      {items.map((o) => {
        const [label, tone] = stage(o);
        return (
          <Link
            key={o.id}
            href={`/app/orders/${o.id}`}
            className="list-row order-row"
            data-testid="store-order"
          >
            <span className="grow">
              <b>{shortDate(o.deliveryDate)}</b>
              <span className="muted small">
                {o.lines.length === 1 ? t('1 product') : t('{n} products', { n: o.lines.length })}
                {o.value ? ` · ${won(o.value.amount)}` : ''}
                {o.creditOver && isOpen(o)
                  ? ` · ${t('{amount} over the credit limit', { amount: won(o.creditOver) })}`
                  : ''}
              </span>
            </span>
            <span className={`pill ${tone}`}>{label}</span>
            <span aria-hidden>›</span>
          </Link>
        );
      })}
    </div>
  );
}

/** Open orders first, then the last three weeks' delivered and cancelled ones, newest first. */
function StoreOrderList({ items }: { items: Order[] }) {
  const open = items.filter(isOpen).sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate));
  const past = items
    .filter((o) => !isOpen(o))
    .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate));
  return (
    <>
      <section className="card stack" data-testid="store-open-orders">
        <h2 style={{ margin: 0 }}>{t('Open orders')}</h2>
        {open.length ? (
          <OrderLinks items={open} />
        ) : (
          <p className="muted small" style={{ margin: 0 }}>
            {t('No open orders.')}
          </p>
        )}
      </section>
      <section className="card stack" data-testid="store-past-orders">
        <h2 style={{ margin: 0 }}>{t('Order history')}</h2>
        {past.length ? (
          <OrderLinks items={past} />
        ) : (
          <p className="muted small" style={{ margin: 0 }}>
            {t('No delivered orders in the last three weeks.')}
          </p>
        )}
      </section>
    </>
  );
}

/** The store's price tier, delivery days, cut-off, minimum order and delivery approval. */
function StoreTerms({
  c,
  tiers,
  onSaved,
}: {
  c: Customer;
  tiers: TierOption[];
  onSaved: () => void;
}) {
  const act = useAction();
  const save = async (v: { tierId: string | null } & Terms) => {
    const ok = await act.run(() => put(`/market/customers/${c.linkId}/terms`, v).then(() => true));
    if (ok) onSaved();
  };
  const setApproval = async (on: boolean) => {
    const ok = await act.run(() =>
      put(`/contractors/${c.organization.id}/store-approval`, { on }).then(() => true),
    );
    if (ok) onSaved();
  };
  return (
    <section className="card stack" data-testid="store-terms">
      <ErrorNote error={act.error} />
      <Switch
        label={t('Store approves each delivery')}
        sub={
          c.storeApproval
            ? t('A delivery counts as confirmed once the store taps Approve.')
            : t('Off: a delivery is confirmed as soon as you complete it.')
        }
        checked={c.storeApproval}
        disabled={act.busy}
        onChange={(on) => void setApproval(on)}
      />
      <TermsForm
        tiers={tiers}
        tierId={c.tier?.id ?? null}
        terms={c.terms}
        submitLabel={t('Save')}
        busy={act.busy}
        onSubmit={(v) => void save(v)}
      />
    </section>
  );
}

/**
 * Decided 2026-12-15 (owner): this store's Telegram groups and channels, on its Store settings
 * tab. A code made here connects a chat for this store only; its delivery messages are chosen per
 * chat, as on Organization → Telegram groups and channels (which still lists every chat).
 */
function StoreTelegram({ storeId, storeName }: { storeId: string; storeName: string }) {
  const chats = useLoad(() => get<Chats>('/telegram-groups'));
  return (
    <section className="card stack" data-testid="store-telegram">
      <h2 style={{ margin: 0 }}>{t('Connect Telegram group or channel')}</h2>
      <Loaded state={chats}>
        {(c) => {
          const mine = c.items.filter((x) => x.contractor?.id === storeId);
          return (
            <>
              {!c.available ? (
                <p className="notice warn">{t('Telegram is not set up on this server yet.')}</p>
              ) : (
                <Connect
                  bot={c.botUsername}
                  storeId={storeId}
                  embedded
                  onDone={() => void chats.reload()}
                />
              )}
              {mine.length ? (
                mine.map((chat) => (
                  <ChatRow key={chat.id} chat={chat} onChanged={() => void chats.reload()} />
                ))
              ) : (
                <p className="muted small" style={{ margin: 0 }}>
                  {t('No chat is connected for {name} yet.', { name: storeName })}
                </p>
              )}
            </>
          );
        }}
      </Loaded>
    </section>
  );
}
