'use client';
import Link from 'next/link';
import { GuestWelcome } from '../../../components/guest';
import { Welcome } from '../../../components/welcome';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ProductTile } from '../../../components/cards';
import { Scanner } from '../../../components/scanner';
import { StoreHelp } from '../../../components/store-help';
import { TelegramPopup } from '../../../components/telegram';
import { ErrorNote, Loaded } from '../../../components/ui';
import { CancelAll } from '../../../components/cancel-all';
import { del, get, patch } from '../../../lib/api';
import { useShowDeals } from '../../../lib/bar-deals';
import {
  type AddBody,
  type AddOutcome,
  addScan,
  dropWaiting,
  inBasketQueue,
  type PendingScan,
  useWaitingScans,
  withRetries,
} from '../../../lib/basket-sync';
import { count, won } from '../../../lib/format';
import { askToSignIn, storePath } from '../../../lib/guest';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { type HereState, useHere } from '../../../lib/here';
import { hasPlus, MOST_OF_ONE, oneMore } from '../../../lib/one-more';
import { lastStore, refreshBar, rememberStore, STORE_EVENT } from '../../../lib/store-choice';
import { catalogOpen, knownCode, matchCode, useScanCatalog } from '../../../lib/scan-catalog';
import { scanProblem } from '../../../lib/scan-result';
import {
  reportUnregistered,
  type ScanMeta,
  unregisteredAnswer,
} from '../../../lib/unregistered-report';
import type { Basket, Card, Line, StorePage, StoreRow } from '../../../lib/types';
import { useLoad } from '../../../lib/use-load';

/**
 * MANUAL C2 (CL-5 to CL-10): pick the store, scan item after item, tap menu items that have no
 * barcode (bread, coffee), and see the basket total at the bottom.
 */
export default function Scan() {
  return useSession().guest ? <GuestScan /> : <MemberScan />;
}

function MemberScan() {
  const stores = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const [storeId, setStoreId] = useState<string | null>(null);
  const here = useHere();
  const reloadStores = stores.reload;
  const checkHere = here.check;
  // Decided 2026-12-16 (owner): opening Scan finds the store the client is in (since 2026-12-21
  // within the store's own radius, 40 m by default). A HayPay store connects them by itself and
  // becomes the store they scan in.
  const findStore = useCallback(async () => {
    const r = await checkHere();
    if (!r?.store || !r.usesHayPay) return;
    if (r.newlyJoined) await reloadStores();
    rememberStore(r.store.id);
    setStoreId(r.store.id);
  }, [checkHere, reloadStores]);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void findStore();
  }, [findStore]);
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

  /** Found inside this store just now, so its barcodes may be read. */
  const inside = (id: string) =>
    here.state.kind === 'found' &&
    here.state.result.usesHayPay === true &&
    here.state.result.store?.id === id;
  const where = <HereNote state={here.state} onAgain={() => void findStore()} />;
  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty screen.
  if (stores.data && stores.data.stores.length === 0)
    return (
      <div className="stack">
        {where}
        <Welcome />
      </div>
    );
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
          <TelegramPopup />
          {where}
          {storeId ? <InStore key={storeId} storeId={storeId} inside={inside(storeId)} /> : null}
        </>
      )}
    </Loaded>
  );
}

function InStore({ storeId, inside }: { storeId: string; inside: boolean }) {
  const page = useLoad(() => get<StorePage>(`/client/stores/${storeId}`), [storeId]);
  useShowDeals(page.data);
  const basket = useLoad(
    () => get<{ basket: Basket }>(`/client/stores/${storeId}/basket`),
    [storeId],
  );
  const catalog = useScanCatalog(storeId, false, catalogOpen(inside, page.data));
  const [note, setNote] = useState<{ kind: 'ok' | 'wait' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(0);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setBasket = basket.setData;
  /** The newest basket, also between two queued changes (before the screen has redrawn). */
  const latest = useRef(basket.data);
  latest.current = basket.data;

  const say = useCallback((kind: 'ok' | 'wait' | 'error', text: string) => {
    setNote({ kind, text });
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), kind === 'ok' ? 2500 : 6000);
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

  /** Says what an answered scan did: the line that changed, or why it was not added. */
  const answered = useCallback(
    (scan: PendingScan, outcome: AddOutcome, before: Map<string, number>) => {
      const code = 'code' in scan.body ? scan.body.code : undefined;
      if (outcome.kind === 'added') {
        show({ basket: outcome.basket });
        const changed = outcome.basket.lines.find((l) => before.get(l.id) !== l.quantity);
        const name = changed?.name ?? scan.name;
        say('ok', name ? t('Added {name}', { name }) : t('Added'));
      } else if (outcome.kind === 'refused') {
        say('error', scanProblem(outcome.error, scan.name ? { name: scan.name } : null, code));
        // Decided 2026-12-12 (owner): a code the store does not have goes to its admins by itself.
        if (code && scan.meta && unregisteredAnswer(outcome.error))
          void reportUnregistered(storeId, code, scan.meta, outcome.error);
      }
    },
    [show, say, storeId],
  );
  const snapshot = useCallback(
    () => new Map((latest.current?.basket.lines ?? []).map((l) => [l.id, l.quantity])),
    [],
  );

  // Decided 2026-12-12: scans kept as Checking are sent again by themselves.
  const waiting = useWaitingScans(storeId, (scan, outcome) => answered(scan, outcome, snapshot()));

  /** One basket change at a time; `busy` counts the ones not answered yet. */
  const queued = useCallback(
    <T,>(job: () => Promise<T>): Promise<T> => {
      setBusy((n) => n + 1);
      return inBasketQueue(storeId, job).finally(() => setBusy((n) => n - 1));
    },
    [storeId],
  );

  /** Adds by barcode or by product; a scan the server cannot answer waits as Checking. */
  const add = useCallback(
    (body: AddBody, known: { name: string; price: number | null } | null, meta?: ScanMeta) => {
      setBusy((n) => n + 1);
      const before = snapshot();
      void addScan(storeId, body, known, undefined, undefined, meta)
        .then((outcome) => {
          if (outcome.kind === 'waiting') {
            say(
              'wait',
              known
                ? t('No connection. {name} waits as Checking and is added once it is back.', {
                    name: known.name,
                  })
                : t('No connection. The item waits as Checking and is added once it is back.'),
            );
            return;
          }
          answered(
            { key: '', body, name: known?.name ?? null, price: null, meta },
            outcome,
            before,
          );
        })
        .finally(() => setBusy((n) => n - 1));
    },
    [storeId, say, answered, snapshot],
  );

  /** Decided 2026-12-12 (owner): one less of a line on the Scan tab; a weighed pack goes whole. */
  const removeOne = useCallback(
    (l: Line) =>
      void queued(async () => {
        try {
          const path = `/client/stores/${storeId}/basket/lines/${l.id}`;
          const res =
            l.scaleLabel || l.quantity <= 1
              ? await del<{ basket: Basket }>(path)
              : await patch<{ basket: Basket }>(path, { quantity: l.quantity - 1 });
          show(res);
          say('ok', t('Removed {name}', { name: l.name }));
        } catch (e) {
          say('error', scanProblem(e));
          basket.reload();
        }
      }),
    [queued, storeId, show, say, basket],
  );

  /**
   * Decided 2026-12-31 (owner): one more of a line without scanning it again. Taps queue up, and
   * each asks for one more than the newest basket holds, so sending it again never adds twice.
   */
  const addOne = useCallback(
    (l: Line) =>
      void queued(async () => {
        const quantity = oneMore(latest.current?.basket.lines ?? [], l.id);
        if (quantity === null) return;
        try {
          show(
            await withRetries(() =>
              patch<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines/${l.id}`, {
                quantity,
              }),
            ),
          );
          say('ok', t('Added {name}', { name: l.name }));
        } catch (e) {
          say('error', scanProblem(e));
          basket.reload();
        }
      }),
    [queued, storeId, show, say, basket],
  );

  const cancelAll = useCallback(
    () =>
      void queued(async () => {
        dropWaiting(storeId);
        try {
          show(await del<{ basket: Basket }>(`/client/stores/${storeId}/basket/lines`));
          say('ok', t('Your basket is empty. Scan an item to start again.'));
        } catch (e) {
          say('error', scanProblem(e));
          basket.reload();
        }
      }),
    [queued, storeId, show, say, basket],
  );

  const onCode = useCallback(
    (code: string, meta: ScanMeta) => {
      const hit = matchCode(catalog, code);
      void add(
        { code },
        hit
          ? { name: hit.name, price: hit.price === null ? null : hit.price * hit.unitsPerScan }
          : null,
        meta,
      );
    },
    [add, catalog],
  );
  const onTile = useCallback(
    (c: Card) =>
      void add({ productId: c.productId, quantity: 1 }, { name: c.name, price: c.price }),
    [add],
  );
  const b = basket.data?.basket;
  const anyLines = Boolean(b?.lines.length) || waiting.length > 0;

  return (
    <div className="stack scan-page">
      <Scanner
        onCode={onCode}
        live
        known={(c) => knownCode(catalog, c)}
        below={<StoreHelp storeId={storeId} store={page.data?.store ?? null} />}
      />
      {note ? (
        <div
          className={`notice${note.kind === 'ok' ? ' ok' : note.kind === 'error' ? ' error' : ''}`}
          role="status"
          data-testid="scan-note"
        >
          {note.text}
        </div>
      ) : null}
      <ErrorNote error={basket.error} />
      {b && anyLines ? (
        <ScannedList
          basket={b}
          waiting={waiting}
          storeId={storeId}
          busy={busy > 0}
          onRemoveOne={removeOne}
          onAddOne={addOne}
          onDropWaiting={(s) => dropWaiting(storeId, s.key)}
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
                    <ProductTile key={c.productId} card={c} onAdd={onTile} busy={busy > 0} />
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
      {b && (b.itemCount > 0 || waiting.length > 0) ? (
        <Link className="pay-bar" href={`/app/basket?store=${storeId}`} data-testid="go-pay">
          <span>
            <span className="muted small">
              {count(b.itemCount, 'item')}
              {waiting.length ? ` · ${t('{n} checking', { n: waiting.length })}` : ''}
            </span>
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
 * Cancel all empties the basket after a second tap. A scan waiting for the connection shows on
 * top as Checking, with its price when the phone knows it, and is not in the total yet.
 * Decided 2026-12-31 (owner): + next to − adds one more without scanning; not on a weighed pack.
 */
function ScannedList({
  basket: b,
  waiting,
  storeId,
  busy,
  onRemoveOne,
  onAddOne,
  onDropWaiting,
  onCancelAll,
}: {
  basket: Basket;
  waiting: PendingScan[];
  storeId: string;
  busy: boolean;
  onRemoveOne: (l: Line) => void;
  onAddOne: (l: Line) => void;
  onDropWaiting: (s: PendingScan) => void;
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
        <CancelAll items={b.itemCount + waiting.length} onConfirm={onCancelAll} busy={busy} />
      </div>
      <div className="scanned-list">
        {[...waiting].reverse().map((s) => {
          const name = s.name ?? ('code' in s.body ? s.body.code : t('Item'));
          return (
            <div key={s.key} className="scanned-row waiting" data-testid="scanned-waiting">
              <span className="scanned-name">{name}</span>
              <b>{s.price !== null ? won(s.price) : ''}</b>
              <span className="scanned-step">
                <button
                  type="button"
                  className="ghost scanned-btn"
                  aria-label={t('Remove {name}', { name })}
                  onClick={() => onDropWaiting(s)}
                  data-testid="scanned-remove-waiting"
                >
                  −
                </button>
                <span className="scanned-qty">{t('Checking…')}</span>
              </span>
            </div>
          );
        })}
        {lines.map((l) => (
          <div key={l.id} className="scanned-row" data-testid="scanned-row">
            <span className="scanned-name">{l.name}</span>
            <b>{won(l.lineTotal)}</b>
            <span className="scanned-step">
              <button
                type="button"
                className="ghost scanned-btn"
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
              <span className="scanned-qty" data-testid="scanned-qty">
                {l.scaleLabel ? t('weighed') : l.quantity}
              </span>
              {hasPlus(l) ? (
                <button
                  type="button"
                  className="ghost scanned-btn"
                  aria-label={t('One more {name}', { name: l.name })}
                  onClick={() => onAddOne(l)}
                  disabled={l.quantity >= MOST_OF_ONE}
                  data-testid="scanned-add"
                >
                  +
                </button>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

/**
 * Decided 2026-12-15 (owner, guest mode): a guest scans in the store this phone opened last and
 * sees each item's price, sales included, from the store's public catalog. A code the store does
 * not have is reported to its admins as a guest's. Buying needs an account for now: Add and Pay
 * ask to sign in.
 */
function GuestScan() {
  const [storeId, setStoreId] = useState<string | null>(() => lastStore());
  useEffect(() => {
    const onStore = (e: Event) => setStoreId((e as CustomEvent<string>).detail);
    window.addEventListener(STORE_EVENT, onStore);
    return () => window.removeEventListener(STORE_EVENT, onStore);
  }, []);
  if (!storeId) return <GuestWelcome />;
  return <GuestInStore key={storeId} storeId={storeId} />;
}

function GuestInStore({ storeId }: { storeId: string }) {
  const base = storePath(storeId, true);
  const page = useLoad(() => get<StorePage>(base), [base]);
  useShowDeals(page.data);
  const catalog = useScanCatalog(storeId, true);
  const [seen, setSeen] = useState<{
    name: string;
    price: number | null;
    was: number | null;
  } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const onCode = useCallback(
    (code: string, meta: ScanMeta) => {
      setProblem(null);
      const hit = matchCode(catalog, code);
      if (hit) {
        setSeen({
          name: hit.name,
          price: hit.price === null ? null : hit.price * hit.unitsPerScan,
          was: null,
        });
        return;
      }
      get<Card>(`${base}/barcodes/${encodeURIComponent(code.trim().slice(0, 64))}`)
        .then((c) => setSeen({ name: c.name, price: c.price, was: c.was }))
        .catch((e: unknown) => {
          setSeen(null);
          setProblem(scanProblem(e, null, code));
          if (unregisteredAnswer(e))
            void reportUnregistered(storeId, code, meta, e, { guest: true });
        });
    },
    [base, catalog, storeId],
  );

  return (
    <div className="stack scan-page" data-testid="guest-scan">
      <Scanner
        onCode={onCode}
        live
        known={(c) => knownCode(catalog, c)}
        below={<StoreHelp storeId={storeId} store={page.data?.store ?? null} guest />}
      />
      {problem ? (
        <div className="notice error" role="status" data-testid="scan-note">
          {problem}
        </div>
      ) : null}
      {seen ? (
        <section className="card guest-price" role="status" data-testid="guest-price">
          <span className="grow">
            <b>{seen.name}</b>
            <span className="price">
              {seen.price === null ? t('No price yet') : won(seen.price)}
              {seen.was ? <span className="was">{won(seen.was)}</span> : null}
            </span>
          </span>
          <button type="button" className="ghost" onClick={askToSignIn} data-testid="guest-add">
            {t('Add')}
          </button>
        </section>
      ) : null}
      <ErrorNote error={page.error} />
      {page.data ? (
        <>
          {page.data.menu.length ? (
            <section className="stack" style={{ gap: 8 }}>
              <div className="section-head">
                <h2>{t('Menu')}</h2>
              </div>
              <div className="menu-grid" data-testid="menu">
                {page.data.menu.map((c) => (
                  <ProductTile key={c.productId} card={c} onAdd={askToSignIn} />
                ))}
              </div>
            </section>
          ) : null}
          {page.data.appSales.length ? (
            <section className="stack" style={{ gap: 8 }}>
              <div className="section-head">
                <h2>{t('App-only prices')}</h2>
              </div>
              <div className="menu-grid">
                {page.data.appSales.map((c) => (
                  <ProductTile key={c.productId} card={c} />
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
      <section className="card stack guest-note" data-testid="guest-note">
        <span>{t('You are looking around as a guest. Scan anything to see its price.')}</span>
        <button type="button" onClick={askToSignIn}>
          {t('Create an account or sign in to buy')}
        </button>
      </section>
    </div>
  );
}

/**
 * Decided 2026-12-16 (owner): what HayPay found when Scan opened: the store the client is in, a
 * store that does not use HayPay yet, or why it could not tell. "Check again" asks once more.
 */
function HereNote({ state, onAgain }: { state: HereState; onAgain: () => void }) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'checking')
    return (
      <span className="muted small" data-testid="here-checking">
        {t('Checking which store you are in…')}
      </span>
    );
  const again = (
    <button type="button" className="link" onClick={onAgain} data-testid="here-again">
      {t('Check again')}
    </button>
  );
  if (state.kind === 'denied')
    return (
      <div className="notice error" data-testid="here-denied">
        {t(
          'Location is off for HayPay. Stores that let you scan only inside need it: allow location, then check again.',
        )}{' '}
        {again}
      </div>
    );
  if (state.kind === 'unavailable')
    return (
      <span className="muted small" data-testid="here-unknown">
        {t('Could not tell which store you are in.')} {again}
      </span>
    );
  const { result } = state;
  if (!result.store)
    return (
      <span className="muted small" data-testid="here-none">
        {t('You are not inside a store right now.')} {again}
      </span>
    );
  if (!result.usesHayPay)
    return (
      <div className="notice" data-testid="here-no-haypay">
        {t(
          'You are at {name}. This store doesn’t use HayPay yet, so you cannot scan here for now.',
          {
            name: result.store.name,
          },
        )}
      </div>
    );
  return (
    <div className="notice ok" data-testid="here-found">
      {result.newlyJoined
        ? t('You are at {name}. You are now connected to it, so you can scan here.', {
            name: result.store.name,
          })
        : t('You are at {name}.', { name: result.store.name })}
    </div>
  );
}
