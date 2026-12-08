'use client';
import { useState } from 'react';
import { ErrorNote, Loaded } from './ui';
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
interface Preview {
  received: boolean;
  canCreate: boolean;
  lines: {
    supplierProductId: string;
    productName: string;
    deliveredQuantity: number;
    barcodes: string[];
    match: { id: string; name: string; by: 'barcode' | 'remembered' } | null;
  }[];
}

/** "new": add the supplier's product as a new item of this store. */
const NEW = 'new';

/**
 * A store takes a completed delivery into stock (M3). Decided 2026-12-09 (owner): each delivered
 * product goes to the store's item with the same barcode, found by the server; otherwise to the
 * item matched last time, or one chosen here (remembered). An admin can add it as a new item,
 * with the supplier's name, pack and barcodes. Every choice is shown and can be changed.
 */
export function Receive({ d, onDone }: { d: Delivery; onDone: () => void }) {
  const preview = useLoad(() => get<Preview>(`/market/stock/receive-delivery/${d.id}`), [d.id]);
  return (
    <Loaded state={preview}>
      {(p) =>
        p.received ? (
          <div className="notice">{t('This delivery is already in stock.')}</div>
        ) : (
          <ReceiveForm d={d} p={p} onDone={onDone} />
        )
      }
    </Loaded>
  );
}

function ReceiveForm({ d, p, onDone }: { d: Delivery; p: Preview; onDone: () => void }) {
  const own = useLoad(() => get<{ items: OwnProduct[] }>('/market/products?limit=100'));
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      p.lines.map((l) => [
        l.supplierProductId,
        {
          productId: l.match?.id ?? (p.canCreate ? NEW : ''),
          quantity: String(l.deliveredQuantity),
          expiresOn: '',
        },
      ]),
    ),
  );
  const act = useAction();
  const created = p.lines.filter((l) => rows[l.supplierProductId]?.productId === NEW).length;
  const missing = p.lines.filter((l) => !rows[l.supplierProductId]?.productId).length;

  async function save() {
    const ok = await act.run(() =>
      post(`/market/stock/receive-delivery/${d.id}`, {
        lines: p.lines.map((l) => {
          const r = rows[l.supplierProductId]!;
          const keep = r.productId === l.match?.id;
          return {
            supplierProductId: l.supplierProductId,
            ...(r.productId === NEW
              ? { create: true }
              : r.productId && !keep
                ? { productId: r.productId }
                : {}),
            quantity: Number(r.quantity),
            expiresOn: r.expiresOn || undefined,
          };
        }),
      }),
    );
    if (ok) onDone();
  }

  return (
    <div className="stack" style={{ marginTop: '0.6rem' }} data-testid="receive">
      <div className="list" style={{ padding: 0 }}>
        {p.lines.map((l) => {
          const r = rows[l.supplierProductId]!;
          const set = (k: keyof typeof r, v: string) =>
            setRows({ ...rows, [l.supplierProductId]: { ...r, [k]: v } });
          const options = [...(own.data?.items ?? [])];
          if (l.match && !options.some((o) => o.id === l.match!.id)) options.unshift(l.match);
          return (
            <div key={l.supplierProductId} className="receive-line">
              <div className="row between" style={{ gap: 8, alignItems: 'baseline' }}>
                <b>{l.productName}</b>
                {r.productId && r.productId === l.match?.id ? (
                  <span className={`pill ${l.match.by === 'barcode' ? 'ok' : 'grey'}`}>
                    {l.match.by === 'barcode' ? t('Same barcode') : t('Matched before')}
                  </span>
                ) : r.productId === NEW ? (
                  <span className="pill">{t('New item')}</span>
                ) : !l.barcodes.length ? (
                  <span className="pill bad">{t('No barcode')}</span>
                ) : null}
              </div>
              {l.barcodes.length ? (
                <span className="muted small">{l.barcodes.join(' · ')}</span>
              ) : null}
              <label>
                {t('Your item')}
                <select
                  value={r.productId}
                  onChange={(e) => set('productId', e.target.value)}
                  data-testid={`receive-item-${l.productName}`}
                >
                  {p.canCreate ? (
                    <option value={NEW}>{t('Add as a new item')}</option>
                  ) : (
                    <option value="">{t('Choose your item')}</option>
                  )}
                  {options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row" style={{ gap: 10 }}>
                <label style={{ flex: '0 0 110px' }}>
                  {t('Quantity')}
                  <input
                    value={r.quantity}
                    onChange={(e) => set('quantity', e.target.value)}
                    inputMode="numeric"
                  />
                </label>
                <label style={{ flex: 1 }}>
                  {t('Expires on')}
                  <input
                    type="date"
                    value={r.expiresOn}
                    onChange={(e) => set('expiresOn', e.target.value)}
                  />
                </label>
              </div>
            </div>
          );
        })}
      </div>
      {created ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t(
            created === 1
              ? '1 new item will be added to your items, with the supplier’s name and barcodes.'
              : '{n} new items will be added to your items, with the supplier’s name and barcodes.',
            { n: created },
          )}
        </p>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <button onClick={() => void save()} disabled={act.busy || missing > 0}>
          {t('Add to stock')}
        </button>
        {missing ? (
          <span className="muted small">{t('Choose your item for {n} more.', { n: missing })}</span>
        ) : null}
      </div>
    </div>
  );
}
