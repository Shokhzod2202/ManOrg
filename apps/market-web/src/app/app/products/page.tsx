'use client';
import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AiPrompt } from '../../../components/ai-prompt';
import { PRODUCTS_PROMPT } from '../../../lib/ai-prompts';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { del, get, patch, post, put } from '../../../lib/api';
import { count, seoulDate, won } from '../../../lib/format';
import { DateField } from '../../../components/date-field';
import { ProductCard } from '../../../components/product-card';
import { BulkPictures } from '../../../components/bulk-pictures';
import { ShareCatalog } from '../../../components/share-catalog';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';
import { barcodeToSave, parseScaleBarcode } from '../../../lib/scale-barcode';
import { mark, t } from '../../../lib/i18n';
import type { SellUnit } from '../../../lib/sell-unit';

export interface Product {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  caseQuantity: number | null;
  sellUnit: SellUnit;
  halalStatus: 'halal' | 'not_halal' | 'unknown';
  halalCertNo: string | null;
  halalCertUntil: string | null;
  hidden: boolean;
  available: boolean;
  expiryDate: string | null;
  imageKey: string | null;
  imageUrl: string | null;
  sale: { salePrice: number; until: string | null } | null;
  anchorPrice: number | null;
  barcodes: { id: string; barcode: string; unitsPerScan: number }[];
  type: { id: string; name: string } | null;
  version: number;
}

/** Decided 2026-12-08 (owner): a category; each product is in one or none. */
export interface Category {
  id: string;
  name: string;
  productCount: number;
}
interface Categories {
  items: Category[];
  uncategorized: number;
  total: number;
  noBarcode: number;
}
interface Page {
  items: Product[];
  nextCursor: string | null;
  total: number;
}

interface TierPrices {
  anchorPrice: number | null;
  items: {
    tierId: string;
    name: string;
    discountPercent: number;
    fixedPrice: number | null;
    unitPrice: number | null;
  }[];
}

const num = (v: string) => (v.trim() === '' ? undefined : Number(v));
const orNull = (v: string) => (v.trim() === '' ? null : v.trim());

/**
 * Decided 2026-12-08 (owner): an optional picture. Chosen from the phone (camera or gallery),
 * uploaded at once, shown before saving, and removable.
 */
function PicturePicker({
  url,
  onChange,
}: {
  url: string | null;
  onChange: (next: { imageKey: string | null; imageUrl: string | null }) => void;
}) {
  const act = useAction();
  async function pick(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.set('file', file);
    const r = await act.run(() =>
      post<{ imageKey: string; imageUrl: string }>('/market/product-images', form),
    );
    if (r) onChange(r);
  }
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="picture">
      <span className="row" style={{ gap: 10, alignItems: 'center' }}>
        <span className="product-card-pic" style={{ width: 72, height: 80 }}>
          {url ? <img src={url} alt="" /> : <span className="muted small">{t('None')}</span>}
        </span>
        <span className="stack" style={{ gap: 6 }}>
          <label className="btn ghost small-btn" style={{ display: 'inline-flex' }}>
            {act.busy ? t('Uploading…') : url ? t('Change picture') : t('Add picture')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => void pick(e.target.files?.[0])}
            />
          </label>
          {url ? (
            <button
              type="button"
              className="link"
              onClick={() => onChange({ imageKey: null, imageUrl: null })}
            >
              {t('Remove picture')}
            </button>
          ) : null}
        </span>
      </span>
      <span className="muted small">{t('Optional. A photo or picture up to 5 MB.')}</span>
      <ErrorNote error={act.error} />
    </div>
  );
}

/**
 * Decided 2026-12-08 (owner): a product's category. "New category…" opens a name field right
 * here, so a category is made while adding a product, without leaving the form.
 */
function CategoryField({
  value,
  categories,
  onChange,
  onCreated,
}: {
  value: string;
  categories: Category[];
  onChange: (id: string) => void;
  onCreated: (c: Category) => void;
}) {
  const [making, setMaking] = useState(false);
  const [name, setName] = useState('');
  const act = useAction();
  async function make() {
    if (!name.trim()) return;
    const c = await act.run(() => post<Category>('/market/product-categories', { name }));
    if (!c) return;
    onCreated(c);
    onChange(c.id);
    setName('');
    setMaking(false);
  }
  return (
    <label>
      {t('Category')}
      {making ? (
        <span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void make();
              }
            }}
            placeholder={t('e.g. Drinks')}
            aria-label={t('New category name')}
            autoFocus
          />
          <button type="button" disabled={act.busy || !name.trim()} onClick={() => void make()}>
            {t('Add')}
          </button>
          <button type="button" className="ghost" onClick={() => setMaking(false)}>
            {t('Cancel')}
          </button>
        </span>
      ) : (
        <select
          value={value}
          onChange={(e) => (e.target.value === '+new' ? setMaking(true) : onChange(e.target.value))}
          data-testid="category-select"
        >
          <option value="">{t('No category')}</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value="+new">{t('New category…')}</option>
        </select>
      )}
      <ErrorNote error={act.error} />
    </label>
  );
}

/** Decided 2026-12-08 (owner): the categories, with how many products each holds; add and rename. */
function CategoryManager({ cats, onChanged }: { cats: Categories; onChanged: () => void }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [rename, setRename] = useState('');
  const act = useAction();
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    if (await act.run(() => post<Category>('/market/product-categories', { name }))) {
      setName('');
      onChanged();
    }
  }
  async function save(id: string) {
    if (
      await act.run(() => patch<Category>(`/market/product-categories/${id}`, { name: rename }))
    ) {
      setEditing(null);
      onChanged();
    }
  }
  return (
    <div className="card stack" data-testid="categories">
      <h3 style={{ margin: 0 }}>{t('Categories')}</h3>
      {cats.items.length ? (
        <div className="cat-list">
          {cats.items.map((c) =>
            editing === c.id ? (
              <form
                key={c.id}
                className="row"
                style={{ gap: 6, flexWrap: 'nowrap' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void save(c.id);
                }}
              >
                <input
                  value={rename}
                  onChange={(e) => setRename(e.target.value)}
                  aria-label={t('Category name')}
                  autoFocus
                />
                <button disabled={act.busy || !rename.trim()}>{t('Save')}</button>
                <button type="button" className="ghost" onClick={() => setEditing(null)}>
                  {t('Cancel')}
                </button>
              </form>
            ) : (
              <div key={c.id} className="cat-row">
                <span className="grow">
                  <b>{c.name}</b>{' '}
                  <span className="muted small">{count(c.productCount, 'product')}</span>
                </span>
                <button
                  className="link"
                  onClick={() => {
                    setEditing(c.id);
                    setRename(c.name);
                  }}
                >
                  {t('Rename')}
                </button>
              </div>
            ),
          )}
        </div>
      ) : (
        <span className="muted small">
          {t('No categories yet. Make one, then choose it when you add or edit a product.')}
        </span>
      )}
      <form className="row" style={{ gap: 6, flexWrap: 'nowrap' }} onSubmit={add}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('e.g. Drinks')}
          aria-label={t('New category name')}
        />
        <button disabled={act.busy || !name.trim()} style={{ whiteSpace: 'nowrap' }}>
          {t('Add')}
        </button>
      </form>
      <ErrorNote error={act.error} />
    </div>
  );
}

/** New product, or editing one (name, code, barcode, pack, price, expiry, halal, picture). */
function ProductForm({
  product,
  onDone,
  barcode = '',
  categories,
  onCategory,
  category = '',
}: {
  product?: Product;
  onDone: (p: Product) => void;
  barcode?: string;
  categories: Category[];
  /** A category was made here; the page adds it to its list. */
  onCategory: (c: Category) => void;
  /** The category a new product starts in (the one being looked at). */
  category?: string;
}) {
  const [typeId, setTypeId] = useState(product ? (product.type?.id ?? '') : category);
  const [f, setF] = useState({
    name: product?.name ?? '',
    productCode: product?.productCode ?? '',
    packQuantity: product?.packQuantity != null ? String(product.packQuantity) : '',
    packUnit: product?.packUnit ?? '',
    caseQuantity: product?.caseQuantity != null ? String(product.caseQuantity) : '',
    sellUnit: product?.sellUnit ?? 'box',
    halalStatus: product?.halalStatus ?? 'halal',
    halalCertNo: product?.halalCertNo ?? '',
    halalCertUntil: product?.halalCertUntil ?? '',
    expiryDate: product?.expiryDate ?? '',
    anchorPrice: '',
    barcode,
  });
  const [picture, setPicture] = useState<{ imageKey: string | null; imageUrl: string | null }>({
    imageKey: product?.imageKey ?? null,
    imageUrl: product?.imageUrl ?? null,
  });
  const act = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const expiryPast =
    !!f.expiryDate && f.expiryDate < seoulDate() && f.expiryDate !== product?.expiryDate;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (expiryPast) return;
    const fields = {
      name: f.name,
      productCode: orNull(f.productCode),
      packQuantity: f.packQuantity.trim() === '' ? null : Number(f.packQuantity),
      packUnit: orNull(f.packUnit),
      caseQuantity: f.caseQuantity.trim() === '' ? null : Number(f.caseQuantity),
      sellUnit: f.sellUnit as SellUnit,
      halalStatus: f.halalStatus,
      halalCertNo: orNull(f.halalCertNo),
      halalCertUntil: orNull(f.halalCertUntil),
      expiryDate: orNull(f.expiryDate),
      imageKey: picture.imageKey,
      typeId: typeId || null,
    };
    const saved = await act.run(() =>
      product
        ? patch<Product>(`/market/products/${product.id}`, fields, { ifMatch: product.version })
        : post<Product>('/market/products', {
            ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)),
            anchorPrice: num(f.anchorPrice),
            barcodes: f.barcode ? [{ barcode: barcodeToSave(f.barcode) }] : [],
          }),
    );
    if (saved) onDone(saved);
  }

  return (
    <form className={product ? 'form product-panel' : 'card form'} onSubmit={submit}>
      {product ? null : <h3>{t('New product')}</h3>}
      <PicturePicker url={picture.imageUrl} onChange={setPicture} />
      <div className="row">
        <label>
          {t('Name')}
          <input value={f.name} onChange={set('name')} required />
          <FieldError fields={act.fields} name="name" />
        </label>
        <CategoryField
          value={typeId}
          categories={categories}
          onChange={setTypeId}
          onCreated={onCategory}
        />
        <label>
          {t('Product code')}
          <input value={f.productCode} onChange={set('productCode')} placeholder={t('SKU-1001')} />
        </label>
        {product ? null : (
          <label>
            {t('Barcode')}
            <input value={f.barcode} onChange={set('barcode')} inputMode="numeric" />
            <span className="muted small">{t(BARCODE_HINT)}</span>
            <FieldError fields={act.fields} name="barcodes.0.barcode" />
          </label>
        )}
      </div>
      <div className="row">
        <label>
          {t('Pack size')}
          <input
            value={f.packQuantity}
            onChange={set('packQuantity')}
            inputMode="decimal"
            placeholder="5"
          />
        </label>
        <label>
          {t('Unit')}
          <select value={f.packUnit} onChange={set('packUnit')}>
            <option value="">—</option>
            {['g', 'kg', 'pc', 'L', 'mL'].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
        <label>
          {t('Items in one box')}
          <input
            value={f.caseQuantity}
            onChange={set('caseQuantity')}
            inputMode="numeric"
            placeholder="12"
            data-testid="case-quantity"
          />
          <FieldError fields={act.fields} name="caseQuantity" />
        </label>
        {/* Decided 2026-12-08 (owner): how stores order it; by the box unless changed. */}
        <label>
          {t('Stores order by')}
          <select
            value={f.sellUnit}
            onChange={set('sellUnit')}
            disabled={f.caseQuantity.trim() === ''}
            data-testid="sell-unit"
          >
            <option value="box">{t('The box only')}</option>
            <option value="item">{t('The item only')}</option>
            <option value="both">{t('Box or item (store chooses)')}</option>
          </select>
          {f.caseQuantity.trim() === '' ? (
            <span className="muted small">
              {t('Enter the items in one box to sell by the box.')}
            </span>
          ) : null}
          <FieldError fields={act.fields} name="sellUnit" />
        </label>
        {product ? null : (
          <label>
            {t('Price (₩)')}
            <input value={f.anchorPrice} onChange={set('anchorPrice')} inputMode="numeric" />
            <FieldError fields={act.fields} name="anchorPrice" />
          </label>
        )}
        <label>
          {t('Expiry date')}
          <DateField
            label={t('Expiry date')}
            value={f.expiryDate}
            min={seoulDate()}
            onChange={(v) => setF({ ...f, expiryDate: v })}
          />
          {expiryPast ? <span className="field-error">{t('This day has passed.')}</span> : null}
          <FieldError fields={act.fields} name="expiryDate" />
        </label>
      </div>
      <div className="row">
        <label>
          {t('Halal')}
          <select value={f.halalStatus} onChange={set('halalStatus')}>
            <option value="halal">{t('Halal')}</option>
            <option value="not_halal">{t('Not halal')}</option>
            <option value="unknown">{t('Unknown')}</option>
          </select>
        </label>
        <label>
          {t('Certificate number')}
          <input value={f.halalCertNo} onChange={set('halalCertNo')} />
        </label>
        <label>
          {t('Certificate valid until')}
          <DateField
            label={t('Certificate valid until')}
            value={f.halalCertUntil}
            onChange={(v) => setF({ ...f, halalCertUntil: v })}
          />
        </label>
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>{product ? t('Save changes') : t('Save product')}</button>
      </div>
    </form>
  );
}

/**
 * Decided 2026-12-08 (owner): put a product on sale. The sale price must be below the price
 * (shown next to it), optionally until a last day; every store pays the lower price meanwhile.
 */
function SalePanel({ p, onChanged }: { p: Product; onChanged: (p: Product) => void }) {
  const [price, setPrice] = useState(p.sale ? String(p.sale.salePrice) : '');
  const [until, setUntil] = useState(p.sale?.until ?? '');
  const act = useAction();
  const value = Number(price);
  const off =
    p.anchorPrice && value > 0 && value < p.anchorPrice
      ? Math.round(((p.anchorPrice - value) / p.anchorPrice) * 100)
      : null;
  async function save(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      put<Product>(`/market/products/${p.id}/sale`, { salePrice: value, until: until || null }),
    );
    if (r) onChanged(r);
  }
  async function end() {
    if (
      !window.confirm(
        t('End the sale of {name}? Stores pay the usual price again.', { name: p.name }),
      )
    )
      return;
    const r = await act.run(() => post<Product>(`/market/products/${p.id}/sale/end`));
    if (r) onChanged(r);
  }
  if (p.anchorPrice === null)
    return (
      <div className="product-panel muted small">{t('Set the price first, under Prices.')}</div>
    );
  return (
    <form className="form product-panel" onSubmit={save} data-testid="sale-panel">
      <p className="muted small" style={{ margin: 0 }}>
        {p.sale
          ? t('On sale for {price}, usual price {anchor}.', {
              price: won(p.sale.salePrice),
              anchor: won(p.anchorPrice),
            })
          : t('Usual price {anchor}. Every store pays the sale price while it runs.', {
              anchor: won(p.anchorPrice),
            })}
      </p>
      <div className="row">
        <label>
          {t('Sale price (₩)')}
          <input
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            inputMode="numeric"
            required
          />
          {off !== null ? <span className="muted small">{t('{n}% off', { n: off })}</span> : null}
          <FieldError fields={act.fields} name="salePrice" />
        </label>
        <label>
          {t('Last sale day (optional)')}
          <DateField
            label={t('Last sale day (optional)')}
            value={until}
            min={seoulDate()}
            onChange={setUntil}
          />
          <FieldError fields={act.fields} name="until" />
        </label>
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy || !(value >= 0) || price.trim() === ''}>
          {p.sale ? t('Change sale') : t('Put on sale')}
        </button>
        {p.sale ? (
          <button type="button" className="ghost" disabled={act.busy} onClick={() => void end()}>
            {t('End sale')}
          </button>
        ) : null}
      </div>
    </form>
  );
}

type Panel = 'edit' | 'prices' | 'sale' | null;

const BARCODE_HINT = mark(
  'Optional, but advised: deliveries between suppliers and stores are matched by barcode.',
);

/**
 * Decided 2026-12-09 (owner): a product's barcodes, added and removed on the product. A barcode is
 * how a supplier's item and a store's item are known to be the same, whatever their names.
 */
function Barcodes({ p, onChanged }: { p: Product; onChanged: (p: Product) => void }) {
  const [code, setCode] = useState('');
  const [per, setPer] = useState('1');
  const act = useAction();
  async function add(e: FormEvent) {
    e.preventDefault();
    const n = await act.run(() =>
      post<Product>(`/market/products/${p.id}/barcodes`, {
        barcode: barcodeToSave(code),
        unitsPerScan: Number(per) || 1,
      }),
    );
    if (n) {
      setCode('');
      setPer('1');
      onChanged(n);
    }
  }
  return (
    <form className="form product-panel" onSubmit={add} data-testid="barcodes">
      <b>{t('Barcodes')}</b>
      {p.barcodes.length ? (
        <div className="row wrap" style={{ gap: 8 }}>
          {p.barcodes.map((b) => (
            <span key={b.id} className="pill grey barcode-pill">
              {b.barcode}
              {b.unitsPerScan > 1 ? ` · ×${b.unitsPerScan}` : ''}
              <button
                type="button"
                className="link"
                aria-label={t('Remove barcode {code}', { code: b.barcode })}
                disabled={act.busy}
                onClick={() =>
                  void act.run(async () =>
                    onChanged(await del<Product>(`/market/products/${p.id}/barcodes/${b.id}`)),
                  )
                }
              >
                ×
              </button>
            </span>
          ))}
        </div>
      ) : (
        <div className="notice warn small">
          {t('No barcode yet.')} {t(BARCODE_HINT)}
        </div>
      )}
      <div className="row">
        <label>
          {t('Add barcode')}
          <input
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="numeric"
            data-testid="barcode-input"
          />
          <FieldError fields={act.fields} name="barcode" />
          {parseScaleBarcode(code) ? (
            <span className="muted small" data-testid="scale-hint">
              {t('Scale label: saves the item code {code}.', {
                code: parseScaleBarcode(code)!.itemCode,
              })}
            </span>
          ) : null}
        </label>
        <label>
          {t('One scan counts as')}
          <input
            value={per}
            onChange={(e) => setPer(e.target.value)}
            inputMode="numeric"
            style={{ maxWidth: 120 }}
          />
          <span className="muted small">{t('1 for an item, the box size for a box barcode.')}</span>
        </label>
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button className="ghost" disabled={act.busy || !code.trim()}>
          {t('Add barcode')}
        </button>
      </div>
    </form>
  );
}

function Card({
  p,
  seller,
  onChanged,
  number,
  categories,
  onCategory,
}: {
  p: Product;
  seller: boolean;
  onChanged: (p: Product) => void;
  number: number;
  categories: Category[];
  onCategory: (c: Category) => void;
}) {
  const [panel, setPanel] = useState<Panel>(null);
  const act = useAction();
  const toggle = (field: 'hidden' | 'available') =>
    act.run(async () =>
      onChanged(
        await patch<Product>(
          `/market/products/${p.id}`,
          { [field]: !p[field] },
          { ifMatch: p.version },
        ),
      ),
    );
  const open = (next: Panel) => setPanel(panel === next ? null : next);
  const price = p.sale ? p.sale.salePrice : p.anchorPrice;
  return (
    <div className="stack" style={{ gap: 0 }}>
      <ProductCard
        p={p}
        price={price}
        was={p.sale ? p.anchorPrice : null}
        testId={`product-${p.name}`}
        number={number}
        warn={p.barcodes.length ? undefined : t('No barcode')}
      >
        <button className="link" onClick={() => open('edit')}>
          {t('Edit')}
        </button>
        {seller ? (
          <>
            <button className="link" onClick={() => open('prices')}>
              {t('Prices')}
            </button>
            <button className="link" onClick={() => open('sale')}>
              {p.sale ? t('Sale') : t('Put on sale')}
            </button>
            <button className="link" onClick={() => void toggle('hidden')} disabled={act.busy}>
              {p.hidden ? t('Show') : t('Hide')}
            </button>
          </>
        ) : null}
        <button className="link" onClick={() => void toggle('available')} disabled={act.busy}>
          {p.available ? t('Mark unavailable') : t('Mark available')}
        </button>
        <ErrorNote error={act.error} />
      </ProductCard>
      {panel ? (
        <div className="card" style={{ marginTop: 6 }}>
          {panel === 'edit' ? (
            <>
              <Barcodes p={p} onChanged={onChanged} />
              <ProductForm
                product={p}
                categories={categories}
                onCategory={onCategory}
                onDone={(n) => {
                  onChanged(n);
                  setPanel(null);
                }}
              />
            </>
          ) : null}
          {panel === 'sale' ? (
            <SalePanel
              p={p}
              onChanged={(n) => {
                onChanged(n);
                setPanel(null);
              }}
            />
          ) : null}
          {panel === 'prices' ? (
            <div className="product-panel">
              <form
                className="row"
                style={{ marginBottom: '0.6rem' }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const v = Number(new FormData(e.currentTarget).get('a'));
                  const r = await act.run(() =>
                    put<Product>(`/market/products/${p.id}/anchor-price`, { unitPrice: v }),
                  );
                  if (r) onChanged(r);
                }}
              >
                <span className="small">{t('Base price')}</span>
                <input
                  name="a"
                  defaultValue={p.anchorPrice ?? ''}
                  style={{ width: 140 }}
                  inputMode="numeric"
                />
                <button className="ghost">{t('Save')}</button>
              </form>
              <TierPriceEditor product={p} />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function TierPriceEditor({ product }: { product: Product }) {
  const state = useLoad(
    () => get<TierPrices>(`/market/products/${product.id}/tier-prices`),
    [product.id],
  );
  const act = useAction();
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length}
      empty={t('No price tiers yet. Add them under Price tiers.')}
    >
      {(d) => (
        <div className="stack">
          <table>
            <thead>
              <tr>
                <th>{t('Tier')}</th>
                <th className="num">{t('Price now')}</th>
                <th>{t('Fixed price')}</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((tier) => (
                <tr key={tier.tierId}>
                  <td>
                    {tier.name} <span className="muted small">−{tier.discountPercent}%</span>
                  </td>
                  <td className="num">{won(tier.unitPrice)}</td>
                  <td>
                    <form
                      className="row"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const v = new FormData(e.currentTarget).get('p') as string;
                        const r = await act.run(() =>
                          put<TierPrices>(
                            `/market/products/${product.id}/tier-prices/${tier.tierId}`,
                            {
                              unitPrice: v.trim() === '' ? null : Number(v),
                            },
                          ),
                        );
                        if (r) state.setData(r);
                      }}
                    >
                      <input
                        name="p"
                        defaultValue={tier.fixedPrice ?? ''}
                        placeholder={t('Use the discount')}
                        style={{ width: 140 }}
                      />
                      <button className="ghost" disabled={act.busy}>
                        {t('Set')}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ErrorNote error={act.error} />
        </div>
      )}
    </Loaded>
  );
}

type Status = '' | 'available' | 'unavailable' | 'on_sale' | 'hidden' | 'no_barcode';
const PAGE = 100;

/**
 * Decided 2026-12-08 (owner): every product, numbered, with the total; the next 100 load as you
 * reach the end. Filters: category (chips with counts), halal status and status.
 */
function listUrl(f: { q: string; cat: string; halal: string; status: Status }, cursor?: string) {
  const qs = new URLSearchParams({ limit: String(PAGE) });
  if (f.q) qs.set('q', f.q);
  if (f.cat) qs.set('category', f.cat);
  if (f.halal) qs.set('halal', f.halal);
  if (f.status === 'available') qs.set('available', 'true');
  if (f.status === 'unavailable') qs.set('available', 'false');
  if (f.status === 'on_sale') qs.set('on_sale', 'true');
  if (f.status === 'hidden') qs.set('hidden', 'true');
  if (f.status === 'no_barcode') qs.set('has_barcode', 'false');
  if (cursor) qs.set('cursor', cursor);
  return `/market/products?${qs.toString()}`;
}

export default function Products() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const admin = org?.role === 'admin';
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [cat, setCat] = useState('');
  const [halal, setHalal] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [pictures, setPictures] = useState(false);
  /** CAT-1: Catalog → Share catalog (distributor admins). */
  const [sharing, setSharing] = useState(false);
  // From the Scan tab (an unknown barcode): open New product with that barcode filled in.
  const [scanned, setScanned] = useState('');
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('barcode')?.trim();
    if (code) {
      setScanned(code);
      setAdding(true);
    }
  }, []);
  const filters = { q: query, cat, halal, status };
  const cats = useLoad(() => get<Categories>('/market/product-categories'), []);
  const state = useLoad(() => get<Page>(listUrl(filters)), [query, cat, halal, status]);
  // The pages after the first, loaded as the list reaches its end. They belong to the first page
  // they follow: new filters bring a new first page, and the old extra pages are dropped at once.
  const [extra, setExtra] = useState<{
    after: Page | null;
    items: Product[];
    cursor: string | null;
  }>({ after: null, items: [], cursor: null });
  const more =
    extra.after === state.data && state.data
      ? extra
      : { after: state.data, items: [] as Product[], cursor: state.data?.nextCursor ?? null };
  const setMore = (f: (m: typeof more) => typeof more) => setExtra(f(more));
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  async function loadMore() {
    if (!more.cursor || moreBusy) return;
    setMoreBusy(true);
    setMoreError(null);
    try {
      const base = more;
      const r = await get<Page>(listUrl(filters, base.cursor ?? undefined));
      // If the filters changed meanwhile, this page belongs to the old list and is never shown.
      setExtra((now) => {
        const m = now.after === base.after ? now : base;
        return { ...m, items: [...m.items, ...r.items], cursor: r.nextCursor };
      });
    } catch {
      setMoreError(t('Could not load more products. Try again.'));
    } finally {
      setMoreBusy(false);
    }
  }
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = end.current;
    if (!el || !more.cursor) return;
    const seen = new IntersectionObserver(
      (e) => {
        if (e[0]?.isIntersecting) void loadMore();
      },
      { rootMargin: '600px' },
    );
    seen.observe(el);
    return () => seen.disconnect();
  });
  const items = [...(state.data?.items ?? []), ...more.items];
  const total = state.data?.total ?? 0;
  const filtered = Boolean(query || cat || halal || status);
  const onSale = items.filter((p) => p.sale).length;
  const changed = (n: Product) => {
    const swap = (list: Product[]) => list.map((x) => (x.id === n.id ? n : x));
    const d = state.data;
    if (d?.items.some((x) => x.id === n.id)) {
      // A new first page keeps the pages after it.
      const next = { ...d, items: swap(d.items) };
      setExtra({ ...more, after: next });
      state.setData(next);
    } else setMore((m) => ({ ...m, items: swap(m.items) }));
  };
  const addCategory = () => void cats.reload();
  const catList = cats.data?.items ?? [];

  return (
    <div className="stack">
      <PageHead
        title={seller ? t('Products') : t('My products')}
        actions={
          admin ? (
            <span className="row" style={{ gap: 8 }}>
              <button onClick={() => setAdding(!adding)}>
                {adding ? t('Close') : t('New product')}
              </button>
              <button className="ghost" onClick={() => setManaging(!managing)}>
                {managing ? t('Close') : t('Categories')}
              </button>
              <button
                className="ghost"
                onClick={() => setPictures(!pictures)}
                data-testid="bulk-open"
              >
                {pictures ? t('Close') : t('Pictures')}
              </button>
              {seller ? (
                <button
                  className="ghost"
                  onClick={() => setSharing(!sharing)}
                  data-testid="share-catalog-open"
                >
                  {sharing ? t('Close') : t('Share catalog')}
                </button>
              ) : null}
              {seller ? (
                <Link className="btn ghost" href="/app/promotions">
                  {t('Promotions')}
                </Link>
              ) : null}
            </span>
          ) : null
        }
      />
      {admin && (
        <AiPrompt
          title={t('Let your AI assistant add products from a price list')}
          intro={t(
            'Copy this prompt, then give your assistant the supplier’s price list or catalog.',
          )}
          prompt={PRODUCTS_PROMPT}
          testId="ai-products"
        />
      )}
      {sharing && seller ? <ShareCatalog /> : null}
      {managing && cats.data ? <CategoryManager cats={cats.data} onChanged={addCategory} /> : null}
      {pictures ? (
        <BulkPictures onDone={() => void state.reload()} onClose={() => setPictures(false)} />
      ) : null}
      {adding ? (
        <ProductForm
          barcode={scanned}
          categories={catList}
          onCategory={addCategory}
          category={cat === 'none' ? '' : cat}
          onDone={() => {
            setAdding(false);
            void state.reload();
            void cats.reload();
          }}
        />
      ) : null}
      {cats.data?.noBarcode && status !== 'no_barcode' ? (
        <div className="notice warn row between wrap" data-testid="no-barcode-notice">
          <span>
            {t(
              cats.data.noBarcode === 1
                ? '1 product has no barcode.'
                : '{n} products have no barcode.',
              { n: cats.data.noBarcode },
            )}{' '}
            {seller
              ? t('Stores match your deliveries to their own items by barcode.')
              : t('Deliveries are matched to your items by barcode.')}
          </span>
          <button type="button" className="ghost" onClick={() => setStatus('no_barcode')}>
            {t('Show them')}
          </button>
        </div>
      ) : null}
      <input
        type="search"
        placeholder={t('Search by name, code or barcode')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {cats.data && (catList.length || cats.data.uncategorized !== cats.data.total) ? (
        <div
          className="chip-scroll"
          role="group"
          aria-label={t('Category')}
          data-testid="cat-chips"
        >
          <button className={`chip-btn${cat === '' ? ' on' : ''}`} onClick={() => setCat('')}>
            {t('All')} <span className="chip-n">{cats.data.total}</span>
          </button>
          {catList.map((c) => (
            <button
              key={c.id}
              className={`chip-btn${cat === c.id ? ' on' : ''}`}
              onClick={() => setCat(cat === c.id ? '' : c.id)}
            >
              {c.name} <span className="chip-n">{c.productCount}</span>
            </button>
          ))}
          {cats.data.uncategorized ? (
            <button
              className={`chip-btn${cat === 'none' ? ' on' : ''}`}
              onClick={() => setCat(cat === 'none' ? '' : 'none')}
            >
              {t('No category')} <span className="chip-n">{cats.data.uncategorized}</span>
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="filter-row">
        <select value={halal} onChange={(e) => setHalal(e.target.value)} aria-label={t('Halal')}>
          <option value="">{t('Any halal status')}</option>
          <option value="halal">{t('Halal')}</option>
          <option value="not_halal">{t('Not halal')}</option>
          <option value="unknown">{t('Halal unknown')}</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as Status)}
          aria-label={t('Status')}
        >
          <option value="">{t('Any status')}</option>
          <option value="available">{t('Available')}</option>
          <option value="unavailable">{t('Unavailable')}</option>
          {seller ? <option value="on_sale">{t('On sale')}</option> : null}
          {seller ? <option value="hidden">{t('Hidden')}</option> : null}
          <option value="no_barcode">{t('No barcode')}</option>
        </select>
      </div>
      {state.data ? (
        <div className="row between" style={{ alignItems: 'baseline' }} data-testid="product-total">
          <b>
            {filtered
              ? t('{n} of {total} products', { n: total, total: cats.data?.total ?? total })
              : count(total, 'product')}
          </b>
          {filtered ? (
            <button
              className="link"
              onClick={() => {
                setQ('');
                setCat('');
                setHalal('');
                setStatus('');
              }}
            >
              {t('Clear filters')}
            </button>
          ) : null}
        </div>
      ) : null}
      {seller && onSale ? (
        <span className="muted small">
          {onSale === 1
            ? t('{n} product on sale', { n: 1 })
            : t('{n} products on sale', { n: onSale })}
        </span>
      ) : null}
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={
          filtered
            ? t('No products match. Try other filters.')
            : t('No products yet. Add your first one.')
        }
      >
        {() => (
          <>
            <div className="catalog-grid" data-testid="catalog">
              {items.map((p, i) => (
                <Card
                  key={p.id}
                  p={p}
                  number={i + 1}
                  seller={seller}
                  categories={catList}
                  onCategory={addCategory}
                  onChanged={(n) => {
                    changed(n);
                    if (n.type?.id !== p.type?.id) void cats.reload();
                  }}
                />
              ))}
            </div>
            {more.cursor ? (
              <div ref={end} className="stack" style={{ alignItems: 'center' }}>
                <span className="muted small">
                  {t('Showing {n} of {total}', { n: items.length, total })}
                </span>
                <button className="ghost" disabled={moreBusy} onClick={() => void loadMore()}>
                  {moreBusy ? t('Loading…') : t('Show more')}
                </button>
                {moreError ? <ErrorNote error={moreError} /> : null}
              </div>
            ) : null}
          </>
        )}
      </Loaded>
    </div>
  );
}
