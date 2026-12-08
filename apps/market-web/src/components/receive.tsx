'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { useAction, useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';

export interface Delivery {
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
export function Receive({ d, onDone }: { d: Delivery; onDone: () => void }) {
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
            <th>{t('Delivered')}</th>
            <th>{t('Your product')}</th>
            <th className="num">{t('Quantity')}</th>
            <th>{t('Expires on')}</th>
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
                    <option value="">{t('Same as last time')}</option>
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
          {t('Add to stock')}
        </button>
      </div>
    </div>
  );
}
