'use client';
import { type FormEvent, useEffect, useState } from 'react';
import { ErrorNote, FieldError, HalalPill, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post, put } from '../../../lib/api';
import { shortDate, won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';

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
    shelfLifeDays: '',
    anchorPrice: '',
    barcode,
  });
  const act = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await act.run(() =>
      post('/market/products', {
        name: f.name,
        productCode: f.productCode || undefined,
        packQuantity: num(f.packQuantity),
        packUnit: f.packUnit || undefined,
        halalStatus: f.halalStatus,
        halalCertNo: f.halalCertNo || undefined,
        halalCertUntil: f.halalCertUntil || undefined,
        shelfLifeDays: num(f.shelfLifeDays),
        anchorPrice: num(f.anchorPrice),
        barcodes: f.barcode ? [{ barcode: f.barcode }] : [],
      }),
    );
    if (ok) onDone();
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h3>New product</h3>
      <div className="row">
        <label>
          Name
          <input value={f.name} onChange={set('name')} required />
          <FieldError fields={act.fields} name="name" />
        </label>
        <label>
          Product code
          <input value={f.productCode} onChange={set('productCode')} placeholder="SKU-1001" />
        </label>
        <label>
          Barcode
          <input value={f.barcode} onChange={set('barcode')} inputMode="numeric" />
          <FieldError fields={act.fields} name="barcodes.0.barcode" />
        </label>
      </div>
      <div className="row">
        <label>
          Pack size
          <input
            value={f.packQuantity}
            onChange={set('packQuantity')}
            inputMode="decimal"
            placeholder="5"
          />
        </label>
        <label>
          Unit
          <select value={f.packUnit} onChange={set('packUnit')}>
            <option value="">—</option>
            {['g', 'kg', 'pc', 'L', 'mL'].map((u) => (
              <option key={u}>{u}</option>
            ))}
          </select>
        </label>
        <label>
          Price (₩)
          <input value={f.anchorPrice} onChange={set('anchorPrice')} inputMode="numeric" />
          <FieldError fields={act.fields} name="anchorPrice" />
        </label>
        <label>
          Shelf life (days)
          <input value={f.shelfLifeDays} onChange={set('shelfLifeDays')} inputMode="numeric" />
        </label>
      </div>
      <div className="row">
        <label>
          Halal
          <select value={f.halalStatus} onChange={set('halalStatus')}>
            <option value="halal">Halal</option>
            <option value="not_halal">Not halal</option>
            <option value="unknown">Unknown</option>
          </select>
        </label>
        <label>
          Certificate number
          <input value={f.halalCertNo} onChange={set('halalCertNo')} />
        </label>
        <label>
          Certificate valid until
          <input type="date" value={f.halalCertUntil} onChange={set('halalCertUntil')} />
        </label>
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy}>Save product</button>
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
      empty="No price tiers yet. Add them under Price tiers."
    >
      {(d) => (
        <div className="stack">
          <table>
            <thead>
              <tr>
                <th>Tier</th>
                <th className="num">Price now</th>
                <th>Fixed price</th>
              </tr>
            </thead>
            <tbody>
              {d.items.map((t) => (
                <tr key={t.tierId}>
                  <td>
                    {t.name} <span className="muted small">−{t.discountPercent}%</span>
                  </td>
                  <td className="num">{won(t.unitPrice)}</td>
                  <td>
                    <form
                      className="row"
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const v = new FormData(e.currentTarget).get('p') as string;
                        const r = await act.run(() =>
                          put<TierPrices>(
                            `/market/products/${product.id}/tier-prices/${t.tierId}`,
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
                        defaultValue={t.fixedPrice ?? ''}
                        placeholder="Use the discount"
                        style={{ width: 140 }}
                      />
                      <button className="ghost" disabled={act.busy}>
                        Set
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
            <div className="muted small">Cert until {shortDate(p.halalCertUntil)}</div>
          ) : null}
        </td>
        <td className="num">{won(p.anchorPrice)}</td>
        <td>
          {p.hidden ? <span className="pill grey">Hidden</span> : null}{' '}
          {!p.available ? <span className="pill warn">Out of stock</span> : null}
        </td>
        <td>
          <div className="row">
            <button className="link" onClick={() => void toggle('available')} disabled={act.busy}>
              {p.available ? 'Mark unavailable' : 'Mark available'}
            </button>
            {seller ? (
              <>
                <button className="link" onClick={() => void toggle('hidden')} disabled={act.busy}>
                  {p.hidden ? 'Show' : 'Hide'}
                </button>
                <button className="link" onClick={() => setOpen(!open)}>
                  Prices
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
                <span className="small">Base price</span>
                <input
                  name="a"
                  defaultValue={p.anchorPrice ?? ''}
                  style={{ width: 140 }}
                  inputMode="numeric"
                />
                <button className="ghost">Save</button>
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
        title={seller ? 'Products' : 'My products'}
        sub={
          seller
            ? 'Your catalog. Stores see products that are not hidden, at their tier price.'
            : 'What you keep on your shelves; inventory and barcodes use these.'
        }
        actions={
          <button onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'New product'}</button>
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
        placeholder="Search by name, code or barcode"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Loaded
        state={state}
        isEmpty={(d) => !d.items.length}
        empty="No products yet. Add your first one."
      >
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Halal</th>
                  <th className="num">Price</th>
                  <th>Status</th>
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
