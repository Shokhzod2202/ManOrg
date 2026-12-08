'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { ErrorNote, FieldError, HalalPill, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post, put } from '../../../lib/api';
import { daysUntil, seoulDate, shortDate, won } from '../../../lib/format';
import { DateField } from '../../../components/date-field';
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
  shelfLifeDays: number | null;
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

function NewProduct({ onDone, barcode = '' }: { onDone: () => void; barcode?: string }) {
  const [f, setF] = useState({
    name: '',
    productCode: '',
    packQuantity: '',
    packUnit: '',
    halalStatus: 'halal',
    halalCertNo: '',
    halalCertUntil: '',
    expiresOn: '',
    anchorPrice: '',
    barcode,
  });
  const act = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  /**
   * Decided 2026-12-08 (owner): the form asks for an expiry date with a calendar; the product
   * keeps it as shelf life, the days from today (no database change).
   */
  const lifeDays = f.expiresOn ? daysUntil(f.expiresOn) : null;
  const lifeBad = lifeDays !== null && (lifeDays < 1 || lifeDays > 3650);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (lifeBad) return;
    const ok = await act.run(() =>
      post('/market/products', {
        name: f.name,
        productCode: f.productCode || undefined,
        packQuantity: num(f.packQuantity),
        packUnit: f.packUnit || undefined,
        halalStatus: f.halalStatus,
        halalCertNo: f.halalCertNo || undefined,
        halalCertUntil: f.halalCertUntil || undefined,
        shelfLifeDays: lifeDays ?? undefined,
        anchorPrice: num(f.anchorPrice),
        barcodes: f.barcode ? [{ barcode: f.barcode }] : [],
      }),
    );
    if (ok) onDone();
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>{t('New product')}</h3>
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
        <label>
          {t('Barcode')}
          <input value={f.barcode} onChange={set('barcode')} inputMode="numeric" />
          <FieldError fields={act.fields} name="barcodes.0.barcode" />
        </label>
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
          {t('Price (₩)')}
          <input value={f.anchorPrice} onChange={set('anchorPrice')} inputMode="numeric" />
          <FieldError fields={act.fields} name="anchorPrice" />
        </label>
        <label>
          {t('Expiry date')}
          <DateField
            label={t('Expiry date')}
            value={f.expiresOn}
            min={seoulDate(1)}
            max={seoulDate(3650)}
            onChange={(v) => setF({ ...f, expiresOn: v })}
          />
          {lifeDays && !lifeBad ? (
            <span className="muted small">
              {lifeDays === 1
                ? t('Keeps {n} day from today', { n: 1 })
                : t('Keeps {n} days from today', { n: lifeDays })}
            </span>
          ) : null}
          {lifeBad ? <span className="field-error">{t('Pick a day after today.')}</span> : null}
          <FieldError fields={act.fields} name="shelfLifeDays" />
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
        <button disabled={act.busy}>{t('Save product')}</button>
      </div>
    </form>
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

function Row({
  p,
  seller,
  onChanged,
}: {
  p: Product;
  seller: boolean;
  onChanged: (p: Product) => void;
}) {
  const [open, setOpen] = useState(false);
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
  return (
    <>
      <tr>
        <td>
          <strong>{p.name}</strong>
          <div className="muted small">
            {[
              p.productCode,
              p.packQuantity ? `${p.packQuantity} ${p.packUnit ?? ''}` : null,
              p.barcodes.map((b) => b.barcode).join(', '),
            ]
              .filter(Boolean)
              .join(' · ')}
          </div>
        </td>
        <td>
          <HalalPill status={p.halalStatus} />
          {p.halalCertUntil ? (
            <div className="muted small">
              {t('Cert until {halalCertUntil}', { halalCertUntil: shortDate(p.halalCertUntil) })}
            </div>
          ) : null}
        </td>
        <td className="num">{won(p.anchorPrice)}</td>
        <td>
          {p.hidden ? <span className="pill grey">{t('Hidden')}</span> : null}{' '}
          {!p.available ? <span className="pill warn">{t('Out of stock')}</span> : null}
        </td>
        <td>
          <div className="row">
            <button className="link" onClick={() => void toggle('available')} disabled={act.busy}>
              {p.available ? t('Mark unavailable') : t('Mark available')}
            </button>
            {seller ? (
              <>
                <button className="link" onClick={() => void toggle('hidden')} disabled={act.busy}>
                  {p.hidden ? t('Show') : t('Hide')}
                </button>
                <button className="link" onClick={() => setOpen(!open)}>
                  {t('Prices')}
                </button>
              </>
            ) : null}
          </div>
          <ErrorNote error={act.error} />
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={5}>
            <div className="row" style={{ marginBottom: '0.6rem' }}>
              <form
                className="row"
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
            </div>
            <TierPriceEditor product={p} />
          </td>
        </tr>
      ) : null}
    </>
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
        <NewProduct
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
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty={t('No products yet. Add your first one.')}
      >
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>{t('Product')}</th>
                  <th>{t('Halal')}</th>
                  <th className="num">{t('Price')}</th>
                  <th>{t('Status')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.items.map((p) => (
                  <Row
                    key={p.id}
                    p={p}
                    seller={seller}
                    onChanged={(n) =>
                      state.setData({ items: d.items.map((x) => (x.id === n.id ? n : x)) })
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </div>
  );
}
