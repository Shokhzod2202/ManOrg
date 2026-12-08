'use client';
import { type FormEvent, type ReactNode, useState } from 'react';
import { ErrorNote, FieldError } from './ui';
import { Icon } from './icons';
import { post } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { useAction } from '../lib/use-load';
import { mark, t } from '../lib/i18n';

export interface Party {
  id: string;
  name: string;
}
export interface Payment {
  id: string;
  provider: Party | null;
  contractor: Party | null;
  submittedAmount: number;
  note: string | null;
  proofUrl: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'reversed';
  approvedAmount: number | null;
  paymentDate: string | null;
  rejectionReason: string | null;
  createdAt: string;
}
export interface Balance {
  id: string;
  name: string;
  outstanding: number;
  pendingPayments: number;
}

const STATUS: Record<Payment['status'], [string, string]> = {
  pending: [mark('Waiting for supplier'), 'warn'],
  approved: [mark('Confirmed'), 'ok'],
  rejected: [mark('Rejected'), 'bad'],
  cancelled: [mark('Withdrawn'), 'grey'],
  reversed: [mark('Reversed'), 'grey'],
};

export function PaymentRow({
  p,
  seller,
  children,
}: {
  p: Payment;
  seller: boolean;
  children?: ReactNode;
}) {
  const [label, tone] =
    seller && p.status === 'pending' ? [mark('To check'), 'warn'] : STATUS[p.status];
  const who = seller ? p.contractor?.name : p.provider?.name;
  return (
    <div className="list-row" data-testid="payment" style={{ flexWrap: 'wrap' }}>
      <span className="ico">
        <Icon name="wallet" />
      </span>
      <span className="grow">
        <b>{who}</b>
        <span className="muted small">
          {shortDate(p.paymentDate ?? p.createdAt.slice(0, 10))}
          {p.note ? ` · ${p.note}` : ''}
          {p.proofUrl ? (
            <>
              {' · '}
              <a href={p.proofUrl} target="_blank" rel="noreferrer">
                {t('Proof')}
              </a>
            </>
          ) : null}
        </span>
        {p.rejectionReason ? (
          <span className="small">
            {t('Reason: {rejectionReason}', { rejectionReason: p.rejectionReason })}
          </span>
        ) : null}
      </span>
      <span style={{ textAlign: 'right' }}>
        <b>{won(p.approvedAmount ?? p.submittedAmount)}</b>
        <br />
        <span className={`pill ${tone}`}>{t(label)}</span>
      </span>
      {children ? <div style={{ flexBasis: '100%' }}>{children}</div> : null}
    </div>
  );
}

/** A store sends a payment to one supplier, with the transfer receipt as proof (PAY-1). */
export function SendPayment({
  suppliers,
  onDone,
  supplierId,
}: {
  suppliers: Balance[];
  onDone: () => void;
  /** Decided 2026-12-07: from a distributor's page the payment goes to that supplier. */
  supplierId?: string;
}) {
  const [providerId, setProviderId] = useState(supplierId ?? suppliers[0]?.id ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const act = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const form = new FormData();
    form.set('providerId', providerId);
    form.set('amount', amount);
    if (note.trim()) form.set('note', note.trim());
    if (proof) form.set('proof', proof);
    const ok = await act.run(() => post('/payments', form));
    if (ok !== undefined) onDone();
  }
  return (
    <form className="form card" onSubmit={(e) => void submit(e)} data-testid="send-payment">
      <h2 style={{ margin: 0 }}>{t('Send a payment')}</h2>
      <label>
        {t('Supplier')}
        <select value={providerId} onChange={(e) => setProviderId(e.target.value)}>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {t('{name} (you owe {outstanding})', {
                name: s.name,
                outstanding: won(s.outstanding),
              })}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('Amount (₩)')}
        <input
          type="number"
          min={1}
          inputMode="numeric"
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <FieldError fields={act.fields} name="amount" />
      </label>
      <label>
        {t('Note (optional)')}
        <input
          value={note}
          maxLength={500}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('e.g. bank transfer')}
        />
      </label>
      <label>
        {t('Proof: transfer receipt (picture or PDF)')}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,application/pdf"
          required
          onChange={(e) => setProof(e.target.files?.[0] ?? null)}
        />
        <FieldError fields={act.fields} name="proof" />
      </label>
      <p className="muted small">
        {t('Your balance changes once the supplier confirms they received it.')}
      </p>
      <ErrorNote error={act.error} />
      <button disabled={act.busy || !providerId}>
        {act.busy ? t('Sending…') : t('Send payment')}
      </button>
    </form>
  );
}
