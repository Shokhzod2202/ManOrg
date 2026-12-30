'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Icon } from '../../../components/icons';
import { SharedLists } from '../../../components/shared-lists';
import type { Order } from '../../../components/order-process';
import { type Terms, TermsForm, termsText, type TierOption } from '../../../components/terms';
import { ErrorNote, Loaded } from '../../../components/ui';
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
 *
 * Decided 2026-12-15 (owner): this tab is for checking on stores only: the search sits beside the
 * title, one swipeable row of filters (order status, price tiers, store groups) sits under it, then
 * the stores. Things set once in months (join link, store groups) moved to More → Store settings.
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
  /** A price tier ('tier:<id>') or a store group ('group:<id>') picked in the filter row. */
  const [set, setSet] = useState('');
  const groups = useLoad(() =>
    admin ? get<{ items: StoreGroup[] }>('/market/store-groups') : Promise.resolve({ items: [] }),
  );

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
      <div className="stores-head">
        <h1>{t('Stores')}</h1>
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search')}
            aria-label={t('Search stores')}
            enterKeyHint="search"
            data-testid="store-search"
          />
        </span>
      </div>
      <ErrorNote error={act.error} />
      {admin ? <SharedLists /> : null}
      <Loaded
        state={state}
        isEmpty={([c]) => !c.items.length}
        empty={
          <>
            {t('No stores yet. Send your join link from More → Store settings.')}{' '}
            <Link href="/app/customers/settings">{t('Store settings')}</Link>
          </>
        }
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
              tiers={tier.items}
              groups={(groups.data?.items ?? []).filter((g) => !g.archived)}
              due={due}
              today={today}
              unreadOf={unreadOf}
              q={q}
              filter={filter}
              setFilter={setFilter}
              set={set}
              setSet={setSet}
            />
          </>
        )}
      </Loaded>
    </div>
  );
}

interface StoreGroup {
  id: string;
  name: string;
  archived: boolean;
  storeIds: string[];
}

/**
 * The approved stores: one swipeable filter row and one row per store, each opening its page.
 * Order status (all, due, none) and one price tier or store group combine; All clears both.
 */
function StoreList({
  stores,
  tiers,
  groups,
  due,
  today,
  unreadOf,
  q,
  filter,
  setFilter,
  set,
  setSet,
}: {
  stores: Customer[];
  tiers: TierOption[];
  groups: StoreGroup[];
  due: ReturnType<typeof openByStore>;
  today: string;
  unreadOf: (orgId: string) => number;
  q: string;
  filter: StoreFilter;
  setFilter: (f: StoreFilter) => void;
  set: string;
  setSet: (v: string) => void;
}) {
  const inSet = (x: Customer, key: string) => {
    if (!key) return true;
    const [kind, id] = key.split(':');
    if (kind === 'tier') return x.tier?.id === id;
    return groups.find((g) => g.id === id)?.storeIds.includes(x.organization.id) ?? false;
  };
  const found = stores
    .filter((x) => matchesSearch(q, [x.organization.name, x.tier?.name]))
    .sort((a, b) => {
      const da = due.get(a.organization.id)?.due.deliveryDate ?? '9999';
      const db = due.get(b.organization.id)?.due.deliveryDate ?? '9999';
      return da.localeCompare(db) || a.organization.name.localeCompare(b.organization.name);
    });
  const status = (f: StoreFilter) => (x: Customer) => storeMatches(f, due.has(x.organization.id));
  // Each chip counts what it would show with the other filter kept.
  const nStatus = (f: StoreFilter) => found.filter((x) => inSet(x, set) && status(f)(x)).length;
  const nSet = (key: string) => found.filter((x) => status(filter)(x) && inSet(x, key)).length;
  const shown = found.filter((x) => status(filter)(x) && inSet(x, set));
  const FILTERS: [StoreFilter, string][] = [
    ['due', t('Order due')],
    ['none', t('No order')],
  ];
  const usedTiers = tiers.filter((tr) => stores.some((x) => x.tier?.id === tr.id));
  const chip = (on: boolean) => `chip-btn${on ? ' on' : ''}`;
  return (
    <section className="stack" data-testid="store-list">
      <div className="chip-scroll" role="group" aria-label={t('Show')} data-testid="store-filter">
        <button
          type="button"
          className={chip(filter === 'all' && !set)}
          aria-pressed={filter === 'all' && !set}
          onClick={() => {
            setFilter('all');
            setSet('');
          }}
        >
          {t('All')} <span className="chip-n">{found.length}</span>
        </button>
        {FILTERS.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={chip(filter === k)}
            aria-pressed={filter === k}
            onClick={() => setFilter(filter === k ? 'all' : k)}
          >
            {label} <span className="chip-n">{nStatus(k)}</span>
          </button>
        ))}
        {usedTiers.map((tr) => {
          const key = `tier:${tr.id}`;
          return (
            <button
              key={key}
              type="button"
              className={chip(set === key)}
              aria-pressed={set === key}
              onClick={() => setSet(set === key ? '' : key)}
              data-testid="store-filter-tier"
            >
              {tr.name} <span className="chip-n">{nSet(key)}</span>
            </button>
          );
        })}
        {groups.map((g) => {
          const key = `group:${g.id}`;
          return (
            <button
              key={key}
              type="button"
              className={chip(set === key)}
              aria-pressed={set === key}
              onClick={() => setSet(set === key ? '' : key)}
              data-testid="store-filter-group"
            >
              <Icon name="users" size={14} /> {g.name} <span className="chip-n">{nSet(key)}</span>
            </button>
          );
        })}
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
