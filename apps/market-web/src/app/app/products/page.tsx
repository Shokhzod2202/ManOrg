'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post, put } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { DateField } from '../../../components/date-field';
import { ProductCard } from '../../../components/product-card';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

export interface Product {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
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
  version: number;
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

/** New product, or editing one (name, code, barcode, pack, price, expiry, halal, picture). */
function ProductForm({
  product,
  onDone,
  barcode = '',
}: {
  product?: Product;
  onDone: (p: Product) => void;
  barcode?: string;
}) {
  const [f, setF] = useState({
    name: product?.name ?? '',
    productCode: product?.productCode ?? '',
    packQuantity: product?.packQuantity != null ? String(product.packQuantity) : '',
    packUnit: product?.packUnit ?? '',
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
      halalStatus: f.halalStatus,
      halalCertNo: orNull(f.halalCertNo),
      halalCertUntil: orNull(f.halalCertUntil),
      expiryDate: orNull(f.expiryDate),
      imageKey: picture.imageKey,
    };
    const saved = await act.run(() =>
      product
        ? patch<Product>(`/market/products/${product.id}`, fields, { ifMatch: product.version })
        : post<Product>('/market/products', {
            ...Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)),
            anchorPrice: num(f.anchorPrice),
            barcodes: f.barcode ? [{ barcode: f.barcode }] : [],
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
        <label>
          {t('Product code')}
          <input value={f.productCode} onChange={set('productCode')} placeholder={t('SKU-1001')} />
        </label>
        {product ? null : (
          <label>
            {t('Barcode')}
            <input value={f.barcode} onChange={set('barcode')} inputMode="numeric" />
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

function Card({
  p,
  seller,
  onChanged,
}: {
  p: Product;
  seller: boolean;
  onChanged: (p: Product) => void;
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
            <ProductForm
              product={p}
              onDone={(n) => {
                onChanged(n);
                setPanel(null);
              }}
            />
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

export default function Products() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const [adding, setAdding] = useState(false);
  // From the Scan tab (an unknown barcode): open New product with that barcode filled in.
  const [scanned, setScanned] = useState('');
  useEffect(() => {
    const code = new URLSearchParams(window.location.search).get('barcode')?.trim();
    if (code) {
      setScanned(code);
      setAdding(true);
    }
  }, []);
  const state = useLoad(
    () => get<{ items: Product[] }>(`/market/products?limit=100&q=${encodeURIComponent(query)}`),
    [query],
  );
  const onSale = state.data?.items.filter((p) => p.sale).length ?? 0;

  return (
    <div className="stack">
      <PageHead
        title={seller ? t('Products') : t('My products')}
        sub={
          seller
            ? t('Your catalog. Stores see products that are not hidden, at their tier price.')
            : t('What you keep on your shelves; inventory and barcodes use these.')
        }
        actions={
          <button onClick={() => setAdding(!adding)}>
            {adding ? t('Close') : t('New product')}
          </button>
        }
      />
      {adding ? (
        <ProductForm
          barcode={scanned}
          onDone={() => {
            setAdding(false);
            void state.reload();
          }}
        />
      ) : null}
      <input
        placeholder={t('Search by name, code or barcode')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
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
        empty={t('No products yet. Add your first one.')}
      >
        {(d) => (
          <div className="catalog-grid" data-testid="catalog">
            {d.items.map((p) => (
              <Card
                key={p.id}
                p={p}
                seller={seller}
                onChanged={(n) =>
                  state.setData({ items: d.items.map((x) => (x.id === n.id ? n : x)) })
                }
              />
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
