'use client';
import Link from 'next/link';
import { Welcome } from '../../../components/welcome';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProductTile } from '../../../components/cards';
import { Scanner } from '../../../components/scanner';
import { TelegramPrompt } from '../../../components/telegram';
import { ErrorNote, Loaded } from '../../../components/ui';
import { ApiError, get, post } from '../../../lib/api';
import { count, won } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { lastStore, refreshBar, STORE_EVENT } from '../../../lib/store-choice';
import type { Basket, Card, StorePage, StoreRow } from '../../../lib/types';
import { useLoad } from '../../../lib/use-load';

/**
 * MANUAL C2 (CL-5 to CL-10): pick the store, scan item after item, tap menu items that have no
 * barcode (bread, coffee), and see the basket total at the bottom.
 */
export default function Scan() {
  const stores = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const [storeId, setStoreId] = useState<string | null>(null);
  // Just joined a store (?telegram=1): offer Telegram updates once.
  const [justJoined, setJustJoined] = useState(false);
  useEffect(() => {
    setJustJoined(new URLSearchParams(window.location.search).get('telegram') === '1');
  }, []);

  // Decided 2026-12-10 (owner): the store is switched in the top bar.
  useEffect(() => {
    const onStore = (e: Event) => setStoreId((e as CustomEvent<string>).detail);
    window.addEventListener(STORE_EVENT, onStore);
    return () => window.removeEventListener(STORE_EVENT, onStore);
  }, []);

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
      {() => (
        <>
          {justJoined ? <TelegramPrompt /> : null}
          {storeId ? <InStore key={storeId} storeId={storeId} /> : null}
        </>
      )}
    </Loaded>
  );
}

function InStore({ storeId }: { storeId: string }) {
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
        refreshBar();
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
    <div className="stack scan-page">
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
      {b && b.lines.length ? <ScannedList basket={b} storeId={storeId} /> : null}
      <Loaded state={page}>
        {(p) => (
          <>
            {p.menu.length ? (
              <section className="stack" style={{ gap: 8 }}>
                <div className="section-head">
                  <h2>{t('Menu')}</h2>
                  <span className="muted small">{t('No barcode? Tap to add.')}</span>
                </div>
                <div className="menu-grid" data-testid="menu">
                  {p.menu.map((c) => (
                    <ProductTile key={c.productId} card={c} onAdd={onTile} busy={busy} />
                  ))}
                </div>
              </section>
            ) : null}
            {p.appSales.length ? (
              <section className="stack" style={{ gap: 8 }}>
                <div className="section-head">
                  <h2>{t('App-only prices')}</h2>
                </div>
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
        <Link className="pay-bar" href={`/app/basket?store=${storeId}`} data-testid="go-pay">
          <span>
            <span className="muted small">{count(b.itemCount, 'item')}</span>
            <b data-testid="basket-total">{won(b.total)}</b>
          </span>
          <span className="pay-bar-go">{t('Review and pay')} →</span>
        </Link>
      ) : (
        <p className="muted small">
          {t('Scan the barcode of anything you pick up; the price is shown before you pay.')}
        </p>
      )}
    </div>
  );
}

/**
 * Decided 2026-12-10 (owner): what was scanned, newest first, in a small window under the camera
 * that scrolls by itself; the menu keeps the room below. Weighed packs are one line each.
 */
function ScannedList({ basket: b, storeId }: { basket: Basket; storeId: string }) {
  const lines = [...b.lines].reverse();
  return (
    <section className="scanned" data-testid="scanned">
      <Link href={`/app/basket?store=${storeId}`} className="scanned-head">
        <b>{t('Scanned')}</b>
        <span className="muted small">
          {count(b.itemCount, 'item')} · {won(b.total)}
        </span>
      </Link>
      <div className="scanned-list">
        {lines.map((l) => (
          <div key={l.id} className="scanned-row" data-testid="scanned-row">
            <span className="scanned-name">{l.name}</span>
            <span className="scanned-qty">{l.scaleLabel ? t('weighed') : `× ${l.quantity}`}</span>
            <b>{won(l.lineTotal)}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
