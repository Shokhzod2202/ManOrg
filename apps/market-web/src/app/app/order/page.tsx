'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { ErrorNote, HalalPill, Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { useAction, useLoad } from '../../../lib/use-load';

interface Supplier {
  status: string;
  organization: { id: string; name: string };
}
interface Item {
  id: string;
  name: string;
  productCode: string | null;
  packQuantity: number | null;
  packUnit: string | null;
  halalStatus: string;
  available: boolean;
  anchorPrice: number | null;
  yourPrice: number | null;
}

function OrderForm() {
  const params = useSearchParams();
  const router = useRouter();
  const suppliers = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const approved = (suppliers.data?.items ?? []).filter((s) => s.status === 'approved');
  const [chosen, setChosen] = useState(params.get('supplier') ?? '');
  const supplierId = chosen || approved[0]?.organization.id || '';
  const [q, setQ] = useState('');
  const catalog = useLoad(
    () =>
      supplierId
        ? get<{ items: Item[] }>(
            `/market/suppliers/${supplierId}/catalog?q=${encodeURIComponent(q)}`,
          )
        : Promise.resolve({ items: [] as Item[] }),
    [supplierId, q],
  );
  const [qty, setQty] = useState<Record<string, number>>({});
  const [date, setDate] = useState(seoulDate(1));
  const act = useAction();

  const lines = Object.entries(qty).filter(([, n]) => n > 0);
  const total = useMemo(() => {
    const byId = new Map((catalog.data?.items ?? []).map((i) => [i.id, i]));
    return lines.reduce((s, [id, n]) => s + (byId.get(id)?.yourPrice ?? 0) * n, 0);
  }, [lines, catalog.data]);

  async function place() {
    const ok = await act.run(() =>
      post('/orders', {
        providerId: supplierId,
        deliveryDate: date,
        lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (ok) router.push('/app/orders');
  }

  return (
    <div className="stack">
      <PageHead
        title="Place an order"
        sub="Prices are the ones your supplier gave you. You pay for what is actually delivered."
      />
      <Loaded
        state={suppliers}
        isEmpty={() => !approved.length}
        empty="No approved suppliers yet. Ask one under Suppliers."
      >
        {() => (
          <>
            <div className="card row">
              <label style={{ flex: 2 }}>
                Supplier
                <select
                  value={supplierId}
                  onChange={(e) => {
                    setChosen(e.target.value);
                    setQty({});
                  }}
                >
                  {approved.map((s) => (
                    <option key={s.organization.id} value={s.organization.id}>
                      {s.organization.name}
                    </option>
                  ))}
                </select>
              </label>
              <label style={{ flex: 1 }}>
                Delivery date
                <input
                  type="date"
                  value={date}
                  min={seoulDate()}
                  onChange={(e) => setDate(e.target.value)}
                />
              </label>
              <label style={{ flex: 2 }}>
                Search
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Name, code or barcode"
                />
              </label>
            </div>
            <Loaded
              state={catalog}
              isEmpty={(d) => !d.items.length}
              empty="This supplier has no products to show."
            >
              {(d) => (
                <div className="card">
                  <table>
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th>Halal</th>
                        <th className="num">Your price</th>
                        <th className="num">Quantity</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.items.map((i) => (
                        <tr key={i.id} style={{ opacity: i.available ? 1 : 0.5 }}>
                          <td>
                            <strong>{i.name}</strong>
                            <div className="muted small">
                              {[
                                i.productCode,
                                i.packQuantity ? `${i.packQuantity} ${i.packUnit ?? ''}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                              {!i.available ? ' · out of stock' : ''}
                            </div>
                          </td>
                          <td>
                            <HalalPill status={i.halalStatus} />
                          </td>
                          <td className="num">
                            {won(i.yourPrice)}
                            {i.anchorPrice && i.yourPrice && i.yourPrice < i.anchorPrice ? (
                              <div
                                className="muted small"
                                style={{ textDecoration: 'line-through' }}
                              >
                                {won(i.anchorPrice)}
                              </div>
                            ) : null}
                          </td>
                          <td className="num">
                            <input
                              type="number"
                              min={0}
                              disabled={!i.available}
                              value={qty[i.id] ?? ''}
                              onChange={(e) =>
                                setQty({
                                  ...qty,
                                  [i.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                                })
                              }
                              style={{ width: 90, textAlign: 'right' }}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Loaded>
            <div className="card row between">
              <div>
                <strong>{lines.length} products</strong>
                <div className="muted small">Estimated {won(total)}</div>
              </div>
              <button disabled={!lines.length || act.busy} onClick={() => void place()}>
                {act.busy ? 'Placing…' : 'Place order'}
              </button>
            </div>
            <ErrorNote error={act.error} />
          </>
        )}
      </Loaded>
    </div>
  );
}

export default function OrderPage() {
  return (
    <Suspense>
      <OrderForm />
    </Suspense>
  );
}
