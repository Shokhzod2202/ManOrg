'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useState } from 'react';
import { AiPrompt } from '../../../../../components/ai-prompt';
import { Icon } from '../../../../../components/icons';
import { LogoField } from '../../../../../components/logo-field';
import { Scanner } from '../../../../../components/scanner';
import { SupplierForm } from '../../../../../components/own-supplier-form';
import { ShareSupplier } from '../../../../../components/public-suppliers';
import { SupplierAccess } from '../../../../../components/supplier-access';
import { SupplierHead } from '../../../../../components/supplier-page';
import {
  CategoryChips,
  CategoryOptions,
  SupplierCategories,
} from '../../../../../components/supplier-categories';
import { SupplierReminders } from '../../../../../components/supplier-reminders';
import { SupplierTelegram } from '../../../../../components/supplier-telegram';
import { ShowMore, useParts } from '../../../../../components/show-more';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { ApiError, get, patch, post, put } from '../../../../../lib/api';
import { manualSupplierImportPrompt } from '../../../../../lib/ai-prompts';
import { won } from '../../../../../lib/format';
import { t } from '../../../../../lib/i18n';
import { useSession } from '../../../../../lib/session';
import {
  type CatFilter,
  categoryValue,
  inCategory,
  OTHER,
  type SupplierCategory,
} from '../../../../../lib/supplier-categories';
import { useAction, useDebounced, useLoad } from '../../../../../lib/use-load';

interface Item {
  id: string;
  /** Decided 2026-12-30 (owner, issue 209): null when the store has no product for it. */
  productId: string | null;
  /** The product's name, or the supplier's without a product. */
  name: string;
  /** What the supplier calls it, used on orders; null uses the name above (issue 164). */
  supplierName: string | null;
  productCode: string | null;
  barcode: string | null;
  imageKey: string | null;
  imageUrl: string | null;
  /** The small copy the list shows; null when there is none yet. */
  thumbnailUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  price: number | null;
  /** Decided 2026-12-29 (issue 163): the price of a piece, when it is sold by the box. */
  piecePrice: number | null;
  pricePerPiece: number | null;
  alsoByPiece: boolean;
  /** Decided 2026-12-29 (issue 166): one of the supplier's own categories; null is Other. */
  categoryId?: string | null;
  archived: boolean;
  version: number;
}
interface Detail {
  id: string;
  name: string;
  /** Decided 2026-12-26 (owner): the logo the store gave it. */
  logoUrl: string | null;
  phone: string | null;
  note: string | null;
  archived: boolean;
  mergedInto: { id: string; name: string | null } | null;
  autoStockIn: boolean;
  public: boolean;
  itemCount: number;
  version: number;
  categories?: SupplierCategory[];
  items: Item[];
}
interface ProductHit {
  id: string;
  name: string;
  imageUrl: string | null;
}

/**
 * Decided 2026-12-13 (owner): one of the store's own suppliers (no Haydar account) and the list of
 * the items it buys there. An item is found by scanning or typing its barcode, or by name;
 * the store adds its own photo of the supplier's product, box or piece, and a price if it knows one.
 * Decided 2026-12-29 (owner, issue 167): these are the supplier's settings, opened by the gear on
 * its Order page; the Suppliers list opens Order.
 * Decided 2026-12-30 (owner, issue 209): the list stands apart from the store's products. An item of
 * the supplier needs none, makes none, and is linked to one only where it is the same thing.
 */
export default function OwnSupplier() {
  const { id } = useParams<{ id: string }>();
  const { org } = useSession();
  const state = useLoad(() => get<Detail>(`/market/custom-suppliers/${id}`), [id]);
  const act = useAction();
  const [editing, setEditing] = useState(false);
  const d = state.data;
  // Decided 2026-12-22 (owner): just added from another store's public supplier.
  const [added, setAdded] = useState<number | null>(null);
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get('added');
    if (n !== null && /^\d+$/.test(n)) setAdded(Number(n));
  }, []);
  // Decided 2026-12-22 (owner): just made from a connected supplier; say what came along.
  const [copied, setCopied] = useState<number | null>(null);
  useEffect(() => {
    const n = new URLSearchParams(window.location.search).get('copied');
    if (n !== null && /^\d+$/.test(n)) setCopied(Number(n));
  }, []);

  const saveSupplier = async (body: Record<string, unknown>) => {
    if (!d) return;
    const r = await act.run(() =>
      patch(`/market/custom-suppliers/${id}`, body, { ifMatch: d.version }),
    );
    if (r) {
      setEditing(false);
      await state.reload();
    }
  };

  return (
    <div className="stack">
      <SupplierHead
        org={{ type: 'store', logoUrl: d?.logoUrl }}
        name={d?.name ?? t('Manual supplier')}
        sub={[t('Supplier settings'), d?.phone, d?.note].filter(Boolean).join(' · ')}
      />
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {(d) => (
          <>
            {added !== null ? (
              <div className="notice" data-testid="added-public">
                {t('Added: {n} items are now on its list. Set your prices when you order.', {
                  n: added,
                })}
              </div>
            ) : null}
            {copied !== null ? (
              <div className="notice" data-testid="made-manual">
                {t(
                  'Now a Manual supplier: {n} items came along with their prices. Change them any time.',
                  { n: copied },
                )}
              </div>
            ) : null}
            {d.mergedInto ? (
              <div className="notice row between">
                <span>
                  {t('Now on Haydar Store as {name}.', { name: d.mergedInto.name ?? d.name })}
                </span>
                <span className="row">
                  <Link className="btn" href={`/app/order?supplier=${d.mergedInto.id}`}>
                    {t('Order from them')}
                  </Link>
                  <button
                    className="ghost"
                    disabled={act.busy}
                    onClick={() => void saveSupplier({ archived: false })}
                  >
                    {t('Undo move')}
                  </button>
                </span>
              </div>
            ) : d.archived ? (
              <div className="notice row between">
                <span>{t('This supplier is archived.')}</span>
                <button disabled={act.busy} onClick={() => void saveSupplier({ archived: false })}>
                  {t('Bring back')}
                </button>
              </div>
            ) : null}
            {/* Decided 2026-12-15 (owner): Auto Stock In is switched in the Suppliers list only. */}
            {editing ? (
              <SupplierForm
                initial={d}
                busy={act.busy}
                fields={act.fields}
                onCancel={() => setEditing(false)}
                onSave={(v) => void saveSupplier(v)}
                logo={
                  <LogoField<Detail>
                    name={d.name}
                    url={d.logoUrl}
                    hint={t('The logo, shown round in your Suppliers list.')}
                    path={`/market/custom-suppliers/${d.id}/logo`}
                    onSaved={(r) => state.setData({ ...d, logoUrl: r.logoUrl, version: r.version })}
                  />
                }
              />
            ) : (
              <div className="row">
                <button className="ghost" onClick={() => setEditing(true)}>
                  {t('Edit details')}
                </button>
                {!d.archived ? (
                  <button
                    className="ghost"
                    disabled={act.busy}
                    onClick={() => void saveSupplier({ archived: true })}
                  >
                    {t('Archive supplier')}
                  </button>
                ) : null}
              </div>
            )}
            {/* Decided 2026-12-29 (owner, issue 167): the page stays; the supplier gets access. */}
            {org?.role === 'admin' && (!d.archived || d.mergedInto) ? (
              <SupplierAccess
                key={d.mergedInto?.id}
                supplier={d}
                onChanged={() => void state.reload()}
              />
            ) : null}
            {!d.archived && d.items.some((i) => !i.archived) ? (
              <Link className="btn" href={`/app/suppliers/own/${d.id}/order`}>
                {t('Order')}
              </Link>
            ) : null}
            <div className="list">
              <Link
                className="list-row"
                href={`/app/suppliers/own/${d.id}/order?tab=invoices`}
                data-testid="own-invoices"
              >
                <Icon name="receipt" size={20} />
                <b className="grow">{t('Orders and invoices')}</b>
                <Icon name="right" size={20} />
              </Link>
            </div>
            {!d.archived && !d.mergedInto ? (
              <ShareSupplier supplier={d} onChanged={() => void state.reload()} />
            ) : null}
            {/* Two of the three are about money, so admins only (issue 167). */}
            {!d.archived && org?.role === 'admin' ? (
              <SupplierReminders kind="manual" supplierId={d.id} />
            ) : null}
            {!d.archived ? <SupplierTelegram supplierId={d.id} /> : null}
            {!d.archived ? (
              <AddItem
                supplierId={d.id}
                supplierName={d.name}
                onAdded={() => void state.reload()}
              />
            ) : null}
            <h2>{t('Items you buy here')}</h2>
            {!d.archived && d.items.length ? (
              <SupplierCategories supplier={d} onChanged={() => void state.reload()} />
            ) : null}
            {d.items.length ? (
              <ItemList
                supplierId={d.id}
                items={d.items}
                cats={d.categories ?? []}
                onChanged={() => void state.reload()}
              />
            ) : (
              <div className="empty">
                {t('No items yet. Scan or type what this supplier sells.')}
              </div>
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/**
 * Finds one of the store's items by barcode (camera or typed) or by name, then adds it. What the
 * store does not sell is written down as the supplier's own item (issue 209).
 */
function AddItem({
  supplierId,
  supplierName,
  onAdded,
}: {
  supplierId: string;
  supplierName: string;
  onAdded: () => void;
}) {
  const act = useAction();
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const [note, setNote] = useState<string | null>(null);
  /** The supplier's own item being written down. */
  const [own, setOwn] = useState<{ name: string; barcode: string } | null>(null);
  const found = useLoad(
    () =>
      term
        ? get<{ items: ProductHit[] }>(`/market/products?limit=20&q=${encodeURIComponent(term)}`)
        : Promise.resolve({ items: [] as ProductHit[] }),
    [term],
  );

  const add = async (productId: string) => {
    const r = await act.run(() =>
      post(`/market/custom-suppliers/${supplierId}/items`, { productId }),
    );
    if (r) {
      setQ('');
      setOwn(null);
      onAdded();
    }
  };

  const addOwnItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!own?.name.trim()) return;
    const barcode = own.barcode.trim();
    const r = await act.run(() =>
      post(`/market/custom-suppliers/${supplierId}/items`, {
        supplierName: own.name.trim(),
        ...(barcode ? { barcodes: [{ barcode }] } : {}),
      }),
    );
    if (r) {
      setNote(t('Added {name}. Set its box size and price below.', { name: own.name.trim() }));
      setQ('');
      setOwn(null);
      onAdded();
    }
  };

  const onCode = async (code: string) => {
    setNote(null);
    setOwn(null);
    try {
      const hit = await get<{ product: { id: string; name: string } }>(
        `/market/barcodes/${encodeURIComponent(code)}`,
      );
      setNote(t('Found {name}.', { name: hit.product.name }));
      await add(hit.product.id);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setOwn({ name: '', barcode: code });
      else setNote(t('Could not look it up.'));
    }
  };

  return (
    <div className="card stack">
      <h3>{t('Add an item')}</h3>
      <div className="row">
        <Scanner compact onCode={(c) => void onCode(c)} />
        <input
          placeholder={t('Name or barcode')}
          aria-label={t('Name or barcode')}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setNote(null);
          }}
        />
      </div>
      {note ? <span className="muted small">{note}</span> : null}
      <ErrorNote error={act.error} />
      {term && found.data?.items.length ? (
        <div className="stack" style={{ gap: 4 }}>
          {found.data.items.map((p) => (
            <button
              key={p.id}
              className="ghost row"
              style={{ justifyContent: 'flex-start', gap: 8 }}
              disabled={act.busy}
              onClick={() => void add(p.id)}
            >
              {p.imageUrl ? (
                <img
                  src={p.imageUrl}
                  alt=""
                  width={32}
                  height={32}
                  style={{ objectFit: 'cover' }}
                />
              ) : null}
              <span>{p.name}</span>
            </button>
          ))}
        </div>
      ) : null}
      {own ? (
        <form className="stack" onSubmit={(e) => void addOwnItem(e)} data-testid="own-item-form">
          <label>
            {t('Name, as {supplier} calls it', { supplier: supplierName })}
            <input
              autoFocus
              value={own.name}
              maxLength={200}
              onChange={(e) => setOwn({ ...own, name: e.target.value })}
            />
          </label>
          <label>
            {t('Barcode (optional)')}
            <input
              value={own.barcode}
              maxLength={64}
              autoCapitalize="none"
              onChange={(e) => setOwn({ ...own, barcode: e.target.value })}
            />
          </label>
          <span className="muted small">
            {t('Only on this supplier’s list. Your own products and stock stay as they are.')}
          </span>
          <div className="row">
            <button disabled={act.busy || !own.name.trim()}>{t('Add to the list')}</button>
            <button type="button" className="ghost" onClick={() => setOwn(null)}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : term && !found.loading ? (
        <button
          type="button"
          className="ghost"
          style={{ alignSelf: 'flex-start', textAlign: 'left' }}
          data-testid="own-item-open"
          onClick={() =>
            setOwn(
              /^\d{4,}$/.test(term) ? { name: '', barcode: term } : { name: term, barcode: '' },
            )
          }
        >
          {found.data?.items.length
            ? t('None of these? Add “{q}” to this list only', { q: term })
            : t('Not one of your products. Add “{q}” to this list only', { q: term })}
        </button>
      ) : null}
      <AiPrompt
        title={t('Import the price list with your AI assistant')}
        intro={t(
          'Give it the supplier’s price list as a file or photos. It fills this list; your products stay as they are.',
        )}
        prompt={manualSupplierImportPrompt(supplierName)}
        testId="supplier-import-prompt"
      />
    </div>
  );
}

/** Rows drawn at a time. A list no longer than this looks as it always did. */
const PART = 30;

/**
 * Decided 2026-12-29 (issue 165): a long list is drawn in parts with a search, and its archived
 * items wait behind a button. All 556 rows with full-size photos froze the page, and Order with it.
 */
function ItemList({
  supplierId,
  items,
  cats,
  onChanged,
}: {
  supplierId: string;
  items: Item[];
  cats: SupplierCategory[];
  onChanged: () => void;
}) {
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [picked, setCat] = useState<CatFilter>('');
  // A category taken off while it was picked: back to all.
  const cat = picked === OTHER || cats.some((c) => c.id === picked) ? picked : '';
  const act = useAction();
  const long = items.length > PART;
  const needle = long ? q.trim().toLowerCase() : '';
  const archived = long ? items.filter((i) => i.archived).length : 0;
  const found = items.filter(
    (i) =>
      (!long || showArchived || !i.archived) &&
      (!needle ||
        [i.name, i.supplierName, i.barcode, i.productCode].some((x) =>
          (x ?? '').toLowerCase().includes(needle),
        )),
  );
  const shown = cats.length ? found.filter((i) => inCategory(cat, i)) : found;
  const parts = useParts(shown.length, PART, `${needle}|${showArchived}|${cat}`);

  /** Decided 2026-12-29 (issue 166): what a search found goes into one category at once. */
  const moveShown = async (value: string) => {
    const name = value === OTHER ? t('Other') : cats.find((c) => c.id === value)?.name;
    if (!name) return;
    if (!window.confirm(t('Put these {n} items in {name}?', { n: shown.length, name }))) return;
    const r = await act.run(() =>
      put(`/market/custom-suppliers/${supplierId}/item-categories`, {
        categoryId: categoryValue(value),
        itemIds: shown.map((i) => i.id),
      }),
    );
    if (r) onChanged();
  };
  return (
    <>
      {long ? (
        <input
          type="search"
          value={q}
          onChange={(e) => {
            // A new search looks in every category.
            if (!q) setCat('');
            setQ(e.target.value);
          }}
          placeholder={t('Search this list')}
          aria-label={t('Search this list')}
          enterKeyHint="search"
        />
      ) : null}
      {archived ? (
        <div className="row">
          <button
            type="button"
            className="ghost"
            aria-pressed={showArchived}
            onClick={() => setShowArchived((x) => !x)}
          >
            {showArchived ? t('Hide archived') : t('Show archived ({n})', { n: archived })}
          </button>
        </div>
      ) : null}
      <CategoryChips cats={cats} items={found} cat={cat} onPick={setCat} />
      {cats.length && needle && shown.length > 1 ? (
        <label className="row" style={{ gap: 8 }}>
          <span className="small">{t('Put these {n} items in', { n: shown.length })}</span>
          <select
            value=""
            disabled={act.busy}
            data-testid="move-shown"
            onChange={(e) => void moveShown(e.target.value)}
          >
            <option value="">{t('Choose…')}</option>
            <CategoryOptions cats={cats} />
          </select>
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      {!shown.length ? <div className="empty">{t('No items match.')}</div> : null}
      <div className="stack">
        {shown.slice(0, parts.n).map((i) => (
          <ItemRow key={i.id} supplierId={supplierId} item={i} cats={cats} onChanged={onChanged} />
        ))}
      </div>
      <ShowMore n={parts.n} total={shown.length} more={parts.more} />
    </>
  );
}

/** One item on the list: its photo, box or piece, pieces in a box and the price. */
function ItemRow({
  supplierId,
  item,
  cats,
  onChanged,
}: {
  supplierId: string;
  item: Item;
  cats: SupplierCategory[];
  onChanged: () => void;
}) {
  const act = useAction();
  const [unitsPerBox, setUnitsPerBox] = useState(String(item.unitsPerBox));
  const [supplierName, setSupplierName] = useState(item.supplierName ?? '');
  const [price, setPrice] = useState(item.price === null ? '' : String(item.price));
  const [piecePrice, setPiecePrice] = useState(
    item.piecePrice == null ? '' : String(item.piecePrice),
  );
  // Selling by the piece can turn the saved piece price into the price.
  useEffect(() => setPrice(item.price === null ? '' : String(item.price)), [item.price]);
  useEffect(
    () => setPiecePrice(item.piecePrice == null ? '' : String(item.piecePrice)),
    [item.piecePrice],
  );
  const url = `/market/custom-suppliers/${supplierId}/items/${item.id}`;

  const save = async (body: Record<string, unknown>) => {
    const r = await act.run(() => patch(url, body, { ifMatch: item.version }));
    if (r) onChanged();
  };

  const photo = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    const img = await act.run(() => post<{ imageKey: string }>('/market/product-images', form));
    if (img) await save({ imageKey: img.imageKey });
  };

  const priceValue = price.trim() === '' ? null : Number(price);
  const pieceValue = piecePrice.trim() === '' ? null : Number(piecePrice);
  const nameValue = supplierName.trim() || null;
  const linked = item.productId !== null;
  const changed =
    nameValue !== (item.supplierName ?? null) ||
    (item.unit === 'box' &&
      (Number(unitsPerBox) !== item.unitsPerBox || pieceValue !== (item.piecePrice ?? null))) ||
    priceValue !== item.price;

  return (
    <div className={`card stack${item.archived ? ' muted' : ''}`}>
      <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
        <label style={{ cursor: item.archived ? 'default' : 'pointer' }}>
          {item.imageUrl ? (
            <img
              src={item.thumbnailUrl ?? item.imageUrl}
              alt={item.supplierName ?? item.name}
              loading="lazy"
              decoding="async"
              width={64}
              height={64}
              style={{ objectFit: 'cover', borderRadius: 8 }}
            />
          ) : (
            <span className="pill">{t('Add photo')}</span>
          )}
          {!item.archived ? (
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => void photo(e.target.files)}
            />
          ) : null}
        </label>
        <div className="stack" style={{ gap: 2, flex: 1 }}>
          <strong>{item.supplierName ?? item.name}</strong>
          {item.supplierName && item.supplierName !== item.name ? (
            <span className="muted small">{t('Your name: {name}', { name: item.name })}</span>
          ) : null}
          <span className="muted small">
            {[item.barcode, item.productCode].filter(Boolean).join(' · ')}
          </span>
          <span className="small">
            {item.unit === 'box' ? t('Box of {n}', { n: item.unitsPerBox }) : t('By the piece')}
            {item.price !== null ? ` · ${won(item.price)}` : ''}
            {item.unit === 'box' && item.unitsPerBox > 1 && item.pricePerPiece != null
              ? ` · ${t('{price} a piece', { price: won(item.pricePerPiece) })}`
              : ''}
          </span>
        </div>
        {item.archived ? (
          <span className="pill grey">{t('Archived')}</span>
        ) : (
          <button
            className="ghost"
            disabled={act.busy}
            onClick={() => void save({ archived: true })}
          >
            {t('Remove')}
          </button>
        )}
      </div>
      {!item.archived ? (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <select
            aria-label={t('Sold by')}
            value={item.alsoByPiece ? 'both' : item.unit}
            disabled={act.busy}
            onChange={(e) =>
              void save(
                e.target.value === 'piece'
                  ? { unit: 'piece' }
                  : { unit: 'box', alsoByPiece: e.target.value === 'both' },
              )
            }
          >
            <option value="box">{t('Box')}</option>
            <option value="piece">{t('Piece')}</option>
            <option value="both">{t('Box or piece')}</option>
          </select>
          {cats.length ? (
            <select
              aria-label={t('Category')}
              value={item.categoryId ?? OTHER}
              disabled={act.busy}
              onChange={(e) => void save({ categoryId: categoryValue(e.target.value) })}
            >
              <CategoryOptions cats={cats} />
            </select>
          ) : null}
          {item.unit === 'box' ? (
            <label className="row" style={{ gap: 4 }}>
              <span className="small">{t('Pieces in a box')}</span>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                style={{ width: 80 }}
                value={unitsPerBox}
                onChange={(e) => setUnitsPerBox(e.target.value)}
              />
            </label>
          ) : null}
          <label className="row" style={{ gap: 4 }}>
            <span className="small">
              {item.unit === 'box' ? t('Price per box (optional)') : t('Price (optional)')}
            </span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              style={{ width: 110 }}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
            />
          </label>
          {item.unit === 'box' ? (
            <label className="row" style={{ gap: 4 }}>
              <span className="small">{t('Price per piece (optional)')}</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                style={{ width: 110 }}
                value={piecePrice}
                placeholder={item.pricePerPiece == null ? '' : String(item.pricePerPiece)}
                onChange={(e) => setPiecePrice(e.target.value)}
              />
            </label>
          ) : null}
          <label className="stack" style={{ gap: 4, flex: '1 1 100%' }}>
            <span className="small">
              {linked ? t('Supplier’s name for it (optional)') : t('Supplier’s name for it')}
            </span>
            <input
              value={supplierName}
              maxLength={200}
              placeholder={linked ? item.name : ''}
              onChange={(e) => setSupplierName(e.target.value)}
            />
          </label>
          {changed ? (
            <button
              disabled={act.busy || (!linked && !nameValue)}
              onClick={() =>
                void save({
                  ...(item.unit === 'box'
                    ? { unitsPerBox: Number(unitsPerBox), piecePrice: pieceValue }
                    : {}),
                  price: priceValue,
                  supplierName: nameValue,
                })
              }
            >
              {t('Save')}
            </button>
          ) : null}
          <ItemLink key={item.version} item={item} busy={act.busy} save={save} />
        </div>
      ) : null}
      <ErrorNote error={act.error} />
    </div>
  );
}

/**
 * Decided 2026-12-30 (owner, issue 209): which of the store's products the item is, if any. Its own
 * barcode and code are edited here while it has none; a linked one shows the product's.
 */
function ItemLink({
  item,
  busy,
  save,
}: {
  item: Item;
  busy: boolean;
  save: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const linked = item.productId !== null;
  return (
    <details
      style={{ flex: '1 1 100%' }}
      onToggle={(e) => setOpen(e.currentTarget.open)}
      data-testid="item-link"
    >
      <summary className="small">
        {linked ? t('Linked to your product') : t('Not one of your products')}
      </summary>
      {open ? (
        <div className="stack" style={{ gap: 8, paddingTop: 8 }}>
          {linked ? (
            <>
              <span className="muted small">
                {t('Orders of it go into the stock of {name}.', { name: item.name })}
              </span>
              <button
                type="button"
                className="ghost"
                style={{ alignSelf: 'flex-start' }}
                disabled={busy}
                onClick={() => void save({ productId: null })}
              >
                {t('Take the link off')}
              </button>
            </>
          ) : (
            <OwnCodes item={item} busy={busy} save={save} />
          )}
        </div>
      ) : null}
    </details>
  );
}

function OwnCodes({
  item,
  busy,
  save,
}: {
  item: Item;
  busy: boolean;
  save: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [barcode, setBarcode] = useState(item.barcode ?? '');
  const [code, setCode] = useState(item.productCode ?? '');
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const found = useLoad(
    () =>
      term
        ? get<{ items: ProductHit[] }>(`/market/products?limit=8&q=${encodeURIComponent(term)}`)
        : Promise.resolve({ items: [] as ProductHit[] }),
    [term],
  );
  const changed =
    barcode.trim() !== (item.barcode ?? '') || code.trim() !== (item.productCode ?? '');
  return (
    <>
      <span className="muted small">
        {t(
          'You can order it all the same. When you add a product with this barcode, it is linked by itself.',
        )}
      </span>
      <div className="row" style={{ alignItems: 'end' }}>
        <label className="stack" style={{ gap: 4, flex: '1 1 130px' }}>
          <span className="small">{t('Barcode')}</span>
          <input
            value={barcode}
            maxLength={64}
            autoCapitalize="none"
            onChange={(e) => setBarcode(e.target.value)}
          />
        </label>
        <label className="stack" style={{ gap: 4, flex: '1 1 100px' }}>
          <span className="small">{t('Supplier’s code')}</span>
          <input
            value={code}
            maxLength={64}
            autoCapitalize="none"
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        {changed ? (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void save({
                ...(barcode.trim() !== (item.barcode ?? '')
                  ? { barcodes: barcode.trim() ? [{ barcode: barcode.trim() }] : [] }
                  : {}),
                productCode: code.trim() || null,
              })
            }
          >
            {t('Save')}
          </button>
        ) : null}
      </div>
      <label className="stack" style={{ gap: 4 }}>
        <span className="small">{t('Is it one of your products? Find it to link them')}</span>
        <input
          type="search"
          value={q}
          placeholder={t('Name or barcode')}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      {found.data?.items.map((p) => (
        <button
          key={p.id}
          type="button"
          className="ghost"
          style={{ justifyContent: 'flex-start', textAlign: 'left' }}
          disabled={busy}
          onClick={() => void save({ productId: p.id })}
        >
          {t('Link to {name}', { name: p.name })}
        </button>
      ))}
    </>
  );
}
