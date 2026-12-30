'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { BalanceAgreement } from '../../../../../components/balance-agreement';
import { Chat, useChatUnread } from '../../../../../components/chat';
import { ShowMore, useParts } from '../../../../../components/show-more';
import { type SharedList } from '../../../../../components/shared-lists';
import { type SupplierTab, SupplierTabs } from '../../../../../components/supplier-page';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { get, patch, post, put } from '../../../../../lib/api';
import { won } from '../../../../../lib/format';
import { mark, t } from '../../../../../lib/i18n';
import { dayLabel } from '../../../../../lib/suppliers';
import { useAction, useDebounced, useLoad } from '../../../../../lib/use-load';

interface Own {
  id: string;
  name: string;
  /** Per pack, as on the Products page. */
  price: number | null;
}
interface Item {
  id: string;
  name: string;
  barcode: string | null;
  imageUrl: string | null;
  thumbnailUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  price: number | null;
  piecePrice: number | null;
  pricePerPiece: number | null;
  alsoByPiece: boolean;
  archived: boolean;
  version: number;
  /** Which of the supplier's own products it is. */
  product: Own | null;
  linkedBy: 'barcode' | 'person' | null;
  /** A close name, asked about and never linked by itself. */
  suggestion: Own | null;
}
/** Still sold, and not one of the supplier's products yet. */
const toCheck = (i: Item) => !i.archived && !i.product;
interface Order {
  id: string;
  number: number;
  pickupOn: string;
  status: 'placed' | 'cancelled' | 'received';
  lineCount: number;
  total: number;
  sharePath: string | null;
}
interface Detail extends SharedList {
  items: Item[];
  orders: Order[];
}
type Tab = 'items' | 'orders' | 'finance' | 'chat';
const TABS: SupplierTab<Tab>[] = [
  ['items', mark('Items'), 'tag'],
  ['orders', mark('Orders'), 'receipt'],
  ['finance', mark('Finance'), 'wallet'],
  ['chat', mark('Chat'), 'chat'],
];
const PART = 40;
const STATUS = {
  placed: mark('Placed'),
  cancelled: mark('Cancelled'),
  received: mark('Received'),
};

/**
 * Decided 2026-12-29 (owner, issue 167): the supplier's side of a Manual supplier's page. The page
 * is the store's; this distributor keeps its items and prices right and sees its orders. The
 * store's note, files and money are not here, and the screen says so.
 */
export default function SharedListPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const path = `/market/shared-lists/${id}`;
  const state = useLoad(() => get<Detail>(path), [path]);
  const act = useAction();
  const wanted = useSearchParams().get('tab');
  const [tab, setTab] = useState<Tab>(TABS.find(([k]) => k === wanted)?.[0] ?? 'items');
  const active = state.data?.status === 'active' ? state.data.store.id : null;
  const chat = useChatUnread(active);

  const decide = async (accept: boolean) => {
    const r = await act.run(() => post(`${path}/decide`, { accept }));
    if (!r) return;
    if (accept) await state.reload();
    else router.replace('/app/customers');
  };
  const stop = async () => {
    if (!window.confirm(t('Stop looking after this list? The store keeps it as it is.'))) return;
    if (await act.run(() => post(`${path}/end`))) router.replace('/app/customers');
  };

  return (
    <div className="stack">
      <Loaded state={state}>
        {(d) => (
          <>
            <div className="sup-head">
              <h1>{d.store.name}</h1>
              <span className="muted small">
                {t('Its list of your products')} · {t('{n} items', { n: d.itemCount })}
              </span>
            </div>
            {d.status === 'offered' ? (
              <section className="card stack notice-card" data-testid="shared-offer">
                <h2 style={{ margin: 0 }}>
                  {t('{name} asks you to look after this list', { name: d.store.name })}
                </h2>
                <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
                  <li>{t('You keep the names and prices of your products right.')}</li>
                  <li>{t('New orders come to your Haydar app.')}</li>
                  <li>{t('The store is told when you change a price.')}</li>
                  <li>{t('You can stop at any time. The store keeps the list.')}</li>
                </ul>
                <button
                  type="button"
                  disabled={act.busy}
                  data-testid="shared-accept"
                  onClick={() => void decide(true)}
                >
                  {t('Start looking after it')}
                </button>
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  data-testid="shared-decline"
                  onClick={() => void decide(false)}
                >
                  {t('Decline')}
                </button>
              </section>
            ) : null}
            <ErrorNote error={act.error} />
            <SupplierTabs
              label={d.store.name}
              // Money and chat come once the list is accepted.
              tabs={d.status === 'active' ? TABS : TABS.slice(0, 2)}
              tab={tab}
              onPick={(k) => {
                setTab(k);
                if (k === 'chat') chat.reload();
              }}
              badges={{ orders: d.openOrders, chat: chat.unread }}
            />
            {tab === 'items' ? (
              <Items
                path={path}
                items={d.items}
                canEdit={d.status === 'active'}
                onSaved={() => void state.reload()}
              />
            ) : tab === 'finance' && d.status === 'active' ? (
              <>
                <BalanceAgreement side="supplier" path={`${path}/balance`} partner={d.store.name} />
                <span className="muted small">
                  {t('The payments the store logs are its own and are not shown here.')}
                </span>
              </>
            ) : tab === 'chat' && d.status === 'active' ? (
              <Chat partnerId={d.store.id} partnerName={d.store.name} />
            ) : (
              <Orders orders={d.orders} canOpen={d.status === 'active'} />
            )}
            {d.status === 'active' && tab !== 'chat' ? (
              <button
                type="button"
                className="ghost"
                disabled={act.busy}
                data-testid="shared-stop"
                onClick={() => void stop()}
              >
                {t('Stop looking after this list')}
              </button>
            ) : null}
          </>
        )}
      </Loaded>
    </div>
  );
}

function Items({
  path,
  items,
  canEdit,
  onSaved,
}: {
  path: string;
  items: Item[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [q, setQ] = useState('');
  const [only, setOnly] = useState(false);
  const needle = q.trim().toLowerCase();
  const open = items.filter(toCheck).length;
  // The last one checked: back to all, not to an empty list.
  const checking = only && open > 0;
  const shown = items.filter(
    (i) =>
      (!checking || toCheck(i)) &&
      (!needle || i.name.toLowerCase().includes(needle) || (i.barcode ?? '').includes(needle)),
  );
  const parts = useParts(shown.length, PART, `${needle}|${checking}`);
  if (!items.length) return <div className="empty">{t('No items on this list yet.')}</div>;
  return (
    <>
      <div className="card stack" style={{ gap: 8 }} data-testid="shared-matches">
        <span>
          <b>
            {t('{n} of {total} are linked to your products', {
              n: items.filter((i) => i.product).length,
              total: items.length,
            })}
          </b>
        </span>
        <span className="muted small">
          {t('The same barcode links by itself. Check the rest once.')}
        </span>
        {open ? (
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className={`chip-btn${checking ? '' : ' on'}`}
              aria-pressed={!checking}
              onClick={() => setOnly(false)}
            >
              {t('All')}
            </button>
            <button
              type="button"
              className={`chip-btn${checking ? ' on' : ''}`}
              aria-pressed={checking}
              data-testid="shared-to-check"
              onClick={() => setOnly(true)}
            >
              {t('To check')} {open}
            </button>
          </div>
        ) : null}
      </div>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('Search this list')}
        aria-label={t('Search this list')}
        enterKeyHint="search"
      />
      {!shown.length ? <div className="empty">{t('No items match.')}</div> : null}
      <div className="stack">
        {shown.slice(0, parts.n).map((i) => (
          <ItemCard key={i.id} path={path} item={i} canEdit={canEdit} onSaved={onSaved} />
        ))}
      </div>
      <ShowMore n={parts.n} total={shown.length} more={parts.more} />
    </>
  );
}

const text = (v: number | null) => (v === null ? '' : String(v));
const number = (v: string) => (v.trim() === '' ? null : Number(v));

/** One product: its price at hand, everything else under More. */
function ItemCard({
  path,
  item,
  canEdit,
  onSaved,
}: {
  path: string;
  item: Item;
  canEdit: boolean;
  onSaved: () => void;
}) {
  const act = useAction();
  const start = () => ({
    name: item.name,
    price: text(item.price),
    piecePrice: text(item.piecePrice),
    unitsPerBox: String(item.unitsPerBox),
  });
  const [v, setV] = useState(start);
  // Saved here or by the store: the fields follow the newest version.
  useEffect(() => setV(start()), [item.version]);
  const boxed = item.unit === 'box';
  const save = async (body: Record<string, unknown>) => {
    const r = await act.run(() =>
      patch(`${path}/items/${item.id}`, body, { ifMatch: item.version }),
    );
    if (r) onSaved();
  };
  const unlink = async () => {
    const r = await act.run(() => put(`${path}/items/${item.id}/product`, { productId: null }));
    if (r) onSaved();
  };
  const changes = {
    ...(v.name.trim() && v.name.trim() !== item.name ? { supplierName: v.name.trim() } : {}),
    ...(number(v.price) !== item.price ? { price: number(v.price) } : {}),
    ...(boxed && number(v.piecePrice) !== item.piecePrice
      ? { piecePrice: number(v.piecePrice) }
      : {}),
    ...(boxed && Number(v.unitsPerBox) !== item.unitsPerBox
      ? { unitsPerBox: Number(v.unitsPerBox) }
      : {}),
  };
  const image = item.thumbnailUrl ?? item.imageUrl;
  // The supplier's own price, for what this item is sold as; offered, never filled in by itself.
  const ownPrice =
    item.product?.price == null ? null : item.product.price * (boxed ? item.unitsPerBox : 1);
  return (
    <div className={`card stack${item.archived ? ' muted' : ''}`} data-testid="shared-item">
      <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
        {image ? (
          <img
            src={image}
            alt=""
            loading="lazy"
            decoding="async"
            width={48}
            height={48}
            style={{ objectFit: 'cover', borderRadius: 8 }}
          />
        ) : null}
        <span className="stack" style={{ gap: 2, minWidth: 0, flex: 1 }}>
          <b>{item.name}</b>
          <span className="muted small">
            {boxed ? t('Box of {n}', { n: item.unitsPerBox }) : t('By the piece')}
            {item.barcode ? ` · ${item.barcode}` : ''}
          </span>
          {item.product ? (
            <span className="muted small">
              {t('Your product: {name}', { name: item.product.name })}
            </span>
          ) : null}
        </span>
        {item.archived ? <span className="pill grey">{t('Not sold')}</span> : null}
        {!canEdit ? <b>{item.price === null ? '-' : won(item.price)}</b> : null}
      </div>
      {canEdit ? (
        <>
          <label className="row between" style={{ gap: 8 }}>
            <span className="small">{boxed ? t('Price per box') : t('Price per piece')}</span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              style={{ width: 130 }}
              value={v.price}
              onChange={(e) => setV({ ...v, price: e.target.value })}
            />
          </label>
          {ownPrice !== null && ownPrice !== number(v.price) ? (
            <button
              type="button"
              className="ghost"
              data-testid="shared-own-price"
              onClick={() => setV({ ...v, price: String(ownPrice) })}
            >
              {t('Use your price: {price}', { price: won(ownPrice) })}
            </button>
          ) : null}
          {toCheck(item) ? <LinkItem path={path} item={item} onSaved={onSaved} /> : null}
          <details>
            <summary className="small">{t('More')}</summary>
            <div className="stack" style={{ paddingTop: 8 }}>
              {item.product ? (
                <button
                  type="button"
                  className="ghost"
                  disabled={act.busy}
                  onClick={() => void unlink()}
                >
                  {t('It is not {name}', { name: item.product.name })}
                </button>
              ) : null}
              {boxed ? (
                <>
                  <label className="row between" style={{ gap: 8 }}>
                    <span className="small">{t('Price per piece')}</span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      style={{ width: 130 }}
                      value={v.piecePrice}
                      placeholder={text(item.pricePerPiece)}
                      onChange={(e) => setV({ ...v, piecePrice: e.target.value })}
                    />
                  </label>
                  <label className="row between" style={{ gap: 8 }}>
                    <span className="small">{t('Pieces in a box')}</span>
                    <input
                      type="number"
                      min={1}
                      inputMode="numeric"
                      style={{ width: 130 }}
                      value={v.unitsPerBox}
                      onChange={(e) => setV({ ...v, unitsPerBox: e.target.value })}
                    />
                  </label>
                </>
              ) : null}
              <label className="stack" style={{ gap: 4 }}>
                <span className="small">{t('Your name for it')}</span>
                <input
                  value={v.name}
                  maxLength={200}
                  onChange={(e) => setV({ ...v, name: e.target.value })}
                />
              </label>
              <button
                type="button"
                className="ghost"
                disabled={act.busy}
                onClick={() => void save({ archived: !item.archived })}
              >
                {item.archived ? t('Sell it again') : t('I no longer sell this')}
              </button>
            </div>
          </details>
          {Object.keys(changes).length ? (
            <button
              type="button"
              disabled={act.busy}
              data-testid="shared-item-save"
              onClick={() => void save(changes)}
            >
              {t('Save')}
            </button>
          ) : null}
        </>
      ) : null}
      <ErrorNote error={act.error} />
    </div>
  );
}

/** Asks once which of the supplier's products this is: a close name, a search, or a new one. */
function LinkItem({ path, item, onSaved }: { path: string; item: Item; onSaved: () => void }) {
  const act = useAction();
  const [open, setOpen] = useState(false);
  const url = `${path}/items/${item.id}/product`;
  const link = async (productId: string | null) => {
    if (await act.run(() => put(url, { productId }))) onSaved();
  };
  const addNew = async () => {
    if (await act.run(() => post(url))) onSaved();
  };
  return (
    <div className="notice stack" data-testid="shared-link">
      {open ? (
        <OwnProducts
          start={item.name}
          busy={act.busy}
          onPick={(id) => void link(id)}
          onCancel={() => setOpen(false)}
        />
      ) : item.suggestion ? (
        <>
          <span>{t('Is this your {name}?', { name: item.suggestion.name })}</span>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              disabled={act.busy}
              onClick={() => void link(item.suggestion!.id)}
            >
              {t('Same item')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void link(null)}
            >
              {t('Not this')}
            </button>
          </div>
        </>
      ) : (
        <>
          <span>{t('Which of your products is this?')}</span>
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="ghost" onClick={() => setOpen(true)}>
              {t('Link')}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={act.busy}
              onClick={() => void addNew()}
            >
              {t('Add as new')}
            </button>
          </div>
          <span className="small">
            {t('A new one stays hidden from stores until you set its price and show it.')}
          </span>
        </>
      )}
      <ErrorNote error={act.error} />
    </div>
  );
}

/** Finds one of the supplier's own products; starts on the first word of the item's name. */
function OwnProducts({
  start,
  busy,
  onPick,
  onCancel,
}: {
  start: string;
  busy: boolean;
  onPick: (id: string) => void;
  onCancel: () => void;
}) {
  const [q, setQ] = useState(start.split(' ')[0] ?? '');
  const term = useDebounced(q.trim());
  const found = useLoad(
    () =>
      get<{ items: { id: string; name: string }[] }>(
        `/market/products?limit=10&q=${encodeURIComponent(term)}`,
      ),
    [term],
  );
  return (
    <>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('Search your products')}
        aria-label={t('Search your products')}
        enterKeyHint="search"
      />
      <ErrorNote error={found.error} />
      {found.data && !found.data.items.length ? <span>{t('No items match.')}</span> : null}
      <div className="stack" style={{ gap: 6 }}>
        {(found.data?.items ?? []).map((p) => (
          <button
            key={p.id}
            type="button"
            className="ghost"
            disabled={busy}
            data-testid="shared-own-product"
            onClick={() => onPick(p.id)}
          >
            {p.name}
          </button>
        ))}
      </div>
      <button type="button" className="ghost" onClick={onCancel}>
        {t('Cancel')}
      </button>
    </>
  );
}

/** Each order opens its own page, where the supplier answers it (quantities, prices, a note). */
function Orders({ orders, canOpen }: { orders: Order[]; canOpen: boolean }) {
  if (!orders.length) return <div className="empty">{t('No orders yet.')}</div>;
  return (
    <div className="list">
      {orders.map((o) => {
        const row = (
          <>
            <span className="stack grow" style={{ gap: 2 }}>
              <b>
                #{o.number} · {dayLabel(o.pickupOn)}
              </b>
              <span className="muted small">
                {t(STATUS[o.status])} · {t('{n} items', { n: o.lineCount })}
              </span>
            </span>
            <b>{won(o.total)}</b>
          </>
        );
        return canOpen && o.sharePath ? (
          <Link key={o.id} className="list-row" href={o.sharePath} data-testid="shared-order">
            {row}
          </Link>
        ) : (
          <div key={o.id} className="list-row" data-testid="shared-order">
            {row}
          </div>
        );
      })}
    </div>
  );
}
