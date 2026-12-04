'use client';
import { type FormEvent, useCallback, useState } from 'react';
import { Scanner } from '../../../components/scanner';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get, post, put } from '../../../lib/api';
import { daysUntil, shortDate } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';

interface StockRow {
  productId: string;
  name: string;
  productCode: string | null;
  onHand: number;
  nearestExpiry: string | null;
  expired: boolean;
  lots: {
    id: string;
    quantity: number;
    expiresOn: string | null;
    lotCode: string | null;
    location: { name: string };
  }[];
}
interface Expiring {
  items: {
    lotId: string;
    product: { name: string };
    location: { name: string };
    quantity: number;
    expiresOn: string;
    expired: boolean;
  }[];
}

type Mode = 'receive' | 'sale' | 'waste';

function Move({ stock, onDone }: { stock: StockRow[]; onDone: () => void }) {
  const [mode, setMode] = useState<Mode>('receive');
  const [productId, setProductId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [expiresOn, setExpiresOn] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const act = useAction();

  const onCode = useCallback(async (code: string) => {
    setNote(null);
    try {
      const hit = await get<{ unitsPerScan: number; product: { id: string; name: string } }>(
        `/market/barcodes/${encodeURIComponent(code)}`,
      );
      setProductId(hit.product.id);
      setQuantity(String(hit.unitsPerScan));
      setNote(`Found ${hit.product.name}.`);
    } catch (e) {
      setNote(
        e instanceof ApiError && e.status === 404
          ? `No product has barcode ${code}. Add it under products.`
          : 'Could not look it up.',
      );
    }
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const q = Number(quantity);
    const ok = await act.run(() =>
      mode === 'receive'
        ? post('/market/stock/receive', {
            lines: [{ productId, quantity: q, expiresOn: expiresOn || undefined }],
          })
        : post('/market/stock/out', {
            kind: mode,
            reason: reason || undefined,
            lines: [{ productId, quantity: q }],
          }),
    );
    if (ok) {
      setQuantity('1');
      setExpiresOn('');
      setReason('');
      setNote('Saved.');
      onDone();
    }
  }

  return (
    <form className="card form" onSubmit={submit}>
      <div className="choice" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {(
          [
            ['receive', 'Stock in', 'Goods arrived'],
            ['sale', 'Sold', 'Taken off the shelf'],
            ['waste', 'Thrown away', 'Expired or damaged'],
          ] as const
        ).map(([m, label, sub]) => (
          <button
            key={m}
            type="button"
            className={mode === m ? 'on' : ''}
            onClick={() => setMode(m)}
          >
            {label}
            <span>{sub}</span>
          </button>
        ))}
      </div>
      <Scanner onCode={(c) => void onCode(c)} />
      {note ? <span className="small muted">{note}</span> : null}
      <div className="row">
        <label style={{ flex: 3 }}>
          Product
          <select value={productId} onChange={(e) => setProductId(e.target.value)} required>
            <option value="">Choose…</option>
            {stock.map((p) => (
              <option key={p.productId} value={p.productId}>
                {p.name} ({p.onHand} on hand)
              </option>
            ))}
          </select>
        </label>
        <label style={{ flex: 1 }}>
          Quantity
          <input
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
            inputMode="numeric"
            required
          />
        </label>
        {mode === 'receive' ? (
          <label style={{ flex: 1.5 }}>
            Expires on
            <input type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
          </label>
        ) : (
          <label style={{ flex: 2 }}>
            Note
            <input value={reason} onChange={(e) => setReason(e.target.value)} />
          </label>
        )}
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button disabled={act.busy || !productId}>Save</button>
        <span className="muted small">Sales and waste take the soonest-expiring stock first.</span>
      </div>
    </form>
  );
}

function AlertDays() {
  const state = useLoad(() => get<{ expiryAlertDays: number[] }>('/market/stock/settings'));
  const [text, setText] = useState<string | null>(null);
  const act = useAction();
  const value = text ?? state.data?.expiryAlertDays.join(', ') ?? '';
  return (
    <form
      className="row"
      onSubmit={async (e) => {
        e.preventDefault();
        const days = value
          .split(',')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isInteger(n) && n >= 0);
        const r = await act.run(() =>
          put<{ expiryAlertDays: number[] }>('/market/stock/settings', { expiryAlertDays: days }),
        );
        if (r) {
          state.setData(r);
          setText(null);
        }
      }}
    >
      <span className="small">Alert admins this many days before expiry:</span>
      <input value={value} onChange={(e) => setText(e.target.value)} style={{ width: 120 }} />
      <button className="ghost" disabled={act.busy}>
        Save
      </button>
      <ErrorNote error={act.error} />
    </form>
  );
}

export default function Inventory() {
  const { org } = useSession();
  const [q, setQ] = useState('');
  const stock = useLoad(
    () => get<{ items: StockRow[] }>(`/market/stock?q=${encodeURIComponent(q)}`),
    [q],
  );
  const expiring = useLoad(() => get<Expiring>('/market/stock/expiring?days=14'));
  const reload = () => {
    void stock.reload();
    void expiring.reload();
  };

  return (
    <div className="stack">
      <PageHead
        title={org?.organization.type === 'distributor' ? 'Warehouse stock' : 'Inventory'}
        sub="Stock by expiry date. Products come from your product list."
      />
      <Move stock={stock.data?.items ?? []} onDone={reload} />
      <Loaded
        state={expiring}
        isEmpty={(d) => !d.items.length}
        empty="Nothing expires in the next 14 days."
      >
        {(d) => (
          <div className="card">
            <h3>Expiring in 14 days</h3>
            <table>
              <tbody>
                {d.items.map((l) => (
                  <tr key={l.lotId}>
                    <td>{l.product.name}</td>
                    <td className="muted small">{l.location.name}</td>
                    <td className="num">{l.quantity}</td>
                    <td>
                      <span className={`pill ${l.expired ? 'bad' : 'warn'}`}>
                        {l.expired
                          ? `Expired ${shortDate(l.expiresOn)}`
                          : `${daysUntil(l.expiresOn)} days · ${shortDate(l.expiresOn)}`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
      <div className="row between">
        <h2>On hand</h2>
        <AlertDays />
      </div>
      <input placeholder="Search stock" value={q} onChange={(e) => setQ(e.target.value)} />
      <Loaded
        state={stock}
        isEmpty={(d) => !d.items.length}
        empty="No products yet. Add products first, then stock them in."
      >
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">On hand</th>
                  <th>Nearest expiry</th>
                  <th>Lots</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((p) => (
                  <tr key={p.productId}>
                    <td>
                      <strong>{p.name}</strong>
                      <div className="muted small">{p.productCode}</div>
                    </td>
                    <td className="num" style={{ color: p.onHand < 0 ? 'var(--red)' : undefined }}>
                      {p.onHand}
                    </td>
                    <td>
                      {p.nearestExpiry ? (
                        <span
                          className={`pill ${p.expired ? 'bad' : daysUntil(p.nearestExpiry) <= 7 ? 'warn' : ''}`}
                        >
                          {shortDate(p.nearestExpiry)}
                        </span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                    <td className="small muted">
                      {p.lots
                        .filter((l) => l.quantity !== 0)
                        .map(
                          (l) =>
                            `${l.quantity}${l.expiresOn ? ` until ${shortDate(l.expiresOn)}` : ''}`,
                        )
                        .join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </div>
  );
}
