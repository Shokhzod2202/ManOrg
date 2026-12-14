'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { patch } from '../lib/api';
import { won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

interface CorrectLine {
  id: string;
  name: string;
  unit: 'box' | 'piece';
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  unitPrice: number | null;
}

const whole = (v: string) => /^\d+$/.test(v.trim());

/**
 * Decided 2026-12-14 (owner): the store corrects a Manual supplier's invoice itself, with no
 * request to the supplier: how many came of each item, that none came, and the price. An empty
 * price goes back to the store's own price.
 */
export function OwnOrderCorrect({
  orderId,
  version,
  supplierName,
  received,
  lines,
  onDone,
  onCancel,
}: {
  orderId: string;
  version: number;
  supplierName: string;
  received: boolean;
  lines: CorrectLine[];
  onDone: () => void;
  onCancel: () => void;
}) {
  const [rows, setRows] = useState(() =>
    Object.fromEntries(
      lines.map((l) => [
        l.id,
        {
          quantity: String(l.supplierQuantity ?? l.quantity),
          none: l.outOfStock,
          price: l.unitPrice === null ? '' : String(l.unitPrice),
        },
      ]),
    ),
  );
  const act = useAction();
  const valid = lines.every((l) => {
    const r = rows[l.id]!;
    return whole(r.quantity) && (r.price.trim() === '' || whole(r.price));
  });

  async function save() {
    const ok = await act.run(() =>
      patch(
        `/market/custom-supplier-orders/${orderId}/invoice`,
        {
          lines: lines.map((l) => {
            const r = rows[l.id]!;
            return {
              id: l.id,
              quantity: Number(r.quantity),
              outOfStock: r.none,
              price: r.price.trim() === '' ? null : Number(r.price),
            };
          }),
        },
        { ifMatch: version },
      ),
    );
    if (ok) onDone();
  }

  return (
    <div className="stack no-print" data-testid="own-order-correct">
      <div className="notice small">
        {t('Your changes go on this invoice now. {name} is not asked.', { name: supplierName })}
        {received ? <div>{t('Stock you already took in stays as it is.')}</div> : null}
      </div>
      <div className="list" style={{ padding: 0 }}>
        {lines.map((l) => {
          const r = rows[l.id]!;
          const set = (v: Partial<typeof r>) => setRows({ ...rows, [l.id]: { ...r, ...v } });
          return (
            <div key={l.id} className="receive-line">
              <div className="row between" style={{ gap: 8, alignItems: 'baseline' }}>
                <b>{l.name}</b>
                <span className="muted small">
                  {t('Ordered {n}', { n: l.quantity })}
                  {' · '}
                  {l.unit === 'box' ? t('By the box') : t('By the piece')}
                </span>
              </div>
              <div className="row" style={{ gap: 10, alignItems: 'end' }}>
                <label style={{ flex: '0 0 96px' }}>
                  {l.unit === 'box' ? t('Boxes') : t('Pieces')}
                  <input
                    value={r.quantity}
                    onChange={(e) => set({ quantity: e.target.value })}
                    inputMode="numeric"
                    disabled={r.none}
                  />
                </label>
                <label style={{ flex: 1 }}>
                  {l.unit === 'box' ? t('Price a box') : t('Price a piece')}
                  <input
                    value={r.price}
                    onChange={(e) => set({ price: e.target.value })}
                    inputMode="numeric"
                    placeholder={l.price !== null ? won(l.price) : t('No price')}
                  />
                </label>
              </div>
              <label className="row" style={{ gap: 8 }}>
                <input
                  type="checkbox"
                  checked={r.none}
                  onChange={(e) => set({ none: e.target.checked })}
                />
                {t('None came')}
              </label>
            </div>
          );
        })}
      </div>
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" onClick={() => void save()} disabled={act.busy || !valid}>
          {t('Save invoice')}
        </button>
        <button type="button" className="ghost" onClick={onCancel} disabled={act.busy}>
          {t('Cancel')}
        </button>
      </div>
    </div>
  );
}
