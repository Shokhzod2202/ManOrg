'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { post, put } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

export interface Order {
  id: string;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: 'placed' | 'cancelled';
  lines: { productId: string; productName: string; quantity: number }[];
  value?: { kind: 'estimate' | 'actual'; amount: number } | null;
  confirmedAt?: string | null;
  sellerNote?: string | null;
  openChangeRequestIds?: string[];
  approxTime?: { start: string; end: string } | null;
  processingAt?: string | null;
  expectedTime?: string | null;
  driver?: { id: string; name: string } | null;
  loader?: { id: string; name: string } | null;
  delivery?: { id: string; status: string } | null;
  version: number;
}
export interface Delivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: { productId: string; productName: string; deliveredQuantity: number }[];
  totalValue?: number | null;
}

/** A distributor records delivered quantities and completes the delivery (DEL-1, store M3). */
export function Deliver({ o, onDone }: { o: Order; onDone: () => void }) {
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
              <td className="muted small">{t('ordered {quantity}', { quantity: l.quantity })}</td>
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
          {t('Save and complete delivery')}
        </button>
      </div>
    </div>
  );
}

/**
 * Decided 2026-12-06 (store plan): the distributor checks an order against stock, lowers a
 * quantity with a reason if short, and confirms. The store sees the note.
 */
export function Confirm({ o, onDone }: { o: Order; onDone: () => void }) {
  const [qty, setQty] = useState(
    Object.fromEntries(o.lines.map((l) => [l.productId, String(l.quantity)])),
  );
  const [note, setNote] = useState('');
  const act = useAction();
  const changed = o.lines.some((l) => Number(qty[l.productId]) !== l.quantity);
  async function save() {
    const ok = await act.run(async () => {
      if (changed)
        await put(
          `/orders/${o.id}/lines`,
          {
            lines: o.lines
              .map((l) => ({ productId: l.productId, quantity: Number(qty[l.productId] ?? 0) }))
              .filter((l) => l.quantity > 0),
          },
          { ifMatch: o.version },
        );
      return post(`/orders/${o.id}/confirm`, note.trim() ? { note: note.trim() } : {});
    });
    if (ok !== undefined) onDone();
  }
  return (
    <div className="stack" data-testid="confirm-order">
      <div className="list" style={{ padding: 0 }}>
        {o.lines.map((l) => (
          <div key={l.productId} className="list-row">
            <span className="grow">
              <b>{l.productName}</b>
              <span className="muted small">{t('{quantity} asked', { quantity: l.quantity })}</span>
            </span>
            <input
              type="number"
              min={0}
              inputMode="numeric"
              aria-label={`Confirmed ${l.productName}`}
              value={qty[l.productId] ?? ''}
              onChange={(e) => setQty({ ...qty, [l.productId]: e.target.value })}
              style={{ width: 80, textAlign: 'center' }}
            />
          </div>
        ))}
      </div>
      {changed ? (
        <label>
          {t('Reason for the store')}
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('e.g. lamb short this week')}
            required
          />
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      <button onClick={() => void save()} disabled={act.busy || (changed && !note.trim())}>
        {t('Confirm order')}
      </button>
    </div>
  );
}

/** Deliveries in these states are done by the distributor (F-001 rule 1). */
const DONE = ['completed', 'confirmed', 'change_requested'];
export const delivered = (o: Order) => !!o.delivery && DONE.includes(o.delivery.status);

/** Sent, Confirmed, Delivered: where an order is (decided 2026-12-06, store plan). */
export function stage(o: Order): [string, string] {
  if (o.status === 'cancelled') return [t('Cancelled'), 'grey'];
  if (delivered(o)) return [t('Delivered'), 'ok'];
  if (o.confirmedAt) return [t('Confirmed'), ''];
  return o.processingAt ? [t('Processing'), 'warn'] : [t('New'), 'warn'];
}
