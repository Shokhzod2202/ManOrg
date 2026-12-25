'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ProductCard } from './product-card';
import { SiteBrand } from './top-bar';
import { ErrorNote } from './ui';
import { ApiError, get, post } from '../lib/api';
import { won } from '../lib/format';
import { t } from '../lib/i18n';
import { nextQuery } from '../lib/next-page';
import { runsStore, useSession } from '../lib/session';
import { useAction, useDebounced } from '../lib/use-load';

interface Item {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  caseQuantity: number | null;
  sellUnit: 'box' | 'item' | 'both';
  halalStatus: string | null;
  available: boolean;
  type: { id: string; name: string } | null;
  imageUrl: string | null;
  thumbnailUrl?: string | null;
  moreImageUrls?: string[];
  moreThumbnailUrls?: (string | null)[];
  price: number | null;
  boxPrice: number | null;
  sale: { salePrice: number; boxSalePrice: number | null; until: string | null } | null;
}

interface Catalog {
  supplier: {
    id: string;
    name: string;
    typeLabel: string;
    description: string | null;
    address: string | null;
    phone: string | null;
    logoUrl: string | null;
  };
  showPrices: boolean;
  categories: { id: string; name: string }[];
  items: Item[];
  /** How many products match, including ones not on this page. */
  total?: number;
  /** Products a promotion names, so they still show when the page does not include them. */
  featured?: Item[];
  /** PRM-3: promotions the distributor shows to everyone who opens the link. */
  promotions?: { id: string; title: string; note: string | null; productIds: string[] }[];
}

/** Decided 2026-12-14: the grid draws this many products, then Show more. */
const PAGE = 48;

interface Ordered {
  status: 'pending' | 'approved';
  requested: boolean;
  supplier: { id: string; name: string };
}

/** Basket line: how many of the unit shown (boxes when sold by the box), and the name for the list. */
type Basket = Record<string, { n: number; box: number | null; name: string }>;

const basketKey = (token: string) => `catalog-basket:${token}`;
function loadBasket(token: string): Basket {
  try {
    return JSON.parse(localStorage.getItem(basketKey(token)) ?? '{}') as Basket;
  } catch {
    return {};
  }
}
function saveBasket(token: string, b: Basket) {
  try {
    if (Object.keys(b).length) localStorage.setItem(basketKey(token), JSON.stringify(b));
    else localStorage.removeItem(basketKey(token));
  } catch {
    /* private window: the basket lives until the page closes */
  }
}

/** Sold by the box only: quantities are boxes (CAT-4). */
const byBox = (i: Item) => !!i.caseQuantity && i.sellUnit === 'box';

/**
 * Decided 2026-12-10 (owner, CAT-2 to CAT-6): a distributor's public catalog. Anyone sees it
 * without an account, searches and filters it, and fills a basket kept in this browser. Order
 * asks to sign in or create a store account and comes back here with the basket. A store
 * already accepted continues on New order with the basket filled, at its own price; a new store
 * sends a request and its basket waits until the distributor accepts. Only store admins order.
 */
export function PublicCatalog({ token }: { token: string }) {
  const router = useRouter();
  const { me, ready, orgs, chooseOrg } = useSession();
  const [data, setData] = useState<Catalog | null>(null);
  const [missing, setMissing] = useState(false);
  const [q, setQ] = useState('');
  const query = useDebounced(q, 250);
  const [cat, setCat] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(false);
  const filterKey = `${token}\0${query}\0${cat}`;
  const [offset, setOffset] = useState(0);
  const [offsetFilter, setOffsetFilter] = useState(filterKey);
  if (offsetFilter !== filterKey) {
    setOffsetFilter(filterKey);
    setOffset(0);
  }
  const offsetNow = offsetFilter === filterKey ? offset : 0;
  const [basket, setBasket] = useState<Basket>({});
  const [ordering, setOrdering] = useState(false);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [done, setDone] = useState<Ordered | null>(null);
  const [own, setOwn] = useState<Record<string, number | null>>({});
  const act = useAction();
  const load = useAction();
  const tried = useRef(false);
  /** Came back from sign-in or sign-up (?order=1): only then is the basket sent by itself. */
  const [returned, setReturned] = useState(false);

  const back = `/c/${token}?order=1`;
  const stores = orgs.filter((m) => m.organization.type === 'contractor' && runsStore(m));
  const staffOnly = orgs.some((m) => m.organization.type === 'contractor' && !runsStore(m));
  const chosen = stores.find((m) => m.organization.id === storeId) ?? stores[0] ?? null;

  useEffect(() => {
    setBasket(loadBasket(token));
    if (new URLSearchParams(window.location.search).get('order') === '1') {
      setOrdering(true);
      setReturned(true);
    }
  }, [token]);

  useEffect(() => {
    const p = new URLSearchParams();
    if (query) p.set('q', query);
    if (cat) p.set('type', cat);
    p.set('limit', String(PAGE));
    p.set('offset', String(offsetNow));
    const s = p.toString();
    let live = true;
    setBusy(true);
    load.setError(null);
    get<Catalog>(`/public/catalog/${token}?${s}`, { org: null })
      .then((r) => {
        if (!live) return;
        setData(r);
        setTotal(typeof r.total === 'number' ? r.total : r.items.length);
        setItems((prev) => (offsetNow === 0 ? r.items : [...prev, ...r.items]));
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else
          load.setError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [token, query, cat, offsetNow]);

  // CAT-3: a store already accepted sees its own price.
  useEffect(() => {
    if (!me || !chosen || !data) return;
    let live = true;
    get<{ items: { id: string; yourPrice: number | null }[] }>(
      `/market/suppliers/${data.supplier.id}/catalog`,
      { org: chosen.organization.id },
    )
      .then((r) => live && setOwn(Object.fromEntries(r.items.map((i) => [i.id, i.yourPrice]))))
      .catch(() => live && setOwn({}));
    return () => {
      live = false;
    };
  }, [me?.id, chosen?.organization.id, data?.supplier.id]);

  const change = (i: Item, n: number) => {
    const next = { ...basket };
    if (n <= 0) delete next[i.id];
    else next[i.id] = { n, box: byBox(i) ? i.caseQuantity : null, name: i.name };
    setBasket(next);
    saveBasket(token, next);
  };

  const lines = Object.entries(basket);
  const linked = Object.keys(own).length > 0;

  const order = async (id: string) => {
    const r = await act.run(() =>
      post<Ordered>(
        `/market/catalog/${token}/order`,
        {
          lines: lines.map(([productId, l]) => ({
            productId,
            quantity: l.box ? l.n * l.box : l.n,
          })),
        },
        { org: id },
      ),
    );
    if (!r) return;
    chooseOrg(id);
    saveBasket(token, {});
    setBasket({});
    if (r.status === 'approved') router.push(`/app/distributors/${r.supplier.id}`);
    else setDone(r);
  };

  // Back from sign-in or sign-up with one store: send without another tap. Nothing is ordered
  // yet; the store checks and sends it from New order.
  useEffect(() => {
    if (!returned || tried.current || !ready || !me || !data || done || !lines.length) return;
    if (stores.length !== 1) return;
    tried.current = true;
    void order(stores[0]!.organization.id);
  }, [returned, ready, me, data, stores.length, lines.length]);

  const shown = items;
  const byId = useMemo(() => {
    const map = new Map<string, Item>();
    for (const i of items) map.set(i.id, i);
    for (const i of data?.featured ?? []) if (!map.has(i.id)) map.set(i.id, i);
    return map;
  }, [items, data?.featured]);

  if (missing)
    return (
      <div className="auth">
        <div className="card form" data-testid="catalog-missing">
          <SiteBrand />
          <h2>{t('This catalog link does not work')}</h2>
          <p className="muted">
            {t(
              'It may be old or turned off. Ask the distributor for a new link, or find them in the directory after you sign in.',
            )}
          </p>
          <Link className="btn" href="/">
            {t('Go to Haydar Store')}
          </Link>
        </div>
      </div>
    );
  if (!data)
    return (
      <div className="public-catalog">
        {load.error ? (
          <ErrorNote error={load.error} />
        ) : (
          <div className="empty">{t('Loading…')}</div>
        )}
      </div>
    );

  const s = data.supplier;
  return (
    <div className="public-catalog stack" data-testid="public-catalog">
      <header className="card row" style={{ alignItems: 'flex-start', gap: 16 }}>
        {s.logoUrl ? (
          <img src={s.logoUrl} alt="" className="catalog-logo" width={64} height={64} />
        ) : null}
        <div className="stack" style={{ gap: 4, flex: 1, minWidth: 0 }}>
          <span className="muted small">
            {s.typeLabel} · {t('Wholesale catalog')}
          </span>
          <h1 style={{ margin: 0 }}>{s.name}</h1>
          {s.description ? <p style={{ margin: 0 }}>{s.description}</p> : null}
          <span className="small muted">{[s.address, s.phone].filter(Boolean).join(' · ')}</span>
        </div>
        {!me ? (
          <Link className="btn ghost" href={`/login${nextQuery(`/c/${token}`)}`}>
            {t('Sign in')}
          </Link>
        ) : null}
      </header>

      <input
        type="search"
        placeholder={t('Search by name or code')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-testid="catalog-search"
      />
      {data.categories.length ? (
        <div className="row wrap chips">
          <button
            type="button"
            className={cat ? 'ghost small' : 'small'}
            onClick={() => setCat('')}
          >
            {t('All')}
          </button>
          {data.categories.map((c) => (
            <button
              key={c.id}
              type="button"
              className={cat === c.id ? 'small' : 'ghost small'}
              onClick={() => setCat(c.id)}
            >
              {c.name}
            </button>
          ))}
        </div>
      ) : null}
      <ErrorNote error={load.error} />
      {!data.showPrices && !linked ? (
        <div className="notice small">{t('Sign in to see your price.')}</div>
      ) : null}

      {!q && !cat
        ? (data.promotions ?? []).map((p) => {
            const list = p.productIds
              .map((id) => byId.get(id))
              .filter((i): i is Item => !!i && i.available);
            if (!list.length) return null;
            return (
              <section key={p.id} className="promoted card stack" data-testid="promoted">
                <div>
                  <span className="muted small">{t('Promoted')}</span>
                  <h3 style={{ margin: 0 }}>{p.title}</h3>
                  {p.note ? <span className="small">{p.note}</span> : null}
                </div>
                <div className="promoted-row">
                  {list.map((i) => {
                    const box = byBox(i);
                    const n = basket[i.id]?.n ?? 0;
                    const price = linked
                      ? null
                      : box
                        ? (i.sale?.boxSalePrice ?? i.boxPrice)
                        : (i.sale?.salePrice ?? i.price);
                    return (
                      <div key={i.id} className="promoted-card">
                        {i.thumbnailUrl || i.imageUrl ? (
                          <img
                            src={i.thumbnailUrl || i.imageUrl || ''}
                            alt=""
                            width={96}
                            height={96}
                            loading="lazy"
                            decoding="async"
                          />
                        ) : (
                          <span className="promoted-noimg" />
                        )}
                        <b className="small">{i.name}</b>
                        {price !== null ? <span className="small">{won(price)}</span> : null}
                        <button
                          type="button"
                          className={n ? 'ghost small' : 'small'}
                          onClick={() => change(i, n + 1)}
                        >
                          {n
                            ? t('{n} in basket · add more', { n })
                            : box
                              ? t('Add a box')
                              : t('Add')}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })
        : null}
      {shown.length ? (
        <div className="catalog-grid" data-testid="catalog-items">
          {shown.map((i) => {
            const box = byBox(i);
            const mine = linked ? own[i.id] : undefined;
            const price = linked
              ? mine !== undefined && mine !== null
                ? box && i.caseQuantity
                  ? mine * i.caseQuantity
                  : mine
                : null
              : box
                ? (i.sale?.boxSalePrice ?? i.boxPrice)
                : (i.sale?.salePrice ?? i.price);
            const was = !linked && i.sale ? (box ? i.boxPrice : i.price) : null;
            const n = basket[i.id]?.n ?? 0;
            return (
              <ProductCard
                key={i.id}
                p={{ ...i, halalStatus: i.halalStatus ?? undefined, sale: null }}
                price={price}
                was={was}
                testId={`catalog-item-${i.id}`}
              >
                <div className="stack" style={{ gap: 6 }}>
                  {price !== null && price !== undefined ? (
                    <span className="small muted">
                      {box
                        ? t('per box of {n}', { n: i.caseQuantity ?? 0 })
                        : i.caseQuantity && i.boxPrice !== null && !linked
                          ? t('{price} per box of {n}', {
                              price: won(i.sale?.boxSalePrice ?? i.boxPrice),
                              n: i.caseQuantity,
                            })
                          : t('per item')}
                    </span>
                  ) : null}
                  {!i.available ? (
                    <span className="pill grey">{t('Not available now')}</span>
                  ) : n ? (
                    <div className="row stepper">
                      <button
                        type="button"
                        className="ghost small"
                        aria-label={t('Less')}
                        onClick={() => change(i, n - 1)}
                      >
                        −
                      </button>
                      <b>
                        {n} {box ? (n === 1 ? t('box') : t('boxes')) : ''}
                      </b>
                      <button
                        type="button"
                        className="ghost small"
                        aria-label={t('More')}
                        onClick={() => change(i, n + 1)}
                      >
                        +
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="small"
                      onClick={() => change(i, 1)}
                      data-testid={`catalog-add-${i.id}`}
                    >
                      {box ? t('Add a box') : t('Add')}
                    </button>
                  )}
                </div>
              </ProductCard>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          {query || cat ? t('Nothing matches. Try another word.') : t('No products yet.')}
        </div>
      )}
      {total > shown.length ? (
        <div className="stack" style={{ gap: 8 }}>
          <span className="small muted">
            {t('Showing {n} of {total}', { n: shown.length, total })}
          </span>
          <button
            type="button"
            className="ghost"
            disabled={busy}
            onClick={() => setOffset(shown.length)}
            data-testid="catalog-more"
          >
            {t('Show more')}
          </button>
        </div>
      ) : null}

      {done ? (
        <div className="card stack catalog-bar" data-testid="catalog-sent">
          <b>
            {done.requested
              ? t('Sent. {name} accepts your store, then you can order. You will get a notice.', {
                  name: done.supplier.name,
                })
              : t('Your request is waiting for {name} to accept.', { name: done.supplier.name })}
          </b>
          <span className="small muted">
            {t(
              'Your basket is saved. When they accept, it opens in New order at your price, for you to check and send.',
            )}
          </span>
          <Link className="btn" href="/app">
            {t('Go to Today')}
          </Link>
        </div>
      ) : lines.length ? (
        <div className="card stack catalog-bar" data-testid="catalog-basket">
          <div className="row between">
            <b>
              {lines.length === 1
                ? t('1 product in your basket')
                : t('{n} products in your basket', { n: lines.length })}
            </b>
            {!ordering ? (
              <button type="button" onClick={() => setOrdering(true)} data-testid="catalog-order">
                {t('Order')}
              </button>
            ) : null}
          </div>
          {ordering ? (
            !ready ? null : !me ? (
              <div className="stack" data-testid="catalog-sign-in">
                <span>{t('To order, sign in or create a store account.')}</span>
                <span className="small muted">{t('You come back here with your basket.')}</span>
                <div className="row wrap">
                  <Link
                    className="btn"
                    href={`/signup?type=contractor${nextQuery(back, '&')}`}
                    data-testid="catalog-signup"
                  >
                    {t('Create a store account')}
                  </Link>
                  <Link
                    className="btn ghost"
                    href={`/login${nextQuery(back)}`}
                    data-testid="catalog-login"
                  >
                    {t('I have an account · Sign in')}
                  </Link>
                </div>
              </div>
            ) : chosen ? (
              <div className="stack">
                {stores.length > 1 ? (
                  <label>
                    {t('Which store?')}
                    <select
                      value={chosen.organization.id}
                      onChange={(e) => setStoreId(e.target.value)}
                      data-testid="catalog-store"
                    >
                      {stores.map((m) => (
                        <option key={m.organization.id} value={m.organization.id}>
                          {m.organization.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <span className="small muted">
                  {t('Nothing is ordered yet: you check the order and send it.')}
                </span>
                <button
                  type="button"
                  disabled={act.busy}
                  onClick={() => void order(chosen.organization.id)}
                  data-testid="catalog-continue"
                >
                  {t('Continue as {name}', { name: chosen.organization.name })}
                </button>
              </div>
            ) : (
              <div className="stack">
                <span className="small">
                  {staffOnly
                    ? t(
                        'Only a store’s admin can order. You can still look, or send this link to your store’s admin.',
                      )
                    : t('This catalog is for stores. Create your store to order.')}
                </span>
                {!staffOnly ? (
                  <Link className="btn" href={`/signup?type=contractor${nextQuery(back, '&')}`}>
                    {t('Create a store')}
                  </Link>
                ) : null}
              </div>
            )
          ) : null}
          <ErrorNote error={act.error} />
        </div>
      ) : null}
    </div>
  );
}
