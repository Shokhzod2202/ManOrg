'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Chat, useChatUnread } from '../../../../../../components/chat';
import { Icon } from '../../../../../../components/icons';
import { OrderReviewSheet } from '../../../../../../components/order-review-sheet';
import { PosBadge, type StockStatus } from '../../../../../../components/pos-badge';
import { OwnOrderShare } from '../../../../../../components/own-order-share';
import { ProductCard } from '../../../../../../components/product-card';
import { Scanner } from '../../../../../../components/scanner';
import {
  SupplierHead,
  type SupplierTab,
  SupplierTabs,
} from '../../../../../../components/supplier-page';
import { type SupplierAccessState } from '../../../../../../components/supplier-access';
import { OwnSupplierDocs } from '../../../../../../components/own-supplier-docs';
import { OwnSupplierMoney } from '../../../../../../components/own-supplier-money';
import { OwnSupplierOrders } from '../../../../../../components/own-supplier-orders';
import { CategoryChips } from '../../../../../../components/supplier-categories';
import { ShowMore, useParts } from '../../../../../../components/show-more';
import { ErrorNote, Loaded, PageHead } from '../../../../../../components/ui';
import { get, patch, post, put } from '../../../../../../lib/api';
import { seoulDate, won } from '../../../../../../lib/format';
import {
  type OwnSold,
  type OwnUnit,
  ownPrice,
  supplierNamed,
  switchedOwn,
} from '../../../../../../lib/own-items';
import { mark, t } from '../../../../../../lib/i18n';
import {
  type CatFilter,
  inCategory,
  type SupplierCategory,
} from '../../../../../../lib/supplier-categories';
import { useSmartDefaults } from '../../../../../../lib/habits';
import { type Draft, loadDrafts, truckChanged } from '../../../../../../lib/truck';
import { useSession } from '../../../../../../lib/session';
import { useAction, useLoad } from '../../../../../../lib/use-load';

interface Item extends OwnSold {
  id: string;
  stockStatus?: StockStatus;
  /** What the supplier calls it; the store's own name when it saved none (issue 164). */
  name: string;
  ownName: string;
  barcode: string | null;
  imageUrl: string | null;
  /** The small copy the list shows; null when there is none yet. */
  thumbnailUrl: string | null;
  /** Decided 2026-12-29 (issue 166): one of the supplier's own categories; null is Other. */
  categoryId?: string | null;
  starred?: boolean;
  archived: boolean;
}
/** What the store usually orders of an item, in the unit it is ordered in now. */
interface Usual {
  itemId: string;
  unit: OwnUnit;
  quantity: number;
}
interface Supplier {
  id: string;
  name: string;
  logoUrl?: string | null;
  mergedInto?: { id: string; name: string | null } | null;
  archived: boolean;
  /** The store's POS (issue 209). */
  posName?: string | null;
  categories?: SupplierCategory[];
  items: Item[];
}
type SupplierAsSent = Omit<Supplier, 'items'> & {
  items: (Omit<Item, 'ownName'> & { supplierName: string | null })[];
};
interface OrderSummary {
  id: string;
  status: 'placed' | 'cancelled' | 'received';
}
interface OrderDetail {
  id: string;
  number: number;
  pickupOn: string;
  note: string | null;
  status: 'placed' | 'cancelled' | 'received';
  sharePath: string | null;
  version: number;
  lines: { itemId: string; quantity: number; unit: OwnUnit }[];
}

type Tab = 'order' | 'invoices' | 'finance' | 'chat' | 'documents';
const TABS: SupplierTab<Tab>[] = [
  ['order', mark('Order'), 'tag'],
  ['invoices', mark('Invoices'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
  ['documents', mark('Documents'), 'doc'],
];

/** Cards drawn at a time on a long list. */
const PART = 40;

/** The lines as one string, to tell whether they changed since the truck last saved them. */
const keyOf = (qty: Record<string, number>, units: Record<string, OwnUnit>) =>
  JSON.stringify(
    Object.entries(qty)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => [id, `${n} ${units[id] ?? ''}`] as const)
      .sort(([a], [b]) => a.localeCompare(b)),
  );

export default function OrderFromOwnSupplier() {
  return (
    <Suspense>
      <OrderForm />
    </Suspense>
  );
}

/**
 * Decided 2026-12-13 (owner): ordering from one of the store's own suppliers, like from a
 * distributor: a quantity for each item on its list and a pickup day. "Repeat last order" fills in
 * the quantities of the newest order that was not cancelled. With ?edit= it changes a placed order.
 *
 * Decided 2026-12-13 (owner, later the same day): it looks and works like a connected supplier's
 * catalog: search or scan at the top, a card with a − / + stepper for each item, the total in the
 * floating pill, and Review order in a sheet with the pickup day, the lines, a note and Cancel all.
 * The sheet ends with "Order and generate": it places the order and shows the order's link (its
 * no-sign-in page) to copy or share with the real supplier, without leaving the sheet.
 *
 * Decided 2026-12-27 (owner): items added from Scan wait on the truck, so this page opens with what
 * is on the truck for this supplier. Leaving with a changed order keeps it on the truck, and
 * placing it takes it off. ?review=1 (the truck's Place order) opens the review.
 *
 * Decided 2026-12-29 (owner, issue 167): a tap on a Manual supplier opens this page, as it does for
 * a connected one. The gear opens its settings, and the Invoices tab (?tab=invoices) lists its
 * orders. What was picked stays while another tab is open.
 */
function OrderForm() {
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const editId = search.get('edit');
  const openReview = search.get('review') === '1';
  const router = useRouter();
  const supplier = useLoad(
    () =>
      get<SupplierAsSent>(`/market/custom-suppliers/${id}`).then((s): Supplier => ({
        ...s,
        items: s.items.map(supplierNamed),
      })),
    [id],
  );
  // Decided 2026-12-29 (owner, issue 167): the real supplier, when it looks after this list.
  const access = useLoad(
    () => get<SupplierAccessState>(`/market/custom-suppliers/${id}/access`),
    [id],
  ).data?.access;
  const keeper = access?.status === 'active' ? access.organization.name : null;
  const keeperId = access?.status === 'active' ? access.organization.id : null;
  const chat = useChatUnread(keeperId);
  const act = useAction();
  const [qty, setQty] = useState<Record<string, number>>({});
  /** Decided 2026-12-29 (issue 163): box or piece, for each item sold both ways, once chosen. */
  const [units, setUnits] = useState<Record<string, OwnUnit>>({});
  const { org } = useSession();
  // What is owed and paid is for admins, not Managers (decided 2026-12-26, owner).
  // Chat is there while the supplier looks after the page: someone reads it.
  const tabs = TABS.filter(([k]) =>
    k === 'finance' ? org?.role === 'admin' : k === 'chat' ? keeperId !== null : true,
  );
  const [picked, setTab] = useState<Tab>((search.get('tab') as Tab | null) ?? 'order');
  const tab: Tab = tabs.some(([k]) => k === picked) ? picked : 'order';
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CatFilter>('');
  const [pickupOn, setPickupOn] = useState(seoulDate(1));
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<OrderDetail | null>(null);
  const [repeatNote, setRepeatNote] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  /** The order just placed with Order and generate, shown in the sheet with its link. */
  const [placed, setPlaced] = useState<OrderDetail | null>(null);
  const supplierName = supplier.data?.name ?? '';
  /** The truck: the saved order for this supplier; null until it is known what was saved. */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);

  useEffect(() => {
    if (editId) return;
    let live = true;
    loadDrafts()
      .then((r) => {
        if (!live) return;
        const d: Draft | undefined = r.items.find((x) => x.supplier.id === id);
        const saved = Object.fromEntries((d?.lines ?? []).map((l) => [l.productId, l.quantity]));
        const by: Record<string, OwnUnit> = {};
        for (const l of d?.lines ?? []) if (l.unit) by[l.productId] = l.unit;
        setSavedKey(keyOf(saved, by));
        if (!d) return;
        setDraftId(d.id);
        // Anything already typed here stands.
        setQty((typed) => ({ ...saved, ...typed }));
        setUnits((typed) => ({ ...by, ...typed }));
        if (d.deliveryDate && d.deliveryDate >= seoulDate()) setPickupOn(d.deliveryDate);
        if (openReview) setReviewing(true);
      })
      // Without knowing what is on the truck nothing is saved over it.
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // Loaded once per supplier.
  }, [id, editId]);

  const fill = (o: OrderDetail) => {
    setQty(Object.fromEntries(o.lines.map((l) => [l.itemId, l.quantity])));
    setUnits(Object.fromEntries(o.lines.map((l) => [l.itemId, l.unit])));
  };

  useEffect(() => {
    if (!editId) return;
    void act.run(async () => {
      const o = await get<OrderDetail>(`/market/custom-supplier-orders/${editId}`);
      setEditing(o);
      fill(o);
      setPickupOn(o.pickupOn);
      setNote(o.note ?? '');
    });
    // Load the order being changed once.
  }, [editId]);

  useEffect(() => {
    if (!reviewing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reviewing, placed]);

  const repeat = () =>
    void act.run(async () => {
      const list = await get<{ items: OrderSummary[] }>(`/market/custom-suppliers/${id}/orders`);
      const last = list.items.find((o) => o.status !== 'cancelled');
      if (!last) {
        setRepeatNote(t('No earlier order to repeat.'));
        return;
      }
      const o = await get<OrderDetail>(`/market/custom-supplier-orders/${last.id}`);
      fill(o);
      setRepeatNote(t('Filled in from order #{n}.', { n: o.number }));
    });

  /** Decided 2026-12-29 (owner, issue 167): starred items first, as at a connected supplier. */
  const [stars, setStars] = useState<Record<string, boolean>>({});
  const [onlyStarred, setOnlyStarred] = useState(false);
  const starred = (i: Item) => stars[i.id] ?? i.starred ?? false;
  const toggleStar = useCallback(
    (itemId: string, next: boolean) => {
      setStars((s) => ({ ...s, [itemId]: next }));
      put(`/market/custom-suppliers/${id}/items/${itemId}/star`, { starred: next }).catch(() =>
        setStars((s) => ({ ...s, [itemId]: !next })),
      );
    },
    [id],
  );
  const items = (supplier.data?.items ?? [])
    .filter((i) => !i.archived)
    .sort((a, b) => Number(starred(b)) - Number(starred(a)));
  const starCount = items.filter(starred).length;
  const needle = q.trim().toLowerCase();
  const found = needle
    ? items.filter(
        (i) =>
          i.name.toLowerCase().includes(needle) ||
          i.ownName.toLowerCase().includes(needle) ||
          (i.barcode ?? '').includes(needle),
      )
    : items;
  /** Archived, or moved to its own account: nothing new is ordered here. */
  const closed = !editId && !!supplier.data?.archived;
  const ordering = tab === 'order' && !closed;
  // Decided 2026-12-29 (issue 166): the supplier's own categories, as chips.
  const shown = found.filter(
    (i) => inCategory(cat, i) && (!onlyStarred || !starCount || starred(i)),
  );
  const byId = new Map(items.map((i) => [i.id, i]));
  /**
   * Decided 2026-12-29 (owner, issue 167): what the store usually orders here, a grey number on each
   * untouched item. ✓ makes it real, ✕ skips it, typing replaces it; it is never part of the order
   * until then.
   */
  const smart = useSmartDefaults();
  const usual = useLoad(
    () =>
      smart && !editId && pickupOn
        ? get<{ items: Usual[] }>(`/market/custom-suppliers/${id}/usual?date=${pickupOn}`).catch(
            () => null,
          )
        : Promise.resolve(null),
    [id, editId, pickupOn, smart],
  );
  const usualOf = useMemo(
    () => new Map((usual.data?.items ?? []).map((g) => [g.itemId, g])),
    [usual.data],
  );
  /** Untouched, and it is known what waits on the truck. */
  const guessed = (i: Item) =>
    savedKey !== null && !placed && qty[i.id] === undefined ? usualOf.get(i.id) : undefined;
  const unitOf = (itemId: string): OwnUnit => {
    const i = byId.get(itemId)!;
    return i.alsoByPiece ? (units[itemId] ?? guessed(i)?.unit ?? i.unit) : i.unit;
  };
  const guessFor = (i: Item): number | undefined => {
    const g = guessed(i);
    if (!g) return undefined;
    const unit = unitOf(i.id);
    return g.unit === unit ? g.quantity : switchedOwn(g.quantity, unit, i.unitsPerBox);
  };
  const [glow, setGlow] = useState<Record<string, boolean>>({});
  /** Makes guesses real, with a short glow. */
  const accept = useCallback((add: { itemId: string; quantity: number; unit: OwnUnit }[]) => {
    const all = <T,>(v: (g: (typeof add)[number]) => T) =>
      Object.fromEntries(add.map((g) => [g.itemId, v(g)]));
    setUnits((x) => ({ ...x, ...all((g) => g.unit) }));
    setQty((x) => ({ ...x, ...all((g) => g.quantity) }));
    setGlow((x) => ({ ...x, ...all(() => true) }));
    window.setTimeout(() => setGlow((x) => ({ ...x, ...all(() => false) })), 1600);
  }, []);
  const guesses = items.flatMap((i) => {
    const quantity = guessFor(i);
    return quantity ? [{ itemId: i.id, quantity, unit: unitOf(i.id) }] : [];
  });
  const lines = Object.entries(qty)
    .filter(([itemId, n]) => n > 0 && byId.has(itemId))
    .map(([itemId, quantity]) => ({ itemId, quantity, unit: unitOf(itemId) }));
  const priceOf = (itemId: string) => ownPrice(byId.get(itemId)!, unitOf(itemId));
  const total = lines.reduce((sum, l) => sum + (priceOf(l.itemId) ?? 0) * l.quantity, 0);
  const unpriced = lines.filter((l) => priceOf(l.itemId) === null).length;
  const parts = useParts(shown.length, PART, `${needle}|${cat}`);
  const setLine = useCallback(
    (itemId: string, n: number) =>
      setQty((x) => ({ ...x, [itemId]: Math.max(0, Math.floor(n) || 0) })),
    [],
  );
  /** The other unit, for the same goods: 2 boxes of 12 become 24 pieces, 13 pieces 2 boxes. */
  const switchUnit = useCallback((i: Item, to: OwnUnit) => {
    setUnits((x) => ({ ...x, [i.id]: to }));
    setQty((x) => (x[i.id] ? { ...x, [i.id]: switchedOwn(x[i.id]!, to, i.unitsPerBox) } : x));
  }, []);

  // Saved by the piece, and sold only by the box since: whole boxes of it.
  useEffect(() => {
    const gone = items.filter(
      (i) => i.unit === 'box' && !i.alsoByPiece && units[i.id] === 'piece' && qty[i.id],
    );
    for (const i of gone) switchUnit(i, 'box');
  }, [supplier.data, units]);

  // Left with a changed order: it stays on the truck.
  const leave = useRef<() => void>(() => undefined);
  leave.current = () => {
    if (editing || editId || !supplier.data || savedKey === null) return;
    if (keyOf(qty, units) === savedKey) return;
    void put(`/market/order-drafts/${id}`, {
      lines: lines.map((l) => ({
        productId: l.itemId,
        quantity: l.quantity,
        name: byId.get(l.itemId)!.name,
        unitPrice: priceOf(l.itemId),
        unit: l.unit,
      })),
      deliveryDate: pickupOn || null,
    })
      .then(truckChanged)
      .catch(() => undefined);
  };
  useEffect(() => () => leave.current(), []);

  /** Takes the saved order off the truck, kept as placed or discarded. */
  function offTruck(reason: 'placed' | 'discarded') {
    setSavedKey(keyOf({}, {}));
    if (!draftId) return;
    setDraftId(null);
    void post(`/market/order-drafts/${draftId}/discard`, { reason })
      .then(truckChanged)
      .catch(() => undefined);
  }

  const choose = (k: Tab) => {
    setTab(k);
    if (k === 'chat') chat.reload();
    const url = new URL(window.location.href);
    url.searchParams.set('tab', k);
    window.history.replaceState(null, '', url);
  };

  function close() {
    setReviewing(false);
    if (placed) router.push(`/app/suppliers/own/${id}/orders/${placed.id}`);
  }

  function cancelAll() {
    const ask = t('Take all {n} products out of this order?', { n: lines.length });
    if (!window.confirm(ask)) return;
    offTruck('discarded');
    setQty({});
    setReviewing(false);
  }

  /** After Make link on an order placed before links existed: load it again for its link. */
  const reloadPlaced = (orderId: string) =>
    void get<OrderDetail>(`/market/custom-supplier-orders/${orderId}`).then(setPlaced);

  const submit = () =>
    void act
      .run(() =>
        editing
          ? patch<OrderDetail>(
              `/market/custom-supplier-orders/${editing.id}`,
              { pickupOn, note: note.trim() || null, lines },
              { ifMatch: editing.version },
            )
          : post<OrderDetail>(`/market/custom-suppliers/${id}/orders`, {
              pickupOn,
              note: note.trim() || null,
              lines,
            }),
      )
      .then((o) => {
        if (!o) return;
        if (editing) {
          router.push(`/app/suppliers/own/${id}/orders/${o.id}`);
        } else {
          setPlaced(o);
          offTruck('placed');
          setQty({});
        }
      });

  const unitText = (i: Item, n: number, unit: OwnUnit) =>
    unit === 'box'
      ? t('{n} box ({pieces} pcs)', { n, pieces: n * i.unitsPerBox })
      : t('{n} pcs', { n });

  return (
    <div className="stack order-form">
      {editId ? (
        <PageHead
          title={editing ? t('Change order #{n}', { n: editing.number }) : t('New order')}
        />
      ) : (
        <>
          <SupplierHead
            org={{ type: 'store', logoUrl: supplier.data?.logoUrl }}
            name={supplier.data?.name ?? t('Manual supplier')}
            sub={
              supplier.data
                ? [
                    t('Manual'),
                    t('{n} items', { n: items.length }),
                    keeper ? t('Looked after by {name}', { name: keeper }) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')
                : t('Manual')
            }
            settingsHref={`/app/suppliers/own/${id}`}
          />
          <SupplierTabs
            label={supplier.data?.name ?? t('Manual supplier')}
            tabs={tabs}
            tab={tab}
            onPick={choose}
            badges={{ chat: chat.unread }}
          />
        </>
      )}
      {tab === 'invoices' ? <OwnSupplierOrders supplierId={id} /> : null}
      {tab === 'finance' ? <OwnSupplierMoney supplierId={id} /> : null}
      {tab === 'chat' && keeperId ? <Chat partnerId={keeperId} partnerName={keeper!} /> : null}
      {tab === 'documents' ? <OwnSupplierDocs supplierId={id} name={supplierName} /> : null}
      {closed ? (
        <div className="notice row between" data-testid="supplier-closed">
          <span>
            {supplier.data?.mergedInto
              ? t('Now on Haydar Store as {name}.', {
                  name: supplier.data.mergedInto.name ?? supplier.data.name,
                })
              : t('This supplier is archived.')}
          </span>
          <Link className="btn ghost" href={`/app/suppliers/own/${id}`}>
            {t('Supplier settings')}
          </Link>
        </div>
      ) : null}
      <ErrorNote error={reviewing ? null : act.error} />
      {/* Decided 2026-12-29 (issue 165): the search is here at once, while a long list loads. */}
      {ordering && !supplier.error && (items.length || !supplier.data) ? (
        <div className="order-search">
          <span className="order-search-box">
            <Icon name="search" size={18} />
            <input
              value={q}
              onChange={(e) => {
                // A new search looks in every category.
                if (!q) setCat('');
                setQ(e.target.value);
              }}
              placeholder={t('Search this list by name or barcode')}
              aria-label={t('Search this list by name or barcode')}
              enterKeyHint="search"
            />
          </span>
          <Scanner
            compact
            onCode={(c) => {
              setCat('');
              setQ(c);
            }}
          />
        </div>
      ) : null}
      {ordering ? (
        <Loaded
          state={supplier}
          isEmpty={() => !items.length}
          empty={
            <>
              {t('No items yet. Add what you buy here, then order it.')}{' '}
              <Link href={`/app/suppliers/own/${id}`} data-testid="add-items">
                {t('Add items')}
              </Link>
            </>
          }
        >
          {() => (
            <>
              {!editing ? (
                <div className="row">
                  <button className="ghost" disabled={act.busy} onClick={repeat}>
                    {t('Repeat last order')}
                  </button>
                  {repeatNote ? <span className="muted small">{repeatNote}</span> : null}
                </div>
              ) : null}
              {guesses.length ? (
                <div className="notice small row between" data-testid="usual-bar">
                  <span>
                    {t('✨ Grey numbers are what you usually order. ✓ adds one, ✕ skips it.')}
                  </span>
                  <button type="button" onClick={() => accept(guesses)} data-testid="usual-all">
                    {t('Add all usual ({n})', { n: guesses.length })}
                  </button>
                </div>
              ) : null}
              <CategoryChips
                cats={supplier.data?.categories ?? []}
                items={found}
                cat={cat}
                onPick={setCat}
              />
              {starCount ? (
                <div className="chips" role="group" aria-label={t('Show')}>
                  {([false, true] as const).map((only) => (
                    <button
                      key={String(only)}
                      type="button"
                      className={`chip-btn${onlyStarred === only ? ' on' : ''}`}
                      aria-pressed={onlyStarred === only}
                      onClick={() => setOnlyStarred(only)}
                    >
                      {only ? (
                        <>
                          <Icon name="star" size={16} filled />{' '}
                          {t('Starred ({n})', { n: starCount })}
                        </>
                      ) : (
                        t('All')
                      )}
                    </button>
                  ))}
                </div>
              ) : null}
              {!shown.length ? <div className="empty">{t('No items match.')}</div> : null}
              <div className="catalog-grid">
                {shown.slice(0, parts.n).map((i) => (
                  <ItemCard
                    key={i.id}
                    i={i}
                    n={qty[i.id] ?? 0}
                    unit={unitOf(i.id)}
                    guess={guessFor(i)}
                    glow={glow[i.id] ?? false}
                    starred={starred(i)}
                    accept={accept}
                    toggleStar={toggleStar}
                    setLine={setLine}
                    switchUnit={switchUnit}
                  />
                ))}
              </div>
              <ShowMore n={parts.n} total={shown.length} more={parts.more} />
            </>
          )}
        </Loaded>
      ) : null}

      {ordering && lines.length && !reviewing ? (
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
          onClose={close}
          head={
            placed ? (
              <div className="row between">
                <b style={{ fontSize: '1.2rem' }}>{t('Order #{n}', { n: placed.number })}</b>
                <button type="button" className="icon-btn" aria-label={t('Close')} onClick={close}>
                  ✕
                </button>
              </div>
            ) : (
              <>
                <div className="row between">
                  <b style={{ fontSize: '1.2rem' }}>{t('Review order')}</b>
                  <span className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="ghost danger-text small"
                      disabled={act.busy}
                      data-testid="cancel-all"
                      onClick={cancelAll}
                    >
                      {t('Cancel all')}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('Close')}
                      onClick={close}
                    >
                      ✕
                    </button>
                  </span>
                </div>
                <label>
                  {t('Pickup day')}
                  <input
                    type="date"
                    min={seoulDate()}
                    value={pickupOn}
                    onChange={(e) => setPickupOn(e.target.value)}
                  />
                </label>
              </>
            )
          }
          foot={
            placed ? (
              <Link className="btn ghost" href={`/app/suppliers/own/${id}/orders/${placed.id}`}>
                {t('See invoice')}
              </Link>
            ) : (
              <>
                <div className="row between">
                  <b>{t('Total of priced items')}</b>
                  <b>{won(total)}</b>
                </div>
                {unpriced ? (
                  <span className="muted small">
                    {t('{n} items have no price yet and are not in the total.', { n: unpriced })}
                  </span>
                ) : null}
                <label>
                  {t('Note (optional)')}
                  <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                </label>
                <ErrorNote error={act.error} />
                <button
                  disabled={act.busy || supplier.data?.archived || !lines.length || !pickupOn}
                  onClick={submit}
                  data-testid="order-and-generate"
                >
                  {editing ? t('Save changes') : t('Order and generate')}
                </button>
              </>
            )
          }
        >
          {placed ? (
            <>
              <div className="notice ok">
                {t('Order placed. Send this link to {name}.', { name: supplierName })}
              </div>
              <OwnOrderShare
                orderId={placed.id}
                supplierName={supplierName}
                sharePath={placed.sharePath}
                onMade={() => reloadPlaced(placed.id)}
              />
            </>
          ) : (
            <div className="list" style={{ padding: 0 }}>
              {lines.map((l) => {
                const i = byId.get(l.itemId)!;
                const price = priceOf(l.itemId);
                return (
                  <div key={l.itemId} className="list-row" data-testid="review-line">
                    <span className="grow">
                      <b>{i.name}</b>
                      <span className="muted small">
                        {unitText(i, l.quantity, l.unit)}
                        {price !== null ? ` · ${l.quantity} × ${won(price)}` : ''}
                      </span>
                      <PosBadge status={i.stockStatus} posName={supplier.data?.posName} />
                    </span>
                    <b>{price !== null ? won(price * l.quantity) : '–'}</b>
                  </div>
                );
              })}
            </div>
          )}
        </OrderReviewSheet>
      ) : null}
    </div>
  );
}

/** One item with its stepper. Kept as it is while other items change, so a tap stays quick. */
const ItemCard = memo(function ItemCard({
  i,
  n,
  unit,
  guess,
  glow,
  starred,
  accept,
  toggleStar,
  setLine,
  switchUnit,
}: {
  i: Item;
  n: number;
  /** What `n` counts. */
  unit: OwnUnit;
  /** What the store usually orders, until something is picked. */
  guess: number | undefined;
  glow: boolean;
  starred: boolean;
  accept: (add: { itemId: string; quantity: number; unit: OwnUnit }[]) => void;
  toggleStar: (itemId: string, next: boolean) => void;
  setLine: (itemId: string, n: number) => void;
  switchUnit: (i: Item, to: OwnUnit) => void;
}) {
  // Decided 2026-12-29 (owner, issue 163): a box shows its own price and the price of a piece.
  const prices =
    i.unit === 'box' && (i.unitsPerBox > 1 || i.alsoByPiece)
      ? [
          { label: t('Price per box:'), price: i.price },
          { label: t('Price per piece:'), price: i.pricePerPiece },
        ].filter((x): x is { label: string; price: number } => x.price != null)
      : undefined;
  return (
    <ProductCard
      p={{
        name: i.name,
        ownName: i.ownName,
        imageUrl: i.imageUrl,
        thumbnailUrl: i.thumbnailUrl,
        caseQuantity: i.unit === 'box' ? i.unitsPerBox : null,
      }}
      price={i.price}
      prices={prices}
      testId={`item-${i.name}`}
      side={
        <div className="unit-side">
          {i.alsoByPiece ? (
            <div
              className="unit-switch"
              role="group"
              aria-label={t('Order {name} by', { name: i.name })}
            >
              {(['box', 'piece'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  className={unit === u ? 'on' : ''}
                  aria-pressed={unit === u}
                  onClick={() => {
                    if (unit !== u) switchUnit(i, u);
                  }}
                >
                  {u === 'box' ? t('Box') : t('Piece')}
                </button>
              ))}
            </div>
          ) : (
            <span className="unit-only">
              {i.unit === 'box' ? t('By the box') : t('By the piece')}
            </span>
          )}
          {i.barcode ? <span className="muted small">{i.barcode}</span> : null}
        </div>
      }
    >
      <button
        type="button"
        className={`star-btn${starred ? ' on' : ''}`}
        aria-pressed={starred}
        aria-label={
          starred ? t('Unstar {name}', { name: i.name }) : t('Star {name}', { name: i.name })
        }
        onClick={() => toggleStar(i.id, !starred)}
      >
        <Icon name="star" size={20} filled={starred} />
      </button>
      {guess ? (
        <span className="stepper guess" data-testid="guess">
          <button
            type="button"
            className="ghost guess-no"
            aria-label={t('Skip {name}', { name: i.name })}
            onClick={() => setLine(i.id, 0)}
          >
            ✕
          </button>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            aria-label={t('Usual quantity of {name}', { name: i.name })}
            placeholder={String(guess)}
            value=""
            onChange={(e) =>
              accept([{ itemId: i.id, quantity: Math.floor(Number(e.target.value)) || 0, unit }])
            }
          />
          <button
            type="button"
            className="guess-yes"
            aria-label={t('Use the usual for {name}', { name: i.name })}
            onClick={() => accept([{ itemId: i.id, quantity: guess, unit }])}
          >
            ✓
          </button>
        </span>
      ) : (
        <span className={`stepper${glow ? ' glow' : ''}`}>
          <button
            type="button"
            className="ghost"
            aria-label={t('Fewer {name}', { name: i.name })}
            onClick={() => setLine(i.id, n - 1)}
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
            value={n || ''}
            onChange={(e) => setLine(i.id, Number(e.target.value))}
          />
          <button
            type="button"
            aria-label={t('More {name}', { name: i.name })}
            onClick={() => setLine(i.id, n + 1)}
          >
            +
          </button>
        </span>
      )}
    </ProductCard>
  );
});
