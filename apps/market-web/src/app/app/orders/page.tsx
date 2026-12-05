'use client';
import { Fragment, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { seoulDate, shortDate, won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';

interface Order {
  id: string;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  value?: { kind: 'estimate' | 'actual'; amount: number } | null;
}
interface Delivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: { productId: string; productName: string; deliveredQuantity: number }[];
  totalValue?: number | null;
}
interface OwnProduct {
  id: string;
  name: string;
}

/** A store takes a completed delivery into stock; the product match is remembered (M3). */
function Receive({ d, onDone }: { d: Delivery; onDone: () => void }) {
  const own = useLoad(() => get<{ items: OwnProduct[] }>('/market/products?limit=100'));
  const [rows, setRows] = useState(
    Object.fromEntries(
      d.lines.map((l) => [
        l.productId,
        { productId: '', quantity: String(l.deliveredQuantity), expiresOn: '' },
      ]),
    ),
  );
  const act = useAction();
  async function save() {
    const ok = await act.run(() =>
      post(`/market/stock/receive-delivery/${d.id}`, {
        lines: d.lines.map((l) => {
          const r = rows[l.productId]!;
          return {
            supplierProductId: l.productId,
            productId: r.productId || undefined,
            quantity: Number(r.quantity),
            expiresOn: r.expiresOn || undefined,
          };
        }),
      }),
    );
    if (ok) onDone();
  }
  return (
    <div className="stack" style={{ marginTop: '0.6rem' }}>
      <table>
        <thead>
          <tr>
            <th>Delivered</th>
            <th>Your product</th>
            <th className="num">Quantity</th>
            <th>Expires on</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l) => {
            const r = rows[l.productId]!;
            const set = (k: keyof typeof r, v: string) =>
              setRows({ ...rows, [l.productId]: { ...r, [k]: v } });
            return (
              <tr key={l.productId}>
                <td>{l.productName}</td>
                <td>
                  <select value={r.productId} onChange={(e) => set('productId', e.target.value)}>
                    <option value="">Same as last time</option>
                    {(own.data?.items ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="num">
                  <input
                    value={r.quantity}
                    onChange={(e) => set('quantity', e.target.value)}
                    style={{ width: 80 }}
                  />
                </td>
                <td>
                  <input
                    type="date"
                    value={r.expiresOn}
                    onChange={(e) => set('expiresOn', e.target.value)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ErrorNote error={act.error} />
      <div className="row">
        <button onClick={() => void save()} disabled={act.busy}>
          Add to stock
        </button>
      </div>
    </div>
  );
}

/** A distributor records delivered quantities and completes the delivery (DEL-1, store M3). */
function Deliver({ o, onDone }: { o: Order; onDone: () => void }) {
  const [qty, setQty] = useState(
    Object.fromEntries(o.lines.map((l) => [l.productId, String(l.quantity)])),
  );
  const act = useAction();
  async function save() {
    const ok = await act.run(async () => {
      const d = await put<Delivery>(`/deliveries/${o.contractor.id}/${o.deliveryDate}`, {
        lines: o.lines.map((l) => ({
          productId: l.productId,
          deliveredQuantity: Number(qty[l.productId] ?? 0),
        })),
      });
      return post(`/deliveries/${d.id}/complete`);
    });
    if (ok !== undefined) onDone();
  }
  return (
    <div className="stack">
      <table>
        <tbody>
          {o.lines.map((l) => (
            <tr key={l.productId}>
              <td>{l.productName}</td>
              <td className="muted small">ordered {l.quantity}</td>
              <td className="num">
                <input
                  value={qty[l.productId] ?? ''}
                  onChange={(e) => setQty({ ...qty, [l.productId]: e.target.value })}
                  style={{ width: 90 }}
                  aria-label={`Delivered ${l.productName}`}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ErrorNote error={act.error} />
      <div className="row">
        <button onClick={() => void save()} disabled={act.busy}>
          Save and complete delivery
        </button>
      </div>
    </div>
  );
}

export default function Orders() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const [from, setFrom] = useState(seoulDate(-7));
  const [to, setTo] = useState(seoulDate(14));
  const orders = useLoad(
    () => get<{ items: Order[] }>(`/orders?from=${from}&to=${to}`),
    [from, to],
  );
  const deliveries = useLoad(
    () =>
      seller
        ? Promise.resolve({ items: [] as Delivery[] })
        : get<{ items: Delivery[] }>(`/deliveries?from=${from}&to=${to}`),
    [from, to, seller],
  );
  const [receiving, setReceiving] = useState<string | null>(null);
  const [delivering, setDelivering] = useState<string | null>(null);

  return (
    <div className="stack">
      <PageHead
        title="Orders"
        sub={
          seller
            ? 'Orders from your stores, by delivery date.'
            : 'Your orders to suppliers, by delivery date.'
        }
        actions={
          <div className="row">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span>to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        }
      />
      {seller ? (
        <p className="muted small">
          Record what you delivered: stores pay for delivered quantities, and completing a delivery
          takes the stock out of your warehouse.
        </p>
      ) : null}
      <Loaded state={orders} isEmpty={(d) => !d.items.length} empty="No orders in these dates.">
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Delivery</th>
                  <th>{seller ? 'Store' : 'Supplier'}</th>
                  <th>Products</th>
                  <th className="num">Value</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((o) => (
                  <Fragment key={o.id}>
                    <tr>
                      <td>{shortDate(o.deliveryDate)}</td>
                      <td>{seller ? o.contractor.name : o.provider.name}</td>
                      <td className="small">
                        {o.lines.map((l) => `${l.productName} × ${l.quantity}`).join(', ')}
                      </td>
                      <td className="num">
                        {o.value ? (
                          <>
                            {won(o.value.amount)}
                            <div className="muted small">
                              {o.value.kind === 'estimate' ? 'estimate' : 'delivered'}
                            </div>
                          </>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td>
                        <span className={`pill ${o.status === 'cancelled' ? 'grey' : ''}`}>
                          {o.status}
                        </span>
                        {seller && o.status === 'placed' && o.value?.kind !== 'actual' ? (
                          <div>
                            <button
                              className="link"
                              onClick={() => setDelivering(delivering === o.id ? null : o.id)}
                            >
                              Record delivery
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                    {delivering === o.id ? (
                      <tr>
                        <td colSpan={5}>
                          <Deliver
                            o={o}
                            onDone={() => {
                              setDelivering(null);
                              void orders.reload();
                            }}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
      {!seller ? (
        <>
          <h2>Deliveries</h2>
          <Loaded
            state={deliveries}
            isEmpty={(d) => !d.items.some((x) => x.id)}
            empty="No deliveries recorded in these dates."
          >
            {(d) => (
              <div className="stack">
                {d.items
                  .filter((x) => x.id)
                  .map((x) => (
                    <div key={x.id} className="card">
                      <div className="row between">
                        <div>
                          <strong>{x.provider.name}</strong> · {shortDate(x.deliveryDate)}
                          <div className="muted small">
                            {x.lines
                              .map((l) => `${l.productName} × ${l.deliveredQuantity}`)
                              .join(', ')}
                          </div>
                        </div>
                        <div className="row">
                          <span className="pill">{x.status.replace('_', ' ')}</span>
                          {x.totalValue ? <strong>{won(x.totalValue)}</strong> : null}
                          {x.status === 'completed' || x.status === 'confirmed' ? (
                            <button
                              className="ghost"
                              onClick={() => setReceiving(receiving === x.id ? null : x.id)}
                            >
                              Take into stock
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {receiving === x.id ? (
                        <Receive
                          d={x}
                          onDone={() => {
                            setReceiving(null);
                            void deliveries.reload();
                          }}
                        />
                      ) : null}
                    </div>
                  ))}
              </div>
            )}
          </Loaded>
        </>
      ) : null}
    </div>
  );
}
