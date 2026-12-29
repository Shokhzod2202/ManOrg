'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ShowMore, useParts } from '../../../../../components/show-more';
import { type SharedList } from '../../../../../components/shared-lists';
import { type SupplierTab, SupplierTabs } from '../../../../../components/supplier-page';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { get, patch, post } from '../../../../../lib/api';
import { won } from '../../../../../lib/format';
import { mark, t } from '../../../../../lib/i18n';
import { dayLabel } from '../../../../../lib/suppliers';
import { useAction, useLoad } from '../../../../../lib/use-load';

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
}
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
type Tab = 'items' | 'orders';
const TABS: SupplierTab<Tab>[] = [
  ['items', mark('Items'), 'tag'],
  ['orders', mark('Orders'), 'receipt'],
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
  const [tab, setTab] = useState<Tab>('items');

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
              tabs={TABS}
              tab={tab}
              onPick={setTab}
              badges={{ orders: d.openOrders }}
            />
            {tab === 'items' ? (
              <Items
                path={path}
                items={d.items}
                canEdit={d.status === 'active'}
                onSaved={() => void state.reload()}
              />
            ) : (
              <Orders orders={d.orders} canOpen={d.status === 'active'} />
            )}
            {d.status === 'active' ? (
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
  const needle = q.trim().toLowerCase();
  const shown = items.filter(
    (i) => !needle || i.name.toLowerCase().includes(needle) || (i.barcode ?? '').includes(needle),
  );
  const parts = useParts(shown.length, PART, needle);
  if (!items.length) return <div className="empty">{t('No items on this list yet.')}</div>;
  return (
    <>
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
          <details>
            <summary className="small">{t('More')}</summary>
            <div className="stack" style={{ paddingTop: 8 }}>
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
