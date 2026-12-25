'use client';
import Link from 'next/link';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { AiPrompt } from '../../../components/ai-prompt';
import { PRODUCTS_PROMPT } from '../../../lib/ai-prompts';
import { ErrorNote, FieldError, Loaded } from '../../../components/ui';
import { get, patch, post, put } from '../../../lib/api';
import { count, seoulDate, won } from '../../../lib/format';
import { DateField } from '../../../components/date-field';
import { ProductCard } from '../../../components/product-card';
import { BulkPictures } from '../../../components/bulk-pictures';
import { ShareCatalog } from '../../../components/share-catalog';
import { Switch } from '../../../components/settings-sections';
import { runsStore, useSession } from '../../../lib/session';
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
  moreImageKeys: string[];
  moreImageUrls: string[];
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

/** A picture on the product: its storage key and a link to show it. */
interface Pic {
  key: string;
  url: string;
}
const MAX_PICTURES = 8;

/**
 * Decided 2026-12-08 (owner): optional pictures, chosen from the phone (camera or gallery),
 * uploaded at once and shown before saving. Decided 2026-12-10 (owner): up to 8; the first is
 * the one the catalog shows ("Main"), the others are seen when the picture is opened.
 */
function PicturesField({ pics, onChange }: { pics: Pic[]; onChange: (next: Pic[]) => void }) {
  const act = useAction();
  async function pick(files: FileList | null) {
    if (!files?.length) return;
    const added: Pic[] = [];
    for (const file of Array.from(files).slice(0, MAX_PICTURES - pics.length)) {
      const form = new FormData();
      form.set('file', file);
      const r = await act.run(() =>
        post<{ imageKey: string; imageUrl: string }>('/market/product-images', form),
      );
      if (!r) break;
      added.push({ key: r.imageKey, url: r.imageUrl });
    }
    if (added.length) onChange([...pics, ...added]);
  }
  return (
    <div className="stack" style={{ gap: 6 }} data-testid="picture">
      <span className="field-label">{t('Pictures')}</span>
      <div className="pe-pics">
        {pics.map((p, i) => (
          <div key={p.key} className={`pe-pic${i === 0 ? ' main' : ''}`}>
            <img src={p.url} alt="" />
            {i === 0 ? (
              <span className="pe-pic-tag">{t('Main')}</span>
            ) : (
              <button
                type="button"
                className="pe-pic-main"
                onClick={() => onChange([p, ...pics.filter((x) => x.key !== p.key)])}
              >
                {t('Make main')}
              </button>
            )}
            <button
              type="button"
              className="pe-pic-x"
              aria-label={t('Remove picture')}
              onClick={() => onChange(pics.filter((x) => x.key !== p.key))}
            >
              ✕
            </button>
          </div>
        ))}
        {pics.length < MAX_PICTURES ? (
          <label className="pe-pic pe-pic-add">
            <span aria-hidden>＋</span>
            <span className="small">{act.busy ? t('Uploading…') : t('Add picture')}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={(e) => {
                void pick(e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        ) : null}
      </div>
      <span className="muted small">
        {t('Optional. Up to 8 pictures of 5 MB each; the main one shows in the catalog.')}
      </span>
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

const BARCODE_HINT = mark(
  'Optional, but advised: deliveries between suppliers and stores are matched by barcode.',
);

/**
 * New product, or editing one. Decided 2026-12-10 (owner): one clean form, in this order:
 * pictures, name, price, product code, barcode, expiry date, halal (certificate folded away),
 * then category, pack and box, and whether stores see it. One barcode per product, saved with
 * the form.
 */
function ProductForm({
  product,
  seller,
  onDone,
  onCancel,
  barcode = '',
  categories,
  onCategory,
  category = '',
}: {
  product?: Product;
  seller: boolean;
  onDone: (p: Product) => void;
  onCancel?: () => void;
  barcode?: string;
  categories: Category[];
  /** A category was made here; the page adds it to its list. */
  onCategory: (c: Category) => void;
  /** The category a new product starts in (the one being looked at). */
  category?: string;
}) {
  const [typeId, setTypeId] = useState(product ? (product.type?.id ?? '') : category);
  const firstBarcode = product?.barcodes[0]?.barcode ?? '';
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
    anchorPrice: product?.anchorPrice != null ? String(product.anchorPrice) : '',
    barcode: product ? firstBarcode : barcode,
    hidden: product?.hidden ?? false,
    available: product?.available ?? true,
  });
  const [pics, setPics] = useState<Pic[]>(() => {
    if (!product) return [];
    return [
      ...(product.imageKey && product.imageUrl
        ? [{ key: product.imageKey, url: product.imageUrl }]
        : []),
      ...product.moreImageKeys.map((key, i) => ({ key, url: product.moreImageUrls[i] ?? '' })),
    ];
  });
  const act = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const expiryPast =
    !!f.expiryDate && f.expiryDate < seoulDate() && f.expiryDate !== product?.expiryDate;
  const scale = parseScaleBarcode(f.barcode);
  const otherBarcodes = product?.barcodes.slice(1) ?? [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (expiryPast) return;
    const code = f.barcode.trim() ? barcodeToSave(f.barcode) : null;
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
      imageKey: pics[0]?.key ?? null,
      moreImageKeys: pics.slice(1).map((p) => p.key),
      typeId: typeId || null,
      available: f.available,
      ...(seller ? { hidden: f.hidden } : {}),
    };
    const price = num(f.anchorPrice);
    const saved = await act.run(async () => {
      if (!product)
        return post<Product>('/market/products', {
          ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)),
          anchorPrice: price,
          barcodes: code ? [{ barcode: code }] : [],
        });
      // The barcode is sent only when it changed, so a product's older extra barcodes are not
      // removed by saving something else.
      const changedCode = code !== (firstBarcode || null);
      let next = await patch<Product>(
        `/market/products/${product.id}`,
        { ...fields, ...(changedCode ? { barcode: code } : {}) },
        { ifMatch: product.version },
      );
      if (price !== undefined && price !== product.anchorPrice)
        next = await put<Product>(`/market/products/${product.id}/anchor-price`, {
          unitPrice: price,
        });
      return next;
    });
    if (saved) onDone(saved);
  }

  return (
    <form className="form product-form" onSubmit={submit} data-testid="product-form">
      <PicturesField pics={pics} onChange={setPics} />
      <label>
        {t('Name')}
        <input value={f.name} onChange={set('name')} required />
        <FieldError fields={act.fields} name="name" />
      </label>
      <label>
        {t('Price (₩)')}
        <input
          value={f.anchorPrice}
          onChange={set('anchorPrice')}
          inputMode="numeric"
          data-testid="price-input"
        />
        <FieldError fields={act.fields} name="anchorPrice" />
        <FieldError fields={act.fields} name="unitPrice" />
      </label>
      <label>
        {t('Product code')}
        <input value={f.productCode} onChange={set('productCode')} placeholder={t('SKU-1001')} />
        <FieldError fields={act.fields} name="productCode" />
      </label>
      <label>
        {t('Barcode')}
        <input
          value={f.barcode}
          onChange={set('barcode')}
          inputMode="numeric"
          data-testid="barcode-input"
        />
        {scale ? (
          <span className="muted small" data-testid="scale-hint">
            {t('Scale label: saves the item code {code}.', { code: scale.itemCode })}
          </span>
        ) : (
          <span className="muted small">{t(BARCODE_HINT)}</span>
        )}
        {otherBarcodes.length ? (
          <span className="muted small">
            {t('Also has {codes}. A new barcode here replaces them all.', {
              codes: otherBarcodes.map((b) => b.barcode).join(', '),
            })}
          </span>
        ) : null}
        <FieldError fields={act.fields} name="barcode" />
        <FieldError fields={act.fields} name="barcodes.0.barcode" />
      </label>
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
      <label>
        {t('Halal')}
        <select value={f.halalStatus} onChange={set('halalStatus')}>
          <option value="halal">{t('Halal')}</option>
          <option value="not_halal">{t('Not halal')}</option>
          <option value="unknown">{t('Unknown')}</option>
        </select>
      </label>
      <details className="pe-fold" data-testid="halal-cert">
        <summary>
          {t('Halal certificate')}
          <span className="muted small">
            {f.halalCertNo
              ? ` · ${f.halalCertNo}${f.halalCertUntil ? ` · ${f.halalCertUntil}` : ''}`
              : ` · ${t('none')}`}
          </span>
        </summary>
        <div className="stack">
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
      </details>
      <CategoryField
        value={typeId}
        categories={categories}
        onChange={setTypeId}
        onCreated={onCategory}
      />
      {/* Decided 2026-12-10 (owner): pack size and unit on one line. */}
      <div className="pe-pair">
        <label>
          {t('Pack size')}
          <input
            value={f.packQuantity}
            onChange={set('packQuantity')}
            inputMode="decimal"
            placeholder="350"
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
      </div>
      <div className="pe-pair">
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
          <FieldError fields={act.fields} name="sellUnit" />
        </label>
      </div>
      {f.caseQuantity.trim() === '' ? (
        <span className="muted small">{t('Enter the items in one box to sell by the box.')}</span>
      ) : null}
      <div className="pe-switches">
        <Switch
          label={t('Available to order')}
          checked={f.available}
          onChange={(on) => setF({ ...f, available: on })}
        />
        {seller ? (
          <Switch
            label={t('Shown to stores')}
            checked={!f.hidden}
            onChange={(on) => setF({ ...f, hidden: !on })}
          />
        ) : null}
      </div>
      <ErrorNote error={act.error} />
      <div className="row pe-actions">
        <button disabled={act.busy || expiryPast}>
          {act.busy ? t('Saving…') : product ? t('Save changes') : t('Save product')}
        </button>
        {onCancel ? (
          <button type="button" className="ghost" onClick={onCancel}>
            {t('Cancel')}
          </button>
        ) : null}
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
      <div className="product-panel muted small">
        {t('Set the price first: enter it above and save.')}
      </div>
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

/**
 * Decided 2026-12-10 (owner): a product card has one button, Edit. Edit opens the editor in the
 * card's place (full width) and Close brings the card back. Everything else lives inside the
 * editor: the details form (with availability and whether stores see it), and, for a
 * distributor, the sale and the prices by tier, each folded under its own heading.
 */
function Card({
  p,
  seller,
  onChanged,
  number,
  categories,
  onCategory,
  pick,
}: {
  p: Product;
  seller: boolean;
  onChanged: (p: Product) => void;
  number: number;
  categories: Category[];
  onCategory: (c: Category) => void;
  /** Select mode: the card is a round select field instead of an Edit button. */
  pick?: { on: boolean; toggle: () => void };
}) {
  const [editing, setEditing] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const price = p.sale ? p.sale.salePrice : p.anchorPrice;
  // Decided 2026-12-11 (owner): only opening or closing the editor brings the card into view.
  // Scrolling on first render made every card do it, so the page opened at the last product.
  const opened = useRef(false);
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      return;
    }
    box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [editing]);
  const close = () => setEditing(false);

  // Decided 2026-12-16 (owner): in select mode a tap anywhere on the card, or on its round
  // select field, selects it; the editor and picture viewer wait until select mode ends.
  if (pick)
    return (
      <div className={`pick-card${pick.on ? ' on' : ''}`} style={{ minWidth: 0 }}>
        <ProductCard
          p={p}
          price={price}
          was={p.sale ? p.anchorPrice : null}
          testId={`product-${p.name}`}
          number={number}
          warn={p.barcodes.length ? undefined : t('No barcode')}
          actionsInTags
        />
        <button
          type="button"
          className="pick-hit"
          role="checkbox"
          aria-checked={pick.on}
          aria-label={t('Select {name}', { name: p.name })}
          onClick={pick.toggle}
          data-testid={`pick-${p.name}`}
        >
          <span className="pick-dot" aria-hidden="true">
            {pick.on ? '✓' : ''}
          </span>
        </button>
      </div>
    );

  if (!editing)
    return (
      <div ref={box} style={{ minWidth: 0 }}>
        <ProductCard
          p={p}
          price={price}
          was={p.sale ? p.anchorPrice : null}
          testId={`product-${p.name}`}
          number={number}
          warn={p.barcodes.length ? undefined : t('No barcode')}
          actionsInTags
        >
          <button className="link" onClick={() => setEditing(true)} data-testid="edit-product">
            {t('Edit')}
          </button>
        </ProductCard>
      </div>
    );

  return (
    <div ref={box} className="card product-editor" data-testid={`editing-${p.name}`}>
      <div className="row between pe-head">
        <h3>
          <span className="muted">{number}.</span> {p.name}
        </h3>
        <button
          type="button"
          className="ghost pe-close"
          onClick={close}
          aria-label={t('Close')}
          data-testid="close-editor"
        >
          ✕ {t('Close')}
        </button>
      </div>
      <ProductForm
        product={p}
        seller={seller}
        categories={categories}
        onCategory={onCategory}
        onCancel={close}
        onDone={(n) => {
          onChanged(n);
          close();
        }}
      />
      {seller ? (
        <>
          <details className="pe-fold pe-section" data-testid="sale-section">
            <summary>
              {t('Sale')}
              <span className="muted small">
                {p.sale ? ` · ${won(p.sale.salePrice)}` : ` · ${t('not on sale')}`}
              </span>
            </summary>
            <SalePanel p={p} onChanged={onChanged} />
          </details>
          <details className="pe-fold pe-section" data-testid="tier-section">
            <summary>{t('Prices by tier')}</summary>
            <TierPriceEditor product={p} />
          </details>
        </>
      ) : null}
    </div>
  );
}

type Keep<T extends string> = '' | T;

/**
 * Decided 2026-12-16 (owner): select products, then set halal status, category, available to
 * order and shown to stores on all of them at once. "Keep" leaves a field as each product has it.
 */
function BulkBar({
  ids,
  seller,
  categories,
  shown,
  allPicked,
  onAll,
  onClear,
  onDone,
}: {
  ids: string[];
  seller: boolean;
  categories: Category[];
  /** How many products the list shows now, and whether all of them are selected. */
  shown: number;
  allPicked: boolean;
  onAll: () => void;
  onClear: () => void;
  onDone: (changed: number) => void;
}) {
  const [halal, setHalal] = useState<Keep<'halal' | 'not_halal' | 'unknown'>>('');
  const [cat, setCat] = useState('');
  const [available, setAvailable] = useState<Keep<'yes' | 'no'>>('');
  const [visible, setVisible] = useState<Keep<'yes' | 'no'>>('');
  const act = useAction();
  const changes = {
    ...(halal ? { halalStatus: halal } : {}),
    ...(cat ? { typeId: cat === 'none' ? null : cat } : {}),
    ...(available ? { available: available === 'yes' } : {}),
    ...(seller && visible ? { hidden: visible === 'no' } : {}),
  };
  const ready = ids.length > 0 && Object.keys(changes).length > 0;
  async function apply() {
    const r = await act.run(() =>
      post<{ selected: number; updated: number; unchanged: number }>(
        '/market/products/bulk-update',
        { ids, changes },
      ),
    );
    if (!r) return;
    setHalal('');
    setCat('');
    setAvailable('');
    setVisible('');
    onDone(r.updated);
  }
  return (
    <div className="bulk-bar card" role="region" aria-label={t('Change selected products')}>
      <div className="row between bulk-bar-head">
        <b data-testid="bulk-count">
          {ids.length === 1
            ? t('1 product selected')
            : t('{n} products selected', { n: ids.length })}
        </b>
        <span className="row">
          {!allPicked ? (
            <button type="button" className="link" onClick={onAll} data-testid="bulk-all">
              {t('Select all {n} shown', { n: shown })}
            </button>
          ) : null}
          {ids.length ? (
            <button type="button" className="link" onClick={onClear}>
              {t('Clear')}
            </button>
          ) : null}
        </span>
      </div>
      <div className="bulk-fields">
        <label>
          {t('Halal status')}
          <select
            value={halal}
            onChange={(e) => setHalal(e.target.value as typeof halal)}
            data-testid="bulk-halal"
          >
            <option value="">{t('Keep as is')}</option>
            <option value="halal">{t('Halal')}</option>
            <option value="not_halal">{t('Not halal')}</option>
            <option value="unknown">{t('Halal unknown')}</option>
          </select>
        </label>
        <label>
          {t('Category')}
          <select value={cat} onChange={(e) => setCat(e.target.value)} data-testid="bulk-category">
            <option value="">{t('Keep as is')}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">{t('No category')}</option>
          </select>
        </label>
        <label>
          {t('Available to order')}
          <select
            value={available}
            onChange={(e) => setAvailable(e.target.value as typeof available)}
            data-testid="bulk-available"
          >
            <option value="">{t('Keep as is')}</option>
            <option value="yes">{t('Yes')}</option>
            <option value="no">{t('No')}</option>
          </select>
        </label>
        {seller ? (
          <label>
            {t('Shown to stores')}
            <select
              value={visible}
              onChange={(e) => setVisible(e.target.value as typeof visible)}
              data-testid="bulk-shown"
            >
              <option value="">{t('Keep as is')}</option>
              <option value="yes">{t('Yes')}</option>
              <option value="no">{t('No')}</option>
            </select>
          </label>
        ) : null}
      </div>
      <ErrorNote error={act.error} />
      <button
        type="button"
        disabled={!ready || act.busy}
        onClick={() => void apply()}
        data-testid="bulk-apply"
      >
        {act.busy
          ? t('Saving…')
          : ids.length === 1
            ? t('Change 1 product')
            : t('Change {n} products', { n: ids.length })}
      </button>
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
  const admin = runsStore(org);
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [cat, setCat] = useState('');
  const [halal, setHalal] = useState('');
  const [status, setStatus] = useState<Status>('');
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  const [pictures, setPictures] = useState(false);
  /** Decided 2026-12-16 (owner): select mode, for changing many products at once. */
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [bulkDone, setBulkDone] = useState<number | null>(null);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked([]);
  };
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
      {/* Decided 2026-12-11 (owner): the page is "Catalog & Products", like its menu item, and
          its tools take one short row, so the products get the height. */}
      <div className="catalog-head">
        <h1>{seller ? t('Catalog & Products') : t('My products')}</h1>
        {admin ? (
          <button className="small-btn" onClick={() => setAdding(!adding)}>
            {adding ? t('Close') : `+ ${t('New product')}`}
          </button>
        ) : null}
      </div>
      {admin ? (
        <div className="chip-row" role="toolbar" aria-label={t('Catalog tools')}>
          <button
            className={`chip${managing ? ' on' : ''}`}
            aria-pressed={managing}
            onClick={() => setManaging(!managing)}
          >
            {t('Categories')}
          </button>
          <button
            className={`chip${selecting ? ' on' : ''}`}
            aria-pressed={selecting}
            onClick={() => {
              setBulkDone(null);
              if (selecting) stopSelecting();
              else setSelecting(true);
            }}
            data-testid="select-open"
          >
            {selecting ? t('Done selecting') : t('Select products')}
          </button>
          <button
            className={`chip${pictures ? ' on' : ''}`}
            aria-pressed={pictures}
            onClick={() => setPictures(!pictures)}
            data-testid="bulk-open"
          >
            {t('Pictures')}
          </button>
          {seller ? (
            <button
              className={`chip${sharing ? ' on' : ''}`}
              aria-pressed={sharing}
              onClick={() => setSharing(!sharing)}
              data-testid="share-catalog-open"
            >
              {t('Share catalog')}
            </button>
          ) : null}
          {seller ? (
            <Link className="chip" href="/app/promotions">
              {t('Promotions')}
            </Link>
          ) : null}
        </div>
      ) : null}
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
        <div className="card product-editor" data-testid="new-product">
          <h3 className="pe-head">{t('New product')}</h3>
          <ProductForm
            barcode={scanned}
            seller={seller}
            categories={catList}
            onCategory={addCategory}
            category={cat === 'none' ? '' : cat}
            onCancel={() => setAdding(false)}
            onDone={() => {
              setAdding(false);
              void state.reload();
              void cats.reload();
            }}
          />
        </div>
      ) : null}
      {cats.data?.noBarcode && status !== 'no_barcode' ? (
        <div className="notice warn compact row between" data-testid="no-barcode-notice">
          <span>
            <strong>
              {t(
                cats.data.noBarcode === 1
                  ? '1 product has no barcode.'
                  : '{n} products have no barcode.',
                { n: cats.data.noBarcode },
              )}
            </strong>
            <small>
              {seller
                ? t('Stores match your deliveries to their own items by barcode.')
                : t('Deliveries are matched to your items by barcode.')}
            </small>
          </span>
          <button type="button" className="small-btn ghost" onClick={() => setStatus('no_barcode')}>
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
      {selecting ? (
        <span className="muted small" data-testid="select-hint">
          {t('Tap the round field on each product to select it.')}
        </span>
      ) : null}
      {bulkDone !== null ? (
        <div className="notice ok compact" role="status" data-testid="bulk-done">
          {bulkDone === 0
            ? t('Nothing to change: the selected products already had these.')
            : bulkDone === 1
              ? t('Changed 1 product.')
              : t('Changed {n} products.', { n: bulkDone })}
        </div>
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
                  pick={
                    selecting
                      ? {
                          on: picked.includes(p.id),
                          toggle: () =>
                            setPicked((now) =>
                              now.includes(p.id) ? now.filter((x) => x !== p.id) : [...now, p.id],
                            ),
                        }
                      : undefined
                  }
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
      {selecting && admin ? (
        <BulkBar
          ids={picked}
          seller={seller}
          categories={catList}
          shown={items.length}
          allPicked={items.every((p) => picked.includes(p.id))}
          onAll={() => setPicked((now) => [...new Set([...now, ...items.map((p) => p.id)])])}
          onClear={() => setPicked([])}
          onDone={(n) => {
            setBulkDone(n);
            setPicked([]);
            void state.reload();
            void cats.reload();
          }}
        />
      ) : null}
    </div>
  );
}
