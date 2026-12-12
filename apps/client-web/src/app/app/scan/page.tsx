'use client';
import Link from 'next/link';
import { Welcome } from '../../../components/welcome';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProductTile } from '../../../components/cards';
import { Scanner } from '../../../components/scanner';
import { TelegramPrompt } from '../../../components/telegram';
import { ErrorNote, Loaded } from '../../../components/ui';
import { CancelAll } from '../../../components/cancel-all';
import { del, get, patch, post } from '../../../lib/api';
import { count, won } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { lastStore, refreshBar, STORE_EVENT } from '../../../lib/store-choice';
import { scanProblem } from '../../../lib/scan-result';
import type { Basket, Card, Line, StorePage, StoreRow } from '../../../lib/types';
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
  const [note, setNote] = useState<{ ok: boolean; text: string; retry?: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setBasket = basket.setData;
  /** The newest basket, also between two queued changes (before the screen has redrawn). */
  const latest = useRef(basket.data);
  latest.current = basket.data;
  /**
   * Decided 2026-12-12: with continuous scanning, reads can come quicker than answers, so basket
   * changes go to the server one at a time, in the order they were made.
   */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const inQueue = useCallback(<T,>(job: () => Promise<T>) => {
    const next = queue.current.then(job, job);
    queue.current = next.catch(() => undefined);
    return next;
  }, []);

  const say = useCallback((ok: boolean, text: string, retry?: () => void) => {
    setNote({ ok, text, retry });
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), ok ? 2500 : retry ? 10000 : 6000);
  }, []);
  useEffect(() => () => void (noteTimer.current && clearTimeout(noteTimer.current)), []);

  const show = useCallback(
    (res: { basket: Basket }) => {
      latest.current = res;
      setBasket(res);
      refreshBar();
    },
    [setBasket],
  );

  /** Adds by barcode or by product; says what was added, by comparing the basket before and after. */
  const add = useCallback(
    (body: { code: string } | { productId: string; quantity: number }): Promise<void> =>
      inQueue(async () => {
        setBusy(true);
        try {
          const before = new Map(
            (latest.current?.basket.lines ?? []).map((l) => [l.id, l.quantity]),
          );
          const res = await post<{ basket: Basket }>(
            `/client/stores/${storeId}/basket/lines`,
            body,
          );
          show(res);
          const changed = res.basket.lines.find((l) => before.get(l.id) !== l.quantity);
          say(true, changed ? t('Added {name}', { name: changed.name }) : t('Added'));
        } catch (e) {
          const p = scanProblem(e);
          say(false, p.text, p.retry ? () => void add(body) : undefined);
        } finally {
          setBusy(false);
        }
      }),
    [inQueue, storeId, show, say],
  );

  /** Decided 2026-12-12 (owner): one less of a line on the Scan tab; a weighed pack goes whole. */
  const removeOne = useCallback(
    (l: Line) =>
      void inQueue(async () => {
        setBusy(true);
        try {
          const path = `/client/stores/${storeId}/basket/lines/${l.id}`;
          const res =
            l.scaleLabel || l.quantity <= 1
              ? await del<{ basket: Basket }>(path)
              : await patch<{ basket: Basket }>(path, { quantity: l.quantity - 1 });
          show(res);
          say(true, t('Removed {name}', { name: l.name }));
        } catch (e) {
          say(false, scanProblem(e).text);
          basket.reload();
        } finally {
          setBusy(false);
        }
      }),
    [inQueue, storeId, show, say, basket],
  );

  const cancelAll = useCallback(
    () =>
      void inQueue(async () => {
        setBusy(true);
        try {
          show(await del<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines`));
          say(true, t('Your basket is empty. Scan an item to start again.'));
        } catch (e) {
          say(false, scanProblem(e).text);
          basket.reload();
        } finally {
          setBusy(false);
        }
      }),
    [inQueue, storeId, show, say, basket],
  );

  const onCode = useCallback((code: string) => void add({ code }), [add]);
  const onTile = useCallback((c: Card) => void add({ productId: c.productId, quantity: 1 }), [add]);
  const b = basket.data?.basket;

  return (
    <div className="stack scan-page">
      <Scanner onCode={onCode} live />
      {note ? (
        <div
          className={`notice${note.ok ? ' ok' : ' error'}${note.retry ? ' row between' : ''}`}
          role="status"
          data-testid="scan-note"
        >
          <span>{note.text}</span>
          {note.retry ? (
            <button
              type="button"
              className="ghost"
              onClick={() => {
                const again = note.retry;
                setNote(null);
                again?.();
              }}
              data-testid="scan-retry"
            >
              {t('Try again')}
            </button>
          ) : null}
        </div>
      ) : null}
      <ErrorNote error={basket.error} />
      {b && b.lines.length ? (
        <ScannedList
          basket={b}
          storeId={storeId}
          busy={busy}
          onRemoveOne={removeOne}
          onCancelAll={cancelAll}
        />
      ) : null}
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
 * Decided 2026-12-12 (owner): − on each line takes one item out (a weighed pack goes whole), and
 * Cancel all empties the basket after a second tap.
 */
function ScannedList({
  basket: b,
  storeId,
  busy,
  onRemoveOne,
  onCancelAll,
}: {
  basket: Basket;
  storeId: string;
  busy: boolean;
  onRemoveOne: (l: Line) => void;
  onCancelAll: () => void;
}) {
  const lines = [...b.lines].reverse();
  return (
    <section className="scanned" data-testid="scanned">
      <div className="scanned-head">
        <Link href={`/app/basket?store=${storeId}`} className="scanned-title">
          <b>{t('Scanned')}</b>
          <span className="muted small">
            {count(b.itemCount, 'item')} · {won(b.total)}
          </span>
        </Link>
        <CancelAll items={b.itemCount} onConfirm={onCancelAll} busy={busy} />
      </div>
      <div className="scanned-list">
        {lines.map((l) => (
          <div key={l.id} className="scanned-row" data-testid="scanned-row">
            <span className="scanned-name">{l.name}</span>
            <span className="scanned-qty">{l.scaleLabel ? t('weighed') : `× ${l.quantity}`}</span>
            <b>{won(l.lineTotal)}</b>
            <button
              type="button"
              className="ghost scanned-minus"
              aria-label={
                l.scaleLabel || l.quantity <= 1
                  ? t('Remove {name}', { name: l.name })
                  : t('One less {name}', { name: l.name })
              }
              onClick={() => onRemoveOne(l)}
              disabled={busy}
              data-testid="scanned-remove"
            >
              −
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
