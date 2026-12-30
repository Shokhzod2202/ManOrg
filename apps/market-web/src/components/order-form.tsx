'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import { OrderReviewSheet } from './order-review-sheet';
import { type SentChange } from './order-changes';
import { PlacedOrderCard, sentNote, usePlacedOrder } from './placed-order';
import { ProductCard } from './product-card';
import { useGoBack } from './top-bar';
import { Scanner } from './scanner';
import { CreditLine } from './store-credit';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { seoulDate, won } from '../lib/format';
import { dayLabel, type Supplier } from '../lib/suppliers';
import { useAction, useDebounced, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';
import { useSmartDefaults } from '../lib/habits';
import { type Draft, loadDrafts, truckChanged } from '../lib/truck';
import {
  orderUnit,
  type SellUnit,
  shownIn,
  startUnit,
  stepped,
  switchedItems,
  toItems,
  type Unit,
} from '../lib/sell-unit';
import { OnBody } from './on-body';

interface Item {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  caseQuantity?: number | null;
  sellUnit?: SellUnit;
  halalStatus: string;
  available: boolean;
  anchorPrice: number | null;
  regularPrice: number | null;
  yourPrice: number | null;
  expiryDate: string | null;
  halalCertUntil: string | null;
  imageUrl: string | null;
  moreImageUrls?: string[];
  sale: { salePrice: number; until: string | null } | null;
  starred: boolean;
  /** The supplier's category for this product (Catalog & Products), if it has one. */
  type?: { id: string; name: string } | null;
}

/** Decided 2026-12-10 (PRM-3): a promotion for this store, its products in order. */
interface Promoted {
  id: string;
  title: string;
  note: string | null;
  productIds: string[];
}

/** What a line needs for the total and the review: from the catalog or from the truck. */
type Named = { name: string; yourPrice: number | null; caseQuantity?: number | null };

/** The lines as one string, to tell whether they changed since the truck last saved them. */
const keyOf = (qty: Record<string, number>) =>
  JSON.stringify(
    Object.entries(qty)
      .filter(([, n]) => n > 0)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

/**
 * Decided 2026-12-08 (owner): ordering is the supplier's catalog and nothing else. Search (or scan)
 * at the top, starred products first, a quantity on each card. The total and Review sit in a small
 * pill that floats above the tabs, centred and only as wide as its text, so the products stay in
 * view (owner, 2026-12-08: the full-width bar covered too much). The delivery day starts on the next open
 * one and is changed in the review sheet, where the order is placed. The server checks the day,
 * the cut-off and the minimum again.
 *
 * The truck (decided 2026-12-08, owner): the order on the truck for this supplier opens here.
 * Leaving with unsaved lines asks: Save on truck, Discard (red) or Keep ordering. Tapping the truck
 * saves without asking; the browser's own back saves too, so nothing is lost.
 */
export function OrderForm({
  supplier,
  onPlaced,
  openReview = false,
}: {
  supplier: Supplier;
  /** Called after the order is placed; without it the page goes to the orders list. */
  onPlaced?: () => void;
  /** Opens the review sheet once the saved order is loaded (from the truck's Order button). */
  openReview?: boolean;
}) {
  const router = useRouter();
  const goBack = useGoBack();
  const supplierId = supplier.organization.id;
  const distributor = supplier.organization.type === 'distributor';
  const openDays = supplier.nextDeliveryDays.filter((d) => d.open);
  const [date, setDate] = useState(distributor ? (openDays[0]?.date ?? '') : seoulDate(1));
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [onlyStarred, setOnlyStarred] = useState(false);
  /** Decided 2026-12-15 (owner): '' every category, 'none' no category, else a category id. */
  const [cat, setCat] = useState('');
  const catalog = useLoad(
    () =>
      get<{ items: Item[]; promotions?: Promoted[] }>(
        `/market/suppliers/${supplierId}/catalog?q=${encodeURIComponent(query)}`,
      ),
    [supplierId, query],
  );
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const starred = (i: Item) => stars[i.id] ?? i.starred;
  const [qty, setQty] = useState<Record<string, number>>({});
  const [names, setNames] = useState<Record<string, Named>>({});
  /** Decided 2026-12-08 (owner): the box or item switch each card is on, once changed. */
  const [units, setUnits] = useState<Record<string, Unit>>({});
  const unitOf = (i: Item): Unit =>
    units[i.id] ?? startUnit(orderUnit(i.caseQuantity, i.sellUnit), i.caseQuantity, qty[i.id]);
  const [reviewing, setReviewing] = useState(false);
  const act = useAction();
  /**
   * Decided 2026-12-14 (owner): the order already placed for the chosen day. While it stands, new
   * products are added to it (or it is changed) instead of placing a second order.
   */
  const placed = usePlacedOrder(supplierId, date);
  const [placedFolded, setPlacedFolded] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // The truck: the saved order for this supplier, and the lines as they were saved.
  const [draftId, setDraftId] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState(keyOf({}));
  const [ready, setReady] = useState(false);
  /** Where the person was going when asked to save or discard; null is the back arrow. */
  const [leaving, setLeaving] = useState<{ link: HTMLAnchorElement | null } | null>(null);
  const saving = useAction();
  const dirty = ready && keyOf(qty) !== savedKey;

  useEffect(() => {
    let live = true;
    loadDrafts()
      .then((r) => {
        const d: Draft | undefined = r.items.find((x) => x.supplier.id === supplierId);
        if (!live || !d) return;
        const q = Object.fromEntries(d.lines.map((l) => [l.productId, l.quantity]));
        setQty(q);
        setNames(
          Object.fromEntries(
            d.lines.map((l) => [l.productId, { name: l.name, yourPrice: l.unitPrice }]),
          ),
        );
        const day = d.deliveryDate;
        if (day && (distributor ? openDays.some((o) => o.date === day) : day >= seoulDate()))
          setDate(day);
        setDraftId(d.id);
        setSavedKey(keyOf(q));
        if (openReview && d.lines.length) setReviewing(true);
      })
      .catch(() => undefined)
      .finally(() => live && setReady(true));
    return () => {
      live = false;
    };
    // Loaded once per supplier.
  }, [supplierId]);

  useEffect(() => {
    if (!reviewing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setReviewing(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reviewing]);

  const lines = Object.entries(qty).filter(([, n]) => n > 0);
  const total = useMemo(
    () => lines.reduce((s, [id, n]) => s + (names[id]?.yourPrice ?? 0) * n, 0),
    [lines, names],
  );
  /** "2 boxes · " before the items in the review, when the line is whole boxes. */
  const boxesOf = (id: string, n: number) => {
    const box = names[id]?.caseQuantity;
    if (!box || n % box !== 0 || units[id] === 'item') return '';
    const b = n / box;
    return `${b === 1 ? t('1 box') : t('{n} boxes', { n: b })} · `;
  };
  const min = supplier.terms.minOrderValue ?? null;
  const short = min !== null && total < min;

  /** Saves the lines on the truck (no lines takes the order off it). */
  async function saveOnTruck(): Promise<boolean> {
    const now = Object.entries(qty).filter(([, n]) => n > 0);
    const r = await saving.run(() =>
      put<{ draft: Draft | null }>(`/market/order-drafts/${supplierId}`, {
        lines: now.map(([productId, quantity]) => ({
          productId,
          quantity,
          name: names[productId]?.name ?? '?',
          unitPrice: names[productId]?.yourPrice ?? null,
        })),
        deliveryDate: date || null,
      }),
    );
    if (!r) return false;
    setDraftId(r.draft?.id ?? null);
    setSavedKey(keyOf(qty));
    truckChanged();
    return true;
  }

  /** Throws the order away: off the truck, and the lines emptied. */
  async function discard(): Promise<boolean> {
    if (draftId) {
      const r = await saving.run(() =>
        post(`/market/order-drafts/${draftId}/discard`, { reason: 'discarded' }),
      );
      if (r === undefined) return false;
      truckChanged();
    }
    setDraftId(null);
    setQty({});
    setSavedKey(keyOf({}));
    return true;
  }

  /** Decided 2026-12-13 (owner): Cancel all in Review order takes every product out. */
  async function cancelAll() {
    const n = Object.values(qty).filter((x) => x > 0).length;
    if (!window.confirm(t('Take all {n} products out of this order?', { n }))) return;
    if (!(await discard())) return;
    setUnits({});
    setReviewing(false);
  }

  // Event handlers read the latest values through this ref.
  const latest = useRef({ dirty, saveOnTruck, done: false });
  latest.current.dirty = dirty;
  latest.current.saveOnTruck = saveOnTruck;

  // Goes once: a second tap on Save on truck must not step back two pages. A link is followed by
  // tapping it again, so Next adds the base path (/store on haydar.store) exactly once; rebuilding
  // the address from the link's href doubled it into /store/store/... (owner report, 2026-12-09).
  const go = (to: HTMLAnchorElement | 'truck' | null) => {
    if (latest.current.done) return;
    latest.current.done = true;
    setLeaving(null);
    if (to === null) goBack();
    else if (to === 'truck') router.push('/app/truck');
    else to.click();
  };

  // Leaving by a link or the back arrow with unsaved lines asks first; the truck saves at once.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (latest.current.done || !latest.current.dirty) return;
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = (e.target as Element | null)?.closest('a[href], [data-testid="back"]');
      if (!el) return;
      const link = el instanceof HTMLAnchorElement ? el : null;
      if (link) {
        if (link.target === '_blank') return;
        const url = new URL(link.href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname + url.search === window.location.pathname + window.location.search) return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (el.getAttribute('data-testid') === 'truck') {
        void latest.current.saveOnTruck().then((ok) => ok && go('truck'));
        return;
      }
      setLeaving({ link });
    };
    const onUnload = (e: BeforeUnloadEvent) => {
      if (latest.current.dirty) e.preventDefault();
    };
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onUnload);
    };
    // go and router are stable for this form's life.
  }, []);

  // Gone another way (the browser's back, another tab of the supplier page): saved on the truck.
  useEffect(
    () => () => {
      if (latest.current.dirty && !latest.current.done) void latest.current.saveOnTruck();
    },
    [],
  );

  /** Sets a line in items (boxes are counted as their items). */
  const setLine = (i: Item, n: number) => {
    setNames({ ...names, [i.id]: i });
    setQty({ ...qty, [i.id]: Math.max(0, Math.floor(n)) });
  };

  /**
   * Decided 2026-12-10 (owner): smart defaults. What this store usually orders from this supplier
   * shows as a grey number in each untouched box: ✓ makes it the real quantity (bold, with a short
   * glow), ✕ sets 0, typing replaces it. A guess is never part of the order until it is accepted.
   */
  const smart = useSmartDefaults();
  const usual = useLoad(
    () =>
      smart && date
        ? get<{ items: { productId: string; quantity: number }[] }>(
            `/market/suppliers/${supplierId}/usual?date=${date}`,
          ).catch(() => null)
        : Promise.resolve(null),
    [supplierId, date, smart],
  );
  const guesses = useMemo(
    () => new Map((usual.data?.items ?? []).map((g) => [g.productId, g.quantity])),
    [usual.data],
  );
  const guessFor = (i: Item) =>
    ready && i.available && qty[i.id] === undefined ? guesses.get(i.id) : undefined;
  const [glow, setGlow] = useState<Record<string, boolean>>({});
  const accept = (list: Item[]) => {
    const add = list.filter((i) => guessFor(i) !== undefined);
    if (!add.length) return;
    setNames((n) => ({ ...n, ...Object.fromEntries(add.map((i) => [i.id, i])) }));
    setQty((q) => ({ ...q, ...Object.fromEntries(add.map((i) => [i.id, guessFor(i)!])) }));
    const on = Object.fromEntries(add.map((i) => [i.id, true]));
    setGlow((g) => ({ ...g, ...on }));
    window.setTimeout(
      () => setGlow((g) => ({ ...g, ...Object.fromEntries(add.map((i) => [i.id, false])) })),
      1600,
    );
  };
  const switchUnit = (i: Item, to: Unit) => {
    setUnits({ ...units, [i.id]: to });
    if (qty[i.id]) setLine(i, switchedItems(qty[i.id]!, to, i.caseQuantity));
  };

  async function toggleStar(i: Item) {
    const next = !starred(i);
    setStars({ ...stars, [i.id]: next });
    try {
      await put(`/market/suppliers/${supplierId}/catalog/${i.id}/star`, { starred: next });
    } catch {
      setStars((s) => ({ ...s, [i.id]: !next }));
    }
  }

  /** The picked products went to the placed order: off the truck, and the lines emptied. */
  async function afterChange(r: SentChange) {
    setSent(sentNote(r, supplier.organization.name));
    void placed.reload();
    if (!reviewing) return;
    setReviewing(false);
    if (draftId)
      await post(`/market/order-drafts/${draftId}/discard`, { reason: 'placed' }).catch(
        () => undefined,
      );
    truckChanged();
    setDraftId(null);
    setQty({});
    setSavedKey(keyOf({}));
  }

  async function place() {
    setSent(null);
    const ok = await act.run(() =>
      post('/orders', {
        providerId: supplierId,
        deliveryDate: date,
        lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (!ok) {
      // Placed meanwhile (another phone, the supplier's reminder): show that order instead.
      void placed.reload();
      return;
    }
    setReviewing(false);
    // Placed: off the truck (kept as placed, not discarded).
    if (draftId)
      await post(`/market/order-drafts/${draftId}/discard`, { reason: 'placed' }).catch(
        () => undefined,
      );
    truckChanged();
    setDraftId(null);
    setSavedKey(keyOf({}));
    if (onPlaced) {
      setQty({});
      onPlaced();
    } else {
      latest.current.done = true;
      router.push('/app/invoices');
    }
  }

  return (
    <div className="stack order-form">
      {sent ? (
        <div className="notice ok" data-testid="placed-sent">
          {sent}
        </div>
      ) : null}
      {placed.order && !reviewing ? (
        placedFolded ? (
          <div className="notice row between" data-testid="placed-folded">
            <span className="small">
              <b>{t('Order is Already Placed!')}</b>{' '}
              {t('Products you add now go to your order for {day}.', {
                day: dayLabel(placed.order.deliveryDate),
              })}
            </span>
            <button type="button" className="ghost small" onClick={() => setPlacedFolded(false)}>
              {t('Show order')}
            </button>
          </div>
        ) : (
          <PlacedOrderCard
            order={placed.order}
            boxOf={(id) => names[id]?.caseQuantity}
            onAddProducts={() => {
              setPlacedFolded(true);
              searchRef.current?.focus();
            }}
            onSent={(r) => void afterChange(r)}
          />
        )
      ) : null}
      <div className="order-search">
        <span className="order-search-box">
          <Icon name="search" size={18} />
          <input
            ref={searchRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('Search name, code or barcode')}
            aria-label={t('Search the catalog')}
            enterKeyHint="search"
          />
        </span>
        <Scanner compact onCode={(c) => setQ(c)} />
      </div>
      <Loaded
        state={catalog}
        isEmpty={(d) => !d.items.length}
        empty={q ? t('No products match.') : t('This supplier has no products yet.')}
      >
        {(d) => {
          const count = d.items.filter(starred).length;
          // Decided 2026-12-15 (owner): the supplier's own categories (as in its Catalog &
          // Products), in the order its catalog lists them, with how many products each holds.
          const cats = categoriesOf(d.items);
          const uncategorized = d.items.filter((i) => !i.type).length;
          const inCat = (i: Item) => cat === '' || (cat === 'none' ? !i.type : i.type?.id === cat);
          const shown = [...d.items]
            .filter((i) => !onlyStarred || starred(i))
            .filter(inCat)
            .sort((a, b) => Number(starred(b)) - Number(starred(a)));
          const guessed = d.items.filter((i) => guessFor(i) !== undefined);
          const byId = new Map(d.items.map((i) => [i.id, i]));
          return (
            <>
              {!q
                ? (d.promotions ?? []).map((p) => {
                    const list = p.productIds
                      .map((id) => byId.get(id))
                      .filter((i): i is Item => !!i && i.available);
                    if (!list.length) return null;
                    return (
                      <section
                        key={p.id}
                        className="promoted card stack"
                        data-testid="promoted"
                        aria-label={t('Promoted for you')}
                      >
                        <div>
                          <span className="muted small">{t('Promoted for you')}</span>
                          <h3 style={{ margin: 0 }}>{p.title}</h3>
                          {p.note ? <span className="small">{p.note}</span> : null}
                        </div>
                        <div className="promoted-row">
                          {list.map((i) => {
                            const unit = unitOf(i);
                            const items = qty[i.id] ?? 0;
                            const box =
                              i.caseQuantity && i.yourPrice != null
                                ? i.yourPrice * i.caseQuantity
                                : null;
                            return (
                              <div key={i.id} className="promoted-card" data-testid="promoted-card">
                                {i.imageUrl ? (
                                  <img src={i.imageUrl} alt="" width={96} height={96} />
                                ) : (
                                  <span className="promoted-noimg">
                                    <Icon name="stock" size={28} />
                                  </span>
                                )}
                                <b className="small">{i.name}</b>
                                <span className="small">
                                  {i.sale && i.regularPrice != null ? (
                                    <s className="muted">{won(i.regularPrice)}</s>
                                  ) : null}{' '}
                                  {box != null && unit === 'box'
                                    ? t('{price} a box', { price: won(box) })
                                    : won(i.yourPrice)}
                                </span>
                                <button
                                  type="button"
                                  className={items ? 'ghost small' : 'small'}
                                  onClick={() => {
                                    const next = stepped(items, 1, unit, i.caseQuantity);
                                    setLine(i, next);
                                    void post(
                                      `/market/suppliers/${supplierId}/promotions/${p.id}/added`,
                                      { productId: i.id, quantity: next - items },
                                    ).catch(() => undefined);
                                  }}
                                  data-testid="promoted-add"
                                >
                                  {items
                                    ? t('{n} added · add more', {
                                        n: shownIn(items, unit, i.caseQuantity),
                                      })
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
              {guessed.length ? (
                <div className="notice small row between" data-testid="usual-bar">
                  <span>
                    {t('✨ Grey numbers are what you usually order. ✓ adds one, ✕ skips it.')}
                  </span>
                  <button type="button" onClick={() => accept(guessed)} data-testid="usual-all">
                    {t('Add all usual ({n})', { n: guessed.length })}
                  </button>
                </div>
              ) : null}
              {cats.length ? (
                <div
                  className="chip-scroll"
                  role="group"
                  aria-label={t('Category')}
                  data-testid="supplier-cat-chips"
                >
                  <button
                    type="button"
                    className={`chip-btn${cat === '' ? ' on' : ''}`}
                    aria-pressed={cat === ''}
                    onClick={() => setCat('')}
                  >
                    {t('All')} <span className="chip-n">{d.items.length}</span>
                  </button>
                  {cats.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`chip-btn${cat === c.id ? ' on' : ''}`}
                      aria-pressed={cat === c.id}
                      onClick={() => setCat(cat === c.id ? '' : c.id)}
                    >
                      {c.name} <span className="chip-n">{c.n}</span>
                    </button>
                  ))}
                  {uncategorized ? (
                    <button
                      type="button"
                      className={`chip-btn${cat === 'none' ? ' on' : ''}`}
                      aria-pressed={cat === 'none'}
                      onClick={() => setCat(cat === 'none' ? '' : 'none')}
                    >
                      {t('No category')} <span className="chip-n">{uncategorized}</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
              {count ? (
                <div className="chips" role="group" aria-label={t('Show')}>
                  <button
                    type="button"
                    className={`chip-btn${onlyStarred ? '' : ' on'}`}
                    aria-pressed={!onlyStarred}
                    onClick={() => setOnlyStarred(false)}
                  >
                    {t('All')}
                  </button>
                  <button
                    type="button"
                    className={`chip-btn${onlyStarred ? ' on' : ''}`}
                    aria-pressed={onlyStarred}
                    onClick={() => setOnlyStarred(true)}
                  >
                    <Icon name="star" size={16} filled /> {t('Starred ({n})', { n: count })}
                  </button>
                </div>
              ) : null}
              {!shown.length ? (
                <p className="muted small" style={{ margin: 0 }}>
                  {t('No products here.')}
                </p>
              ) : null}
              <div className="catalog-grid">
                {shown.map((i) => {
                  const allowed = orderUnit(i.caseQuantity, i.sellUnit);
                  const unit = unitOf(i);
                  const items = qty[i.id] ?? 0;
                  const boxPrice =
                    i.caseQuantity && i.yourPrice != null ? i.yourPrice * i.caseQuantity : null;
                  return (
                    <ProductCard
                      key={i.id}
                      p={i}
                      price={i.yourPrice}
                      was={i.sale ? i.regularPrice : i.anchorPrice}
                      testId={`item-${i.name}`}
                      side={
                        allowed === 'item' ? null : (
                          <div className="unit-side" data-testid="unit">
                            {allowed === 'both' ? (
                              <div
                                className="unit-switch"
                                role="group"
                                aria-label={t('Order {name} by', { name: i.name })}
                              >
                                {(['box', 'item'] as const).map((u) => (
                                  <button
                                    key={u}
                                    type="button"
                                    className={unit === u ? 'on' : ''}
                                    aria-pressed={unit === u}
                                    onClick={() => switchUnit(i, u)}
                                  >
                                    {u === 'box' ? t('Box') : t('Item')}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="unit-only">{t('By the box')}</span>
                            )}
                            {unit === 'box' ? (
                              <span className="muted small unit-box">
                                <span>{t('{n} items', { n: i.caseQuantity! })}</span>
                                {boxPrice != null ? (
                                  <b>{t('{price} a box', { price: won(boxPrice) })}</b>
                                ) : null}
                              </span>
                            ) : null}
                          </div>
                        )
                      }
                    >
                      <button
                        type="button"
                        className={`star-btn${starred(i) ? ' on' : ''}`}
                        aria-pressed={starred(i)}
                        aria-label={
                          starred(i)
                            ? t('Unstar {name}', { name: i.name })
                            : t('Star {name}', { name: i.name })
                        }
                        onClick={() => void toggleStar(i)}
                      >
                        <Icon name="star" size={20} filled={starred(i)} />
                      </button>
                      {guessFor(i) !== undefined ? (
                        <span className="stepper guess" data-testid="guess">
                          <button
                            type="button"
                            className="ghost guess-no"
                            aria-label={t('Skip {name}', { name: i.name })}
                            onClick={() => setLine(i, 0)}
                          >
                            ✕
                          </button>
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            aria-label={t('Usual quantity of {name}', { name: i.name })}
                            placeholder={String(shownIn(guessFor(i)!, unit, i.caseQuantity))}
                            value=""
                            onChange={(e) =>
                              setLine(i, toItems(Number(e.target.value) || 0, unit, i.caseQuantity))
                            }
                          />
                          <button
                            type="button"
                            className="guess-yes"
                            aria-label={t('Use the usual for {name}', { name: i.name })}
                            onClick={() => accept([i])}
                          >
                            ✓
                          </button>
                        </span>
                      ) : i.available ? (
                        <span className={`stepper${glow[i.id] ? ' glow' : ''}`}>
                          <button
                            type="button"
                            className="ghost"
                            aria-label={`Fewer ${i.name}`}
                            onClick={() => setLine(i, stepped(items, -1, unit, i.caseQuantity))}
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            aria-label={
                              unit === 'box'
                                ? t('Boxes of {name}', { name: i.name })
                                : t('Quantity of {name}', { name: i.name })
                            }
                            value={qty[i.id] ? shownIn(items, unit, i.caseQuantity) : ''}
                            onChange={(e) =>
                              setLine(i, toItems(Number(e.target.value) || 0, unit, i.caseQuantity))
                            }
                          />
                          <button
                            type="button"
                            aria-label={`More ${i.name}`}
                            onClick={() => setLine(i, stepped(items, 1, unit, i.caseQuantity))}
                          >
                            +
                          </button>
                        </span>
                      ) : null}
                    </ProductCard>
                  );
                })}
              </div>
            </>
          );
        }}
      </Loaded>

      {lines.length && !reviewing ? (
        <button
          type="button"
          className="order-pill"
          onClick={() => setReviewing(true)}
          data-testid="review-open"
          aria-label={t('Review order')}
        >
          <span className="order-pill-count">{lines.length}</span>
          <b>{won(total)}</b>
          <span className="order-pill-go">
            {t('Review')} <Icon name="right" size={16} />
          </span>
        </button>
      ) : null}

      {reviewing ? (
        <OrderReviewSheet
          label={t('Review order')}
          onClose={() => setReviewing(false)}
          head={
            <>
              <div className="row between">
                <b style={{ fontSize: '1.2rem' }}>{t('Review order')}</b>
                <span className="row" style={{ gap: 4 }}>
                  {/* Decided 2026-12-13 (owner): one tap empties the order (after a check), and it
                      comes off the truck too. Nothing is placed or deleted on the server. */}
                  <button
                    type="button"
                    className="ghost danger-text small"
                    disabled={act.busy || saving.busy}
                    data-testid="cancel-all"
                    onClick={() => void cancelAll()}
                  >
                    {t('Cancel all')}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('Close')}
                    onClick={() => setReviewing(false)}
                  >
                    ✕
                  </button>
                </span>
              </div>
              <label>
                {t('Delivery day')}
                {distributor ? (
                  openDays.length ? (
                    <select value={date} onChange={(e) => setDate(e.target.value)}>
                      {openDays.slice(0, 10).map((d) => (
                        <option key={d.date} value={d.date}>
                          {t('{day} · order by {date} {time}', {
                            day: dayLabel(d.date),
                            date: dayLabel(d.orderBy.date),
                            time: d.orderBy.time,
                          })}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="notice error">
                      {t('This supplier has no delivery days for you yet.')}
                    </span>
                  )
                ) : (
                  <input
                    type="date"
                    value={date}
                    min={seoulDate()}
                    onChange={(e) => setDate(e.target.value)}
                  />
                )}
              </label>
            </>
          }
          foot={
            <>
              <div className="row between">
                <b>{t('Total')}</b>
                <b>{won(total)}</b>
              </div>
              {min !== null && !placed.order ? (
                <div className={`notice ${short ? 'error' : 'ok'}`}>
                  {short
                    ? t('The smallest order is {min}. Add {min2} more.', {
                        min: won(min),
                        min2: won(min - total),
                      })
                    : t('Over the {min} minimum.', { min: won(min) })}
                </div>
              ) : null}
              {distributor && !placed.order ? (
                <CreditLine supplierId={supplierId} total={total} />
              ) : null}
              {placed.order ? null : (
                <>
                  <ErrorNote error={act.error} />
                  <button
                    data-testid="place-order"
                    disabled={act.busy || short || !date || placed.loading}
                    onClick={() => void place()}
                  >
                    {act.busy ? t('Placing…') : t('Place order')}
                  </button>
                </>
              )}
            </>
          }
        >
          {placed.order ? (
            <>
              <PlacedOrderCard
                order={placed.order}
                adding={lines.map(([productId, quantity]) => ({
                  productId,
                  quantity,
                  productName: names[productId]?.name ?? '?',
                }))}
                boxOf={(id) => names[id]?.caseQuantity}
                onSent={(r) => void afterChange(r)}
              />
              <b>{t('New products to add')}</b>
            </>
          ) : null}
          <div className="list" style={{ padding: 0 }}>
            {lines.map(([id, n]) => (
              <div key={id} className="list-row" data-testid="review-line">
                <span className="grow">
                  <b>{names[id]?.name}</b>
                  <span className="muted small">
                    {boxesOf(id, n)}
                    {n} × {won(names[id]?.yourPrice)}
                  </span>
                </span>
                <b>{won((names[id]?.yourPrice ?? 0) * n)}</b>
              </div>
            ))}
          </div>
        </OrderReviewSheet>
      ) : null}

      {leaving ? (
        <OnBody>
          <div className="sheet-wrap" onClick={() => setLeaving(null)}>
            <div
              className="sheet stack confirm-sheet"
              role="dialog"
              aria-modal="true"
              aria-label={t('Leave this order?')}
              onClick={(e) => e.stopPropagation()}
              data-testid="leave"
            >
              <span className="grab" aria-hidden />
              <b style={{ fontSize: '1.2rem' }}>{t('Leave this order?')}</b>
              <span className="muted">
                {t('{n} lines · {total}', { n: lines.length, total: won(total) })}
              </span>
              <ErrorNote error={saving.error} />
              <button
                type="button"
                disabled={saving.busy}
                data-testid="save-truck"
                onClick={() => void saveOnTruck().then((ok) => ok && go(leaving.link))}
              >
                <Icon name="truckOpen" size={20} /> {t('Save on truck')}
              </button>
              <button
                type="button"
                className="danger"
                disabled={saving.busy}
                data-testid="discard-order"
                onClick={() => void discard().then((ok) => ok && go(leaving.link))}
              >
                {t('Discard')}
              </button>
              <button type="button" className="ghost" onClick={() => setLeaving(null)}>
                {t('Keep ordering')}
              </button>
            </div>
          </div>
        </OnBody>
      ) : null}
    </div>
  );
}

/** The categories in a catalog, in the order it lists them, each with its product count. */
export function categoriesOf(
  items: { type?: { id: string; name: string } | null }[],
): { id: string; name: string; n: number }[] {
  const out = new Map<string, { id: string; name: string; n: number }>();
  for (const i of items) {
    if (!i.type) continue;
    const c = out.get(i.type.id);
    if (c) c.n += 1;
    else out.set(i.type.id, { id: i.type.id, name: i.type.name, n: 1 });
  }
  return [...out.values()];
}
