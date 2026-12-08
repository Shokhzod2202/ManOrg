'use client';
import { useState } from 'react';
import { Correction, DeliveryOf, PendingCorrection } from './delivery-changes';
import { Icon } from './icons';
import { type Delivery, Receive } from './receive';
import { ErrorNote, Loaded } from './ui';
import { get, post } from '../lib/api';
import { count, seoulDate, shortDate, won } from '../lib/format';
import { useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { getLocale, t } from '../lib/i18n';

export interface Party {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
}

/** One delivery as the store is billed for it (F-001: delivered quantities, prices fixed then). */
export interface Invoice {
  id: string;
  deliveryDate: string;
  status: string;
  totalValue: number;
  paidValue: number;
  remainingValue: number;
  lines: {
    productName: string;
    deliveredQuantity: number;
    unitPrice: number | null;
    lineValue: number | null;
  }[];
  supplier: Party;
}

/** A short, stable reference to quote on the phone or in a transfer note. */
export function invoiceNumber(i: Pick<Invoice, 'id' | 'deliveryDate'>): string {
  return `INV-${i.deliveryDate.replaceAll('-', '')}-${i.id.slice(0, 4).toUpperCase()}`;
}

function payState(i: Invoice): [string, string] {
  if (i.status === 'change_requested') return [t('Correction asked'), 'warn'];
  // Decided 2026-12-07: the supplier asks this store to approve each delivery.
  if (i.status === 'completed') return [t('To approve'), 'warn'];
  if (i.totalValue > 0 && i.remainingValue <= 0) return ['Paid', 'ok'];
  if (i.paidValue > 0) return [t('Part paid'), 'warn'];
  if (i.totalValue === 0) return [t('No charge'), 'grey'];
  return ['Unpaid', 'bad'];
}

/**
 * Decided 2026-12-07 (owner): the store's order history is its invoices, one per delivery, from
 * each supplier it buys from (a store asks finance per supplier). Newest first.
 */
export function useInvoices(suppliers: Party[] | null, days: number) {
  const key = (suppliers ?? []).map((s) => s.id).join(',');
  return useLoad(async (): Promise<Invoice[]> => {
    if (!suppliers) return [];
    const from = seoulDate(-days);
    // A delivery completed before its day is billed already, so look a month ahead too.
    const to = seoulDate(31);
    const lists = await Promise.all(
      suppliers.map(async (s) => {
        const r = await get<{ items: Omit<Invoice, 'supplier'>[] }>(
          `/finance/deliveries?provider_id=${s.id}&from=${from}&to=${to}`,
        );
        return r.items.map((i) => ({ ...i, supplier: s }));
      }),
    );
    return lists
      .flat()
      .sort((a, b) => b.deliveryDate.localeCompare(a.deliveryDate) || a.id.localeCompare(b.id));
  }, [key, days]);
}

/**
 * Saves a file. On a phone the share sheet offers "Save to Files" (a home-screen app on iPhone
 * cannot download); elsewhere the browser downloads it.
 */
async function saveFile(file: File) {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name });
      return;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      // Not allowed here (no tap to share from): fall back to a plain download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** The printed-looking invoice for one delivery. */
export function InvoiceView({
  i,
  storeName,
  onReceived,
}: {
  i: Invoice;
  storeName: string;
  onReceived?: () => void;
}) {
  const [receiving, setReceiving] = useState(false);
  const { org } = useSession();
  const approving = useAction();
  const canApprove = i.status === 'completed' && org?.role === 'admin';
  const [state, tone] = payState(i);
  const pieces = i.lines.reduce((n, l) => n + l.deliveredQuantity, 0);

  const downloading = useAction();

  // Decided 2026-12-08 (owner): the invoice downloads as an A4 PDF made by the server.
  function download() {
    void downloading.run(async () => {
      const name = `${invoiceNumber(i)}.pdf`;
      const pdf = await get<Blob>(
        `/finance/deliveries/${i.id}/invoice.pdf?provider_id=${i.supplier.id}&lang=${getLocale()}`,
        { blob: true },
      );
      await saveFile(new File([pdf], name, { type: 'application/pdf' }));
    });
  }

  return (
    <div className="invoice" data-testid="invoice">
      <div className="inv-head">
        <div>
          <div className="inv-title">{t('Invoice')}</div>
          <div className="muted small">{invoiceNumber(i)}</div>
        </div>
        <span className={`pill ${tone}`}>{state}</span>
      </div>
      <div className="inv-parties">
        <div>
          <div className="inv-label">{t('From')}</div>
          <b>{i.supplier.name}</b>
          {i.supplier.address ? <div className="small">{i.supplier.address}</div> : null}
          {i.supplier.phone ? <div className="small">{i.supplier.phone}</div> : null}
        </div>
        <div>
          <div className="inv-label">{t('Bill to')}</div>
          <b>{storeName}</b>
        </div>
        <div>
          <div className="inv-label">{t('Delivered')}</div>
          <b>{shortDate(i.deliveryDate)}</b>
          <div className="small muted">
            {count(i.lines.length, 'item')} · {count(pieces, 'piece')}
          </div>
        </div>
      </div>
      <table className="inv-table">
        <thead>
          <tr>
            <th>{t('Item')}</th>
            <th className="num">{t('Qty')}</th>
            <th className="num">{t('Unit price')}</th>
            <th className="num">{t('Amount')}</th>
          </tr>
        </thead>
        <tbody>
          {i.lines.map((l, n) => (
            <tr key={`${l.productName}-${n}`}>
              <td>{l.productName}</td>
              <td className="num">{l.deliveredQuantity}</td>
              <td className="num">{won(l.unitPrice)}</td>
              <td className="num">{won(l.lineValue)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="inv-totals">
        <div className="row between">
          <span>{t('Total')}</span>
          <b>{won(i.totalValue)}</b>
        </div>
        <div className="row between muted">
          <span>{t('Paid (confirmed)')}</span>
          <span>{won(i.paidValue)}</span>
        </div>
        <div className="row between inv-due">
          <span>{t('Balance due')}</span>
          <b>{won(Math.max(0, i.remainingValue))}</b>
        </div>
      </div>
      {i.status === 'change_requested' ? (
        <div className="stack no-print">
          <p className="notice small" style={{ margin: 0 }}>
            {t(
              'A correction was asked for this delivery. The amounts may change once it is settled.',
            )}
          </p>
          <DeliveryOf date={i.deliveryDate} match={(d) => d.id === i.id}>
            {(d, reload) => (
              <PendingCorrection
                d={d}
                onDone={() => {
                  reload();
                  onReceived?.();
                }}
              />
            )}
          </DeliveryOf>
        </div>
      ) : null}
      {i.status === 'completed' || i.status === 'confirmed' ? (
        <Correction date={i.deliveryDate} match={(d) => d.id === i.id} onChanged={onReceived} />
      ) : null}
      {canApprove ? (
        <div className="notice stack no-print" data-testid="invoice-approve">
          <span>
            {t('{name} asks you to approve this delivery. Check what came, then approve it.', {
              name: i.supplier.name,
            })}
          </span>
          <button
            type="button"
            disabled={approving.busy}
            onClick={async () => {
              const ok = await approving.run(() => post(`/deliveries/${i.id}/confirm`));
              if (ok !== undefined) onReceived?.();
            }}
          >
            {t('Approve delivery')}
          </button>
          <ErrorNote error={approving.error} />
        </div>
      ) : null}
      <p className="muted small inv-foot">
        {t(
          'Charged for the quantities actually delivered, at the prices on the delivery day. Payments count once {name} confirms them.',
          { name: i.supplier.name },
        )}
      </p>
      <div className="row wrap no-print">
        <button
          type="button"
          className="ghost"
          disabled={downloading.busy}
          onClick={download}
          data-testid="invoice-pdf"
        >
          <Icon name="download" size={18} />
          {downloading.busy ? t('Preparing…') : t('Download PDF')}
        </button>
        {onReceived ? (
          <button
            type="button"
            className="ghost"
            aria-expanded={receiving}
            onClick={() => setReceiving(!receiving)}
          >
            {t('Take into stock')}
          </button>
        ) : null}
      </div>
      <ErrorNote error={downloading.error} />
      {receiving && onReceived ? (
        <TakeIntoStock
          i={i}
          onDone={() => {
            setReceiving(false);
            onReceived();
          }}
        />
      ) : null}
    </div>
  );
}

/** Loads the delivery's own lines (with product ids) to take it into stock. */
function TakeIntoStock({ i, onDone }: { i: Invoice; onDone: () => void }) {
  const d = useLoad(
    () => get<{ items: Delivery[] }>(`/deliveries?from=${i.deliveryDate}&to=${i.deliveryDate}`),
    [i.id],
  );
  return (
    <Loaded state={d}>
      {(r) => {
        const found = r.items.find((x) => x.id === i.id);
        return found ? (
          <Receive d={found} onDone={onDone} />
        ) : (
          <div className="empty">{t('This delivery cannot be taken into stock here.')}</div>
        );
      }}
    </Loaded>
  );
}

/** Invoices as a short list; a tap opens the full invoice in place. */
export function InvoiceList({
  state,
  storeName,
  showSupplier,
  empty = t('No deliveries billed in these dates.'),
  onChanged,
}: {
  state: ReturnType<typeof useInvoices>;
  storeName: string;
  showSupplier: boolean;
  empty?: string;
  /** After a delivery changed here (approved, corrected, taken into stock). */
  onChanged?: () => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Loaded state={state} isEmpty={(d) => !d.length} empty={empty}>
      {(items) => (
        <div className="list" data-testid="invoices">
          {items.map((i) => {
            const [label, tone] = payState(i);
            const on = open === i.id;
            return (
              <div key={i.id} className="inv-item">
                <button
                  type="button"
                  className="list-row as-button"
                  aria-expanded={on}
                  data-testid="invoice-row"
                  onClick={() => setOpen(on ? null : i.id)}
                >
                  <span className="ico">
                    <Icon name="receipt" />
                  </span>
                  <span className="grow">
                    <b>{showSupplier ? i.supplier.name : shortDate(i.deliveryDate)}</b>
                    <span className="muted small">
                      {showSupplier ? `${shortDate(i.deliveryDate)} · ` : ''}
                      {invoiceNumber(i)} · {count(i.lines.length, 'item')}
                    </span>
                  </span>
                  <span className="inv-amount">
                    <b>{won(i.totalValue)}</b>
                    <span className={`pill ${tone}`}>{label}</span>
                  </span>
                  <Icon name={on ? 'down' : 'right'} size={18} />
                </button>
                {on ? (
                  <InvoiceView
                    i={i}
                    storeName={storeName}
                    onReceived={() => {
                      void state.reload();
                      onChanged?.();
                    }}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </Loaded>
  );
}
