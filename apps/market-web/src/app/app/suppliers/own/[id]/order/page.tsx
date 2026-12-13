'use client';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../../../components/ui';
import { get, patch, post } from '../../../../../../lib/api';
import { seoulDate, won } from '../../../../../../lib/format';
import { t } from '../../../../../../lib/i18n';
import { useAction, useLoad } from '../../../../../../lib/use-load';

interface Item {
  id: string;
  name: string;
  barcode: string | null;
  imageUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  price: number | null;
  archived: boolean;
}
interface Supplier {
  id: string;
  name: string;
  archived: boolean;
  items: Item[];
}
interface OrderSummary {
  id: string;
  status: 'placed' | 'cancelled' | 'received';
}
interface OrderDetail {
  id: string;
  number: number;
  pickupOn: string;
  note: string | null;
  status: 'placed' | 'cancelled' | 'received';
  version: number;
  lines: { itemId: string; quantity: number }[];
}

export default function OrderFromOwnSupplier() {
  return (
    <Suspense>
      <OrderForm />
    </Suspense>
  );
}

/**
 * Decided 2026-12-13 (owner): ordering from one of the store's own suppliers, like from a
 * distributor: a quantity for each item on its list and a pickup day. "Repeat last order" fills in
 * the quantities of the newest order that was not cancelled. With ?edit= it changes a placed order.
 */
function OrderForm() {
  const { id } = useParams<{ id: string }>();
  const editId = useSearchParams().get('edit');
  const router = useRouter();
  const supplier = useLoad(() => get<Supplier>(`/market/custom-suppliers/${id}`), [id]);
  const act = useAction();
  const [qty, setQty] = useState<Record<string, string>>({});
  const [pickupOn, setPickupOn] = useState(seoulDate(1));
  const [note, setNote] = useState('');
  const [editing, setEditing] = useState<OrderDetail | null>(null);
  const [repeatNote, setRepeatNote] = useState<string | null>(null);

  const fill = (o: OrderDetail) =>
    setQty(Object.fromEntries(o.lines.map((l) => [l.itemId, String(l.quantity)])));

  useEffect(() => {
    if (!editId) return;
    void act.run(async () => {
      const o = await get<OrderDetail>(`/market/custom-supplier-orders/${editId}`);
      setEditing(o);
      fill(o);
      setPickupOn(o.pickupOn);
      setNote(o.note ?? '');
    });
    // Load the order being changed once.
  }, [editId]);

  const repeat = () =>
    void act.run(async () => {
      const list = await get<{ items: OrderSummary[] }>(`/market/custom-suppliers/${id}/orders`);
      const last = list.items.find((o) => o.status !== 'cancelled');
      if (!last) {
        setRepeatNote(t('No earlier order to repeat.'));
        return;
      }
      const o = await get<OrderDetail>(`/market/custom-supplier-orders/${last.id}`);
      fill(o);
      setRepeatNote(t('Filled in from order #{n}.', { n: o.number }));
    });

  const items = (supplier.data?.items ?? []).filter((i) => !i.archived);
  const lines = items
    .map((i) => ({ itemId: i.id, quantity: Number(qty[i.id] ?? '') }))
    .filter((l) => Number.isInteger(l.quantity) && l.quantity > 0);
  const total = items.reduce((sum, i) => {
    const q = Number(qty[i.id] ?? '');
    return sum + (i.price !== null && q > 0 ? i.price * q : 0);
  }, 0);

  const submit = () =>
    void act
      .run(() =>
        editing
          ? patch<{ id: string }>(
              `/market/custom-supplier-orders/${editing.id}`,
              { pickupOn, note: note.trim() || null, lines },
              { ifMatch: editing.version },
            )
          : post<{ id: string }>(`/market/custom-suppliers/${id}/orders`, {
              pickupOn,
              note: note.trim() || null,
              lines,
            }),
      )
      .then((o) => {
        if (o) router.push(`/app/suppliers/own/${id}/orders/${o.id}`);
      });

  return (
    <div className="stack">
      <PageHead
        title={
          editing
            ? t('Change order #{n}', { n: editing.number })
            : (supplier.data?.name ?? t('New order'))
        }
      />
      <ErrorNote error={act.error} />
      <Loaded
        state={supplier}
        isEmpty={() => !items.length}
        empty={t('No items yet. Scan or search for an item you already sell.')}
      >
        {() => (
          <>
            {!editing ? (
              <div className="row">
                <button className="ghost" disabled={act.busy} onClick={repeat}>
                  {t('Repeat last order')}
                </button>
                {repeatNote ? <span className="muted small">{repeatNote}</span> : null}
              </div>
            ) : null}
            <div className="stack" style={{ gap: 6 }}>
              {items.map((i) => (
                <div key={i.id} className="card row" style={{ gap: 10 }}>
                  {i.imageUrl ? (
                    <img
                      src={i.imageUrl}
                      alt={i.name}
                      width={56}
                      height={56}
                      style={{ objectFit: 'cover', borderRadius: 8 }}
                    />
                  ) : null}
                  <div className="stack" style={{ gap: 2, flex: 1 }}>
                    <strong>{i.name}</strong>
                    <span className="muted small">
                      {[
                        i.unit === 'box'
                          ? t('Box of {n}', { n: i.unitsPerBox })
                          : t('By the piece'),
                        i.price !== null ? won(i.price) : null,
                        i.barcode,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    aria-label={t('Quantity of {name}', { name: i.name })}
                    style={{ width: 72 }}
                    value={qty[i.id] ?? ''}
                    onChange={(e) => setQty((q) => ({ ...q, [i.id]: e.target.value }))}
                  />
                </div>
              ))}
            </div>
            <div className="card stack">
              <label className="stack">
                <span className="field-label">{t('Pickup day')}</span>
                <input
                  type="date"
                  min={seoulDate()}
                  value={pickupOn}
                  onChange={(e) => setPickupOn(e.target.value)}
                />
              </label>
              <label className="stack">
                <span className="field-label">{t('Note (optional)')}</span>
                <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
              </label>
              {total > 0 ? (
                <div className="row between">
                  <span>{t('Total of priced items')}</span>
                  <b>{won(total)}</b>
                </div>
              ) : null}
              <button
                disabled={act.busy || supplier.data?.archived || !lines.length || !pickupOn}
                onClick={submit}
              >
                {editing ? t('Save changes') : t('Place order')}
              </button>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
