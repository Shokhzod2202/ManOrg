'use client';
import Link from 'next/link';
import { Welcome } from '../../../components/welcome';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProductTile } from '../../../components/cards';
import { Icon } from '../../../components/icons';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, Loaded } from '../../../components/ui';
import { ApiError, get, post } from '../../../lib/api';
import { won } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { lastStore, rememberStore } from '../../../lib/store-choice';
import type { Basket, Card, StorePage, StoreRow } from '../../../lib/types';
import { useLoad } from '../../../lib/use-load';

/**
 * MANUAL C2 (CL-5 to CL-10): pick the store, scan item after item, tap menu items that have no
 * barcode (bread, coffee), and see the basket total at the bottom.
 */
export default function Scan() {
  const stores = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const [storeId, setStoreId] = useState<string | null>(null);

  useEffect(() => {
    const list = stores.data?.stores;
    if (!list?.length || (storeId && list.some((s) => s.id === storeId))) return;
    const last = lastStore();
    setStoreId(list.find((s) => s.id === last)?.id ?? list[0]!.id);
  }, [stores.data, storeId]);

  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty screen.
  if (stores.data && stores.data.stores.length === 0) return <Welcome />;
  return (
    <Loaded
      state={stores}
      isEmpty={(d) => d.stores.length === 0}
      empty={t(
        'You have not joined a store yet. Scan the QR poster at a store’s door, or open the link the store sent you.',
      )}
    >
      {({ stores: list }) =>
        storeId ? (
          <InStore
            key={storeId}
            storeId={storeId}
            stores={list}
            onStore={(id) => {
              rememberStore(id);
              setStoreId(id);
            }}
          />
        ) : null
      }
    </Loaded>
  );
}

function InStore({
  storeId,
  stores,
  onStore,
}: {
  storeId: string;
  stores: StoreRow[];
  onStore: (id: string) => void;
}) {
  const page = useLoad(() => get<StorePage>(`/client/stores/${storeId}`), [storeId]);
  const basket = useLoad(
    () => get<{ basket: Basket }>(`/client/stores/${storeId}/basket`),
    [storeId],
  );
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setBasket = basket.setData;

  const say = useCallback((ok: boolean, text: string) => {
    setNote({ ok, text });
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), ok ? 2500 : 6000);
  }, []);
  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);

  /** Adds by barcode or by product; says what was added, by comparing the basket before and after. */
  const add = useCallback(
    async (body: { code: string } | { productId: string; quantity: number }) => {
      setBusy(true);
      try {
        const before = new Map((basket.data?.basket.lines ?? []).map((l) => [l.id, l.quantity]));
        const res = await post<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines`, body);
        setBasket(res);
        const changed = res.basket.lines.find((l) => before.get(l.id) !== l.quantity);
        say(true, changed ? t('Added {name}', { name: changed.name }) : t('Added'));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404)
          say(false, t('This item is not sold in the app here. Pay for it at the counter.'));
        else say(false, e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
      } finally {
        setBusy(false);
      }
    },
    [basket.data, storeId, setBasket, say],
  );

  const onCode = useCallback((code: string) => void add({ code }), [add]);
  const onTile = useCallback((c: Card) => void add({ productId: c.productId, quantity: 1 }), [add]);
  const b = basket.data?.basket;

  return (
    <div className="stack">
      <header className="top">
        {stores.length > 1 ? (
          <select
            value={storeId}
            onChange={(e) => onStore(e.target.value)}
            aria-label={t('Store')}
            data-testid="store-pick"
            style={{ flex: 1, minWidth: 0, fontWeight: 700 }}
          >
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        ) : (
          <h1>{stores[0]?.name}</h1>
        )}
        <Link
          href={`/app/basket?store=${storeId}`}
          className="icon-btn cart-btn"
          aria-label={t('Basket')}
          data-testid="cart"
        >
          <Icon name="orders" />
          {b && b.itemCount > 0 ? (
            <span className="badge-count" data-testid="cart-count">
              {b.itemCount}
            </span>
          ) : null}
        </Link>
      </header>
      <Scanner onCode={onCode} live />
      {note ? (
        <div
          className={`notice${note.ok ? ' ok' : ' error'}`}
          role="status"
          data-testid="scan-note"
        >
          {note.text}
        </div>
      ) : null}
      <ErrorNote error={basket.error} />
      <Loaded state={page}>
        {(p) => (
          <>
            {p.menu.length ? (
              <section className="stack">
                <h2>{t('Menu')}</h2>
                <p className="muted small">{t('Items without a barcode: tap to add.')}</p>
                <div className="menu-grid" data-testid="menu">
                  {p.menu.map((c) => (
                    <ProductTile key={c.productId} card={c} onAdd={onTile} busy={busy} />
                  ))}
                </div>
              </section>
            ) : null}
            {p.appSales.length ? (
              <section className="stack">
                <h2>{t('App-only prices')}</h2>
                <div className="menu-grid">
                  {p.appSales.map((c) => (
                    <ProductTile key={c.productId} card={c} />
                  ))}
                </div>
              </section>
            ) : null}
          </>
        )}
      </Loaded>
      {b && b.itemCount > 0 ? (
        <div className="total-bar">
          <div>
            <div className="muted small">{t('Basket')}</div>
            <div className="big" data-testid="basket-total">
              {won(b.total)}
            </div>
          </div>
          <Link className="btn" href={`/app/basket?store=${storeId}`} data-testid="go-pay">
            {t('Review and pay')}
          </Link>
        </div>
      ) : (
        <p className="muted small">
          {t('Scan the barcode of anything you pick up; the price is shown before you pay.')}
        </p>
      )}
    </div>
  );
}
