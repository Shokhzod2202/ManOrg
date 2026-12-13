'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Icon } from '../../../components/icons';
import { JoinLinkCard } from '../../../components/join-link';
import type { Order } from '../../../components/order-process';
import { StoreGroups } from '../../../components/store-groups';
import { type Terms, TermsForm, termsText, type TierOption } from '../../../components/terms';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { matchesSearch } from '../../../lib/search';
import { type Customer, openByStore, type StoreFilter, storeMatches } from '../../../lib/stores';
import { dayLabel } from '../../../lib/suppliers';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

/**
 * The stores that buy from this distributor. A request is accepted with the store's price tier,
 * delivery days, cut-off and minimum order (decided 2026-12-06, store plan).
 *
 * Decided 2026-12-14 (owner): this is the Stores tab of the phone tab bar. Stores are searched and
 * filtered; a red count shows the open orders for each store's delivery due next, and a store
 * opens its own page (its due order, orders, chat, documents and terms).
 */
export default function Customers() {
  const admin = useSession().org?.role === 'admin';
  const state = useLoad(() =>
    Promise.all([
      get<{ items: Customer[] }>('/market/customers'),
      get<{ items: TierOption[] }>('/market/price-tiers'),
    ]),
  );
  // Decided 2026-12-08: unread chat messages per store.
  const chats = useLoad(() =>
    get<{ items: { partnerId: string; unread: number }[] }>('/market/chats'),
  );
  const unreadOf = (orgId: string) =>
    chats.data?.items.find((x) => x.partnerId === orgId)?.unread ?? 0;
  // Every order not yet delivered, as on the Orders page, for the red counts.
  const today = seoulDate();
  const orders = useLoad(() =>
    get<{ items: Order[] }>(`/orders?from=${seoulDate(-21)}&to=${seoulDate(41)}`),
  );
  const due = useMemo(() => openByStore(orders.data?.items ?? []), [orders.data]);
  const act = useAction();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<StoreFilter>('all');

  const accept = async (c: Customer, v: { tierId: string | null } & Terms) => {
    const ok = await act.run(async () => {
      await post(`/applications/${c.linkId}/approve`);
      await put(`/market/customers/${c.linkId}/terms`, v);
      return true;
    });
    if (ok) await state.reload();
  };

  return (
    <div className="stack">
      <PageHead title={t('Stores')} />
      <ErrorNote error={act.error} />
      <Loaded
        state={state}
        isEmpty={([c]) => !c.items.length}
        empty={t(
          'No stores yet. Send your join link above, or stores find you in the directory once your profile is listed (Settings).',
        )}
      >
        {([c, tier]) => (
          <>
            {c.items
              .filter((x) => x.status === 'pending')
              .map((x) => (
                <section key={x.linkId} className="card stack notice-card" data-testid="request">
                  <div>
                    <h2 style={{ margin: 0 }}>
                      {t('{name} wants to order', { name: x.organization.name })}
                    </h2>
                    <span className="muted small">
                      {t('Choose its price tier and delivery days.')}
                    </span>
                  </div>
                  <TermsForm
                    tiers={tier.items}
                    tierId={null}
                    terms={x.terms}
                    submitLabel="Accept"
                    busy={act.busy}
                    onSubmit={(v) => void accept(x, v)}
                  />
                  <button
                    className="ghost"
                    onClick={() =>
                      void act
                        .run(() => post(`/applications/${x.linkId}/reject`))
                        .then(() => state.reload())
                    }
                  >
                    {t('Decline')}
                  </button>
                </section>
              ))}
            <StoreList
              stores={c.items.filter((x) => x.status === 'approved')}
              due={due}
              today={today}
              unreadOf={unreadOf}
              q={q}
              setQ={setQ}
              filter={filter}
              setFilter={setFilter}
            />
          </>
        )}
      </Loaded>
      <JoinLinkCard />
      {state.data && admin ? (
        <StoreGroups
          stores={state.data[0].items
            .filter((x) => x.status === 'approved')
            .map((x) => ({ id: x.organization.id, name: x.organization.name }))}
        />
      ) : null}
    </div>
  );
}

/** The approved stores: search, filters and one row per store, each opening the store's page. */
function StoreList({
  stores,
  due,
  today,
  unreadOf,
  q,
  setQ,
  filter,
  setFilter,
}: {
  stores: Customer[];
  due: ReturnType<typeof openByStore>;
  today: string;
  unreadOf: (orgId: string) => number;
  q: string;
  setQ: (v: string) => void;
  filter: StoreFilter;
  setFilter: (f: StoreFilter) => void;
}) {
  const found = stores
    .filter((x) => matchesSearch(q, [x.organization.name, x.tier?.name]))
    .sort((a, b) => {
      const da = due.get(a.organization.id)?.due.deliveryDate ?? '9999';
      const db = due.get(b.organization.id)?.due.deliveryDate ?? '9999';
      return da.localeCompare(db) || a.organization.name.localeCompare(b.organization.name);
    });
  const n = (f: StoreFilter) => found.filter((x) => storeMatches(f, due.has(x.organization.id)));
  const shown = n(filter);
  const FILTERS: [StoreFilter, string][] = [
    ['all', t('All')],
    ['due', t('Order due')],
    ['none', t('No order')],
  ];
  if (!stores.length) return null;
  return (
    <section className="stack" data-testid="store-list">
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search stores')}
            aria-label={t('Search stores')}
            enterKeyHint="search"
            data-testid="store-search"
          />
        </span>
      </div>
      <div className="chip-scroll" role="group" aria-label={t('Show')} data-testid="store-filter">
        {FILTERS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`chip-btn${filter === k ? ' on' : ''}`}
            aria-pressed={filter === k}
            onClick={() => setFilter(k)}
          >
            {label} <span className="chip-n">{n(k).length}</span>
          </button>
        ))}
      </div>
      {shown.length ? (
        <div className="list">
          {shown.map((x) => {
            const d = due.get(x.organization.id);
            const unread = unreadOf(x.organization.id);
            return (
              <Link
                key={x.linkId}
                href={`/app/customers/${x.organization.id}`}
                className="list-row"
                data-testid="store-row"
              >
                <span className="ico">
                  <Icon name="store" />
                </span>
                <span className="grow">
                  <b>{x.organization.name}</b>
                  <span className="muted small">
                    {d
                      ? [
                          d.due.deliveryDate < today
                            ? t('Late, due {date}', { date: dayLabel(d.due.deliveryDate) })
                            : t('Next order {date}', { date: dayLabel(d.due.deliveryDate) }),
                          d.due.value ? won(d.due.value.amount) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : `${termsText(x.terms)}${x.storeApproval ? t(' · approves each delivery') : ''}`}
                  </span>
                </span>
                {unread ? (
                  <span
                    className="pill"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    aria-label={t('{n} unread', { n: unread })}
                  >
                    <Icon name="chat" size={14} />
                    {unread}
                  </span>
                ) : null}
                {d ? (
                  <span
                    className="tab-badge"
                    style={{ gap: 3, height: 24, padding: '0 8px' }}
                    aria-label={t('{n} open orders', { n: d.dueCount })}
                    data-testid="store-order-badge"
                  >
                    <Icon name="orders" size={13} />
                    {d.dueCount}
                  </span>
                ) : null}
                <span aria-hidden>›</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {q ? t('No store matches.') : t('No stores here.')}
        </p>
      )}
    </section>
  );
}
