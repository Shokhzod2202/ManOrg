'use client';
import { useEffect, useState } from 'react';
import { SiteBrand } from './top-bar';
import { ErrorNote } from './ui';
import { ApiError, get, patch } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { LanguagePicker, t } from '../lib/i18n';
import { saveFile } from '../lib/save-file';
import { orderCsv, orderFileName, orderText } from '../lib/order-export';
import { useAction } from '../lib/use-load';

interface Line {
  id: string;
  name: string;
  barcode: string | null;
  imageUrl: string | null;
  unit: 'box' | 'piece';
  unitsPerBox: number;
  quantity: number;
  price: number | null;
  supplierQuantity: number | null;
  outOfStock: boolean;
  supplierPrice: number | null;
  finalQuantity: number;
  unitPrice: number | null;
  amount: number | null;
}
interface Order {
  store: { name: string; phone: string | null; address: string | null };
  supplierName: string;
  number: number;
  pickupOn: string;
  note: string | null;
  status: 'placed' | 'cancelled' | 'received';
  supplierNote: string | null;
  supplierUpdatedAt: string | null;
  total: number;
  unpricedLines: number;
  version: number;
  lines: Line[];
}
interface Draft {
  qty: string;
  out: boolean;
  price: string;
}

const draftOf = (l: Line): Draft => ({
  qty: String(l.supplierQuantity ?? l.quantity),
  out: l.outOfStock,
  price: l.supplierPrice === null ? '' : String(l.supplierPrice),
});
const whole = (v: string) => /^\d+$/.test(v.trim());

/**
 * Decided 2026-12-13 (owner): the order a store sends its own supplier as a link. The supplier
 * opens it without an account, sees each item with its photo and barcode, and may change how many
 * they have, mark an item out of stock and add their price. All of it is optional.
 */
export function SupplierOrderLink({ token }: { token: string }) {
  const [order, setOrder] = useState<Order | null>(null);
  const [missing, setMissing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const act = useAction();

  const show = (o: Order) => {
    setOrder(o);
    setDrafts(Object.fromEntries(o.lines.map((l) => [l.id, draftOf(l)])));
    setNote(o.supplierNote ?? '');
  };

  useEffect(() => {
    get<Order>(`/public/custom-orders/${encodeURIComponent(token)}`)
      .then(show)
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setMissing(true);
        else act.setError(e instanceof Error ? e.message : t('Something went wrong. Try again.'));
      });
    // Load once per link.
  }, [token]);

  if (missing)
    return (
      <div className="auth">
        <div className="card form" data-testid="order-link-missing">
          <SiteBrand />
          <h2>{t('This order link does not work')}</h2>
          <p className="muted">{t('Ask the store for the link again.')}</p>
        </div>
      </div>
    );
  if (!order)
    return (
      <div className="public-catalog">
        {act.error ? <ErrorNote error={act.error} /> : <div className="empty">{t('Loading…')}</div>}
      </div>
    );

  const open = order.status === 'placed';
  const set = (id: string, d: Partial<Draft>) => {
    setSaved(false);
    setDrafts((all) => ({ ...all, [id]: { ...all[id]!, ...d } }));
  };
  const bad = order.lines.some((l) => {
    const d = drafts[l.id]!;
    return (!d.out && !whole(d.qty)) || (d.price.trim() !== '' && !whole(d.price));
  });

  const save = () =>
    void act
      .run(() =>
        patch<Order>(
          `/public/custom-orders/${encodeURIComponent(token)}`,
          {
            note: note.trim() || null,
            lines: order.lines.map((l) => {
              const d = drafts[l.id]!;
              return {
                id: l.id,
                outOfStock: d.out,
                ...(d.out ? {} : { quantity: Number(d.qty) }),
                price: d.price.trim() === '' ? null : Number(d.price),
              };
            }),
          },
          { ifMatch: order.version },
        ),
      )
      .then((o) => {
        if (!o) return;
        show(o);
        setSaved(true);
      });

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(orderText(order));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopyFailed(true);
    }
  };
  const download = () =>
    void saveFile(new File([orderCsv(order)], orderFileName(order), { type: 'text/csv' }));

  return (
    <div className="public-catalog stack" data-testid="supplier-order-link">
      <div className="row between">
        <SiteBrand />
        <LanguagePicker />
      </div>
      <header className="card stack" style={{ gap: 4 }}>
        <span className="muted small">
          {t('Order #{n} for {supplier}', { n: order.number, supplier: order.supplierName })}
        </span>
        <h1 style={{ margin: 0 }}>{order.store.name}</h1>
        <span className="small muted">
          {[order.store.address, order.store.phone].filter(Boolean).join(' · ')}
        </span>
        <b>{t('Pickup {date}', { date: shortDate(order.pickupOn) })}</b>
        {order.note ? <p style={{ margin: 0 }}>{order.note}</p> : null}
        <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>
          <button
            type="button"
            className="ghost"
            data-testid="order-copy"
            onClick={() => void copy()}
          >
            {copied ? t('Copied') : t('Copy order')}
          </button>
          <button type="button" className="ghost" data-testid="order-download" onClick={download}>
            {t('Download')}
          </button>
        </div>
        {copyFailed ? (
          <span className="small muted">{t('Copy did not work here. Tap Download instead.')}</span>
        ) : null}
      </header>

      {order.status === 'cancelled' ? (
        <div className="notice error">{t('The store cancelled this order.')}</div>
      ) : order.status === 'received' ? (
        <div className="notice">{t('The store has received this order.')}</div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          {t(
            'Change how many you have, mark what is out of stock and add your prices if you like. Then tap Send to the store.',
          )}
        </p>
      )}

      <div className="stack" style={{ gap: 8 }}>
        {order.lines.map((l) => {
          const d = drafts[l.id]!;
          return (
            <div key={l.id} className="card stack" style={{ gap: 8 }}>
              <div className="row" style={{ gap: 10, alignItems: 'flex-start' }}>
                {l.imageUrl ? (
                  <img
                    src={l.imageUrl}
                    alt={l.name}
                    width={72}
                    height={72}
                    style={{ objectFit: 'cover', borderRadius: 8 }}
                  />
                ) : null}
                <div className="stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                  <strong>{l.name}</strong>
                  {l.barcode ? <span className="muted small">{l.barcode}</span> : null}
                  <span>
                    {l.unit === 'box'
                      ? t('Ordered {n} box ({pieces} pcs)', {
                          n: l.quantity,
                          pieces: l.quantity * l.unitsPerBox,
                        })
                      : t('Ordered {n} pcs', { n: l.quantity })}
                    {l.price !== null ? ` · ${won(l.price)}` : ''}
                  </span>
                </div>
              </div>
              {open ? (
                <div className="row wrap" style={{ gap: 8 }}>
                  <label className="row" style={{ gap: 6 }}>
                    <input
                      type="checkbox"
                      checked={d.out}
                      onChange={(e) => set(l.id, { out: e.target.checked })}
                    />
                    {t('Out of stock')}
                  </label>
                  {!d.out ? (
                    <label className="stack" style={{ gap: 2 }}>
                      <span className="field-label">
                        {l.unit === 'box' ? t('Boxes you have') : t('Pieces you have')}
                      </span>
                      <input
                        type="number"
                        min={0}
                        inputMode="numeric"
                        style={{ width: 96 }}
                        value={d.qty}
                        onChange={(e) => set(l.id, { qty: e.target.value })}
                      />
                    </label>
                  ) : null}
                  <label className="stack" style={{ gap: 2 }}>
                    <span className="field-label">
                      {l.unit === 'box' ? t('Your price per box') : t('Your price per piece')}
                    </span>
                    <input
                      type="number"
                      min={0}
                      inputMode="numeric"
                      style={{ width: 120 }}
                      placeholder={l.price !== null ? String(l.price) : ''}
                      value={d.price}
                      onChange={(e) => set(l.id, { price: e.target.value })}
                    />
                  </label>
                </div>
              ) : (
                <span className="small">
                  {l.outOfStock ? t('Out of stock') : t('Coming: {n}', { n: l.finalQuantity })}
                  {l.unitPrice !== null ? ` · ${won(l.unitPrice)}` : ''}
                </span>
              )}
            </div>
          );
        })}
      </div>

      <div className="card stack">
        {order.total > 0 ? (
          <div className="row between">
            <span>{t('Total')}</span>
            <b>{won(order.total)}</b>
          </div>
        ) : null}
        {open ? (
          <>
            <label className="stack">
              <span className="field-label">{t('Note to the store (optional)')}</span>
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </label>
            <ErrorNote error={act.error} />
            {saved ? <div className="notice">{t('Sent. The store sees your changes.')}</div> : null}
            <button disabled={act.busy || bad} onClick={save}>
              {t('Send to the store')}
            </button>
          </>
        ) : order.supplierNote ? (
          <p style={{ margin: 0 }}>{order.supplierNote}</p>
        ) : null}
      </div>
    </div>
  );
}
