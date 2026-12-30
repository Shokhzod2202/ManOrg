'use client';
import { type FormEvent, useRef, useState } from 'react';
import { ConfirmDialog } from './confirm-dialog';
import { Icon } from './icons';
import { ErrorNote, FieldError } from './ui';
import { patch, post } from '../lib/api';
import { seoulDate, shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

export interface TaxInvoice {
  id: string;
  supplierKind: 'manual' | 'connected';
  supplierId: string;
  issuedOn: string;
  supplyAmount: number;
  vat: number;
  total: number;
  approvalNumber: string | null;
  note: string | null;
  removed: boolean;
  fileUrl: string | null;
  version: number;
}
interface Totals {
  paid: number;
  invoiced: number;
  supplyAmount: number;
  vat: number;
  /** Paid minus invoiced: more than 0 is paid but not invoiced yet. */
  difference: number;
}
export interface SupplierTax extends Totals {
  kind: 'manual' | 'connected';
  supplierId: string;
  name: string;
  invoices: TaxInvoice[];
}
export interface Comparison {
  from: string;
  to: string;
  totals: Totals;
  items: SupplierTax[];
}

/** One supplier: what was paid, what was invoiced, and what is still missing. */
export function SupplierTaxRow({ s, onDone }: { s: SupplierTax; onDone: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <details className="card" data-testid="tax-supplier">
      <summary className="row" style={{ cursor: 'pointer', flexWrap: 'nowrap' }}>
        <b style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{s.name}</b>
        {s.difference > 0 ? (
          <span className="pill warn">
            {t('{amount} not invoiced', { amount: won(s.difference) })}
          </span>
        ) : s.difference < 0 ? (
          <span className="pill grey">
            {t('{amount} more invoiced', { amount: won(-s.difference) })}
          </span>
        ) : (
          <span className="pill ok">{t('Matches')}</span>
        )}
        <Icon name="down" size={18} />
      </summary>
      <p className="muted small">
        {t('Paid {paid}, tax invoices {invoiced}', {
          paid: won(s.paid),
          invoiced: won(s.invoiced),
        })}
      </p>
      {s.invoices.length ? (
        <div className="stack" style={{ gap: 0 }}>
          {s.invoices.map((i) =>
            editing === i.id ? (
              <div key={i.id} className="tax-line">
                <TaxInvoiceForm
                  invoice={i}
                  suppliers={[]}
                  onDone={() => {
                    setEditing(null);
                    onDone();
                  }}
                  onCancel={() => setEditing(null)}
                />
              </div>
            ) : (
              <InvoiceLine key={i.id} i={i} onEdit={() => setEditing(i.id)} onDone={onDone} />
            ),
          )}
        </div>
      ) : (
        <div className="empty">{t('No tax invoice filed in these dates.')}</div>
      )}
    </details>
  );
}

function InvoiceLine({
  i,
  onEdit,
  onDone,
}: {
  i: TaxInvoice;
  onEdit: () => void;
  onDone: () => void;
}) {
  const act = useAction();
  const restore = () =>
    void act
      .run(() => post(`/market/tax-invoices/${i.id}/restore`, undefined, { ifMatch: i.version }))
      .then((r) => r !== undefined && onDone());
  return (
    <div className="stack tax-line" style={{ gap: 4 }} data-testid="tax-invoice">
      <span className="row between">
        <b className={i.removed ? 'muted' : ''}>
          {t('Issued {date}', { date: shortDate(i.issuedOn) })}
        </b>
        <b style={i.removed ? { textDecoration: 'line-through' } : undefined}>{won(i.total)}</b>
      </span>
      <span className="muted small">
        {i.vat ? t('VAT {amount}', { amount: won(i.vat) }) : t('VAT-free')}
        {i.note ? ` · ${i.note}` : ''}
      </span>
      {i.approvalNumber ? <span className="muted small">{dashed(i.approvalNumber)}</span> : null}
      <ErrorNote error={act.error} />
      <span className="row between">
        {i.removed ? (
          <span className="pill grey">{t('Removed, not counted')}</span>
        ) : i.fileUrl ? (
          <a className="small" href={i.fileUrl} target="_blank" rel="noreferrer">
            {t('File')}
          </a>
        ) : (
          <span className="muted small">{t('No file')}</span>
        )}
        {i.removed ? (
          <button type="button" className="ghost small" disabled={act.busy} onClick={restore}>
            {t('Put it back')}
          </button>
        ) : (
          <button type="button" className="ghost small" onClick={onEdit}>
            {t('Edit')}
          </button>
        )}
      </span>
    </div>
  );
}

/** As Hometax prints it: 8-8-8. */
const dashed = (n: string) => n.replace(/^(.{8})(.{8})(.{8})$/, '$1-$2-$3');
/** Whether this supplier's latest invoice here had VAT; most do. */
const usuallyVat = (s: SupplierTax | undefined) =>
  (s?.invoices.find((i) => !i.removed)?.vat ?? 1) !== 0;

/** Files a tax invoice, or corrects one that is already here. */
export function TaxInvoiceForm({
  suppliers,
  invoice,
  onDone,
  onCancel,
}: {
  suppliers: SupplierTax[];
  invoice?: TaxInvoice;
  onDone: () => void;
  onCancel: () => void;
}) {
  // The supplier with the most still to be invoiced is the likely one; it can be changed.
  const likely = [...suppliers].sort((a, b) => b.difference - a.difference)[0];
  const [supplierId, setSupplierId] = useState(likely?.supplierId ?? '');
  const supplier = suppliers.find((s) => s.supplierId === supplierId);
  const [f, setF] = useState({
    issuedOn: invoice?.issuedOn ?? seoulDate(),
    supplyAmount: invoice ? String(invoice.supplyAmount) : '',
    approvalNumber: invoice?.approvalNumber ? dashed(invoice.approvalNumber) : '',
    note: invoice?.note ?? '',
  });
  const [taxed, setTaxed] = useState<boolean | null>(invoice ? invoice.vat !== 0 : null);
  const [typedVat, setTypedVat] = useState<string | null>(invoice ? String(invoice.vat) : null);
  const [file, setFile] = useState<File | null>(null);
  const [asking, setAsking] = useState(false);
  const version = useRef(invoice?.version ?? 0);
  const act = useAction();
  const withVat = taxed ?? usuallyVat(supplier);
  const vat = withVat
    ? (typedVat ?? (f.supplyAmount ? String(Math.round(Number(f.supplyAmount) / 10)) : ''))
    : '0';
  const set = (v: Partial<typeof f>) => setF((x) => ({ ...x, ...v }));
  const total = Number(f.supplyAmount || 0) + Number(vat || 0);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void act
      .run(async () => {
        const form = new FormData();
        if (file) form.set('file', file);
        if (invoice) {
          const saved = await patch<TaxInvoice>(
            `/market/tax-invoices/${invoice.id}`,
            {
              issuedOn: f.issuedOn,
              supplyAmount: Number(f.supplyAmount),
              vat: Number(vat || 0),
              approvalNumber: f.approvalNumber.trim() || null,
              note: f.note.trim() || null,
            },
            { ifMatch: version.current },
          );
          // Saved, so a file that fails to upload can be sent again.
          version.current = saved.version;
          if (file) await post(`/market/tax-invoices/${invoice.id}/file`, form);
          return true;
        }
        form.set('supplierKind', supplier!.kind);
        form.set('supplierId', supplierId);
        form.set('issuedOn', f.issuedOn);
        form.set('supplyAmount', f.supplyAmount);
        form.set('vat', vat || '0');
        if (f.approvalNumber.trim()) form.set('approvalNumber', f.approvalNumber.trim());
        if (f.note.trim()) form.set('note', f.note.trim());
        await post('/market/tax-invoices', form);
        return true;
      })
      .then((r) => r && onDone());
  };
  const remove = () =>
    void act
      .run(() =>
        post(`/market/tax-invoices/${invoice!.id}/remove`, undefined, {
          ifMatch: version.current,
        }),
      )
      .then((r) => {
        setAsking(false);
        if (r !== undefined) onDone();
      });

  return (
    <form
      className={invoice ? 'form' : 'card form'}
      style={{ flex: 1 }}
      onSubmit={submit}
      data-testid="tax-form"
    >
      {invoice ? null : (
        <>
          <h2 style={{ margin: 0 }}>{t('Add a tax invoice')}</h2>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'For your own records. Your supplier issues it on Hometax; nothing is sent from here.',
            )}
          </p>
          <label>
            {t('Supplier')}
            <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              {suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label>
        {t('Issued on')}
        <input
          type="date"
          required
          max={seoulDate()}
          value={f.issuedOn}
          onChange={(e) => set({ issuedOn: e.target.value })}
        />
        <FieldError fields={act.fields} name="issuedOn" />
      </label>
      <div className="seg" role="tablist" aria-label={t('VAT')}>
        {([true, false] as const).map((v) => (
          <button
            key={String(v)}
            type="button"
            role="tab"
            aria-selected={withVat === v}
            className={withVat === v ? 'on' : ''}
            onClick={() => {
              setTaxed(v);
              setTypedVat(null);
            }}
          >
            {v ? t('With VAT') : t('VAT-free')}
          </button>
        ))}
      </div>
      <label>
        {t('Amount without VAT (₩)')}
        <input
          type="number"
          required
          value={f.supplyAmount}
          onChange={(e) => set({ supplyAmount: e.target.value })}
        />
        <FieldError fields={act.fields} name="supplyAmount" />
      </label>
      {withVat ? (
        <label>
          {t('VAT (₩)')}
          <input type="number" value={vat} onChange={(e) => setTypedVat(e.target.value)} />
          <FieldError fields={act.fields} name="vat" />
        </label>
      ) : null}
      <span className="muted small" data-testid="tax-form-total">
        {t('Total {amount}', { amount: won(total) })}
      </span>
      <label>
        {t('Hometax approval number (optional)')}
        <input
          value={f.approvalNumber}
          maxLength={40}
          autoCapitalize="characters"
          onChange={(e) => set({ approvalNumber: e.target.value })}
        />
        <FieldError fields={act.fields} name="approvalNumber" />
      </label>
      <label>
        {t('Note (optional)')}
        <input value={f.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} />
      </label>
      <label>
        {t('Tax invoice: picture or PDF (optional)')}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <FieldError fields={act.fields} name="file" />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button type="button" className="ghost" onClick={onCancel}>
          {t('Cancel')}
        </button>
        <button disabled={act.busy || (!invoice && !supplier)} data-testid="tax-save">
          {act.busy ? t('Saving…') : t('Save')}
        </button>
        {invoice ? (
          <button type="button" className="ghost danger-text" onClick={() => setAsking(true)}>
            {t('Remove')}
          </button>
        ) : null}
      </div>
      {asking && invoice ? (
        <ConfirmDialog
          title={t('Remove this tax invoice of {amount}?', { amount: won(invoice.total) })}
          line={t('It stays in the list, marked, and you can put it back.')}
          confirmLabel={t('Remove')}
          busy={act.busy}
          onConfirm={remove}
          onCancel={() => setAsking(false)}
        />
      ) : null}
    </form>
  );
}
