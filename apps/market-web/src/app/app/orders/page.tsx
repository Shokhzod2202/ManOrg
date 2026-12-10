'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post, put } from '../../../lib/api';
import { seoulDate, shortDate, won } from '../../../lib/format';
import { Correction, CorrectionsWaiting } from '../../../components/delivery-changes';
import { ChangeHistory, ChangesWaiting } from '../../../components/order-changes';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Order {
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
  version: number;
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
function Confirm({ o, onDone }: { o: Order; onDone: () => void }) {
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

/** Sent, Confirmed, Delivered: where an order is (decided 2026-12-06, store plan). */
function stage(o: Order, delivered: boolean): [string, string] {
  if (o.status === 'cancelled') return ['Cancelled', 'grey'];
  if (delivered) return ['Delivered', 'ok'];
  if (o.confirmedAt) return ['Confirmed', ''];
  return ['Sent', 'warn'];
}

export default function Orders() {
  const { org } = useSession();
  const router = useRouter();
  const store = org && org.organization.type !== 'distributor';
  // Decided 2026-12-08 (owner): a store has Invoices instead of Orders; old links land there.
  useEffect(() => {
    if (store) router.replace('/app/invoices');
  }, [store, router]);
  return org?.organization.type === 'distributor' ? <SellerOrders /> : null;
}

/** A distributor's orders from its stores, by delivery date. */
function SellerOrders() {
  const seller = true;
  const [from, setFrom] = useState(seoulDate(-7));
  const [to, setTo] = useState(seoulDate(14));
  const orders = useLoad(
    () => get<{ items: Order[] }>(`/orders?from=${from}&to=${to}`),
    [from, to],
  );
  const [delivering, setDelivering] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [bump, setBump] = useState(0);
  const changed = () => {
    setBump((n) => n + 1);
    void orders.reload();
  };

  return (
    <div className="stack">
      <PageHead
        title={t('Orders')}
        actions={
          <div className="row">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            <span>{t('to')}</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        }
      />
      <Link className="card row between" href="/app/orders/automation" data-testid="oa-open">
        <span>
          <strong>{t('Order automation')}</strong>
          <br />
          <span className="muted small">
            {t('Ask stores to order, and confirm trusted stores at once.')}
          </span>
        </span>
        <span aria-hidden>›</span>
      </Link>
      <CorrectionsWaiting key={`c${bump}`} onChanged={changed} />
      <ChangesWaiting key={`w${bump}`} seller onChanged={changed} />
      <Loaded
        state={orders}
        isEmpty={(d) => !d.items.length}
        empty={t('No orders in these dates.')}
      >
        {(d) => (
          <div className="stack">
            {d.items.map((o) => {
              const delivered = o.value?.kind === 'actual';
              const [label, tone] = stage(o, delivered);
              const open = o.status === 'placed' && !delivered;
              return (
                <section key={o.id} className="card stack" data-testid="order">
                  <div className="row between">
                    <div>
                      <b>{seller ? o.contractor.name : o.provider.name}</b>
                      <div className="muted small">
                        {t('Delivery {deliveryDate}', { deliveryDate: shortDate(o.deliveryDate) })}
                      </div>
                    </div>
                    <span className="row" style={{ gap: 6 }}>
                      {o.openChangeRequestIds?.length ? (
                        <span className="pill warn">{t('Change waiting')}</span>
                      ) : null}
                      <span className={`pill ${tone}`}>{label}</span>
                    </span>
                  </div>
                  <div className="small">
                    {o.lines.map((l) => `${l.productName} × ${l.quantity}`).join(', ')}
                  </div>
                  {o.sellerNote ? (
                    <div className="notice small">
                      <b>{seller ? t('Your note') : t('From the supplier')}:</b> {o.sellerNote}
                    </div>
                  ) : null}
                  {o.value ? (
                    <div className="row between small">
                      <span className="muted">
                        {o.value.kind === 'estimate' ? t('Estimate') : t('Delivered value')}
                      </span>
                      <b>{won(o.value.amount)}</b>
                    </div>
                  ) : null}
                  {seller && open ? (
                    <div className="row">
                      {!o.confirmedAt ? (
                        <button
                          className={confirming === o.id ? '' : 'ghost'}
                          onClick={() => setConfirming(confirming === o.id ? null : o.id)}
                        >
                          {t('Check and confirm')}
                        </button>
                      ) : null}
                      <button
                        className="ghost"
                        onClick={() => setDelivering(delivering === o.id ? null : o.id)}
                      >
                        {t('Record delivery')}
                      </button>
                    </div>
                  ) : null}
                  {seller && delivered && o.status === 'placed' ? (
                    <Correction
                      date={o.deliveryDate}
                      match={(d) => d.contractor.id === o.contractor.id}
                      onChanged={changed}
                    />
                  ) : null}
                  {confirming === o.id ? (
                    <Confirm
                      o={o}
                      onDone={() => {
                        setConfirming(null);
                        void orders.reload();
                      }}
                    />
                  ) : null}
                  {delivering === o.id ? (
                    <Deliver
                      o={o}
                      onDone={() => {
                        setDelivering(null);
                        void orders.reload();
                      }}
                    />
                  ) : null}
                </section>
              );
            })}
          </div>
        )}
      </Loaded>
      <ChangeHistory key={`h${bump}`} seller onChanged={changed} />
    </div>
  );
}
