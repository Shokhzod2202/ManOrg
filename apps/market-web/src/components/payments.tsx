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
  /** contractor: the store sent it (with proof). provider: the supplier logged it; the store confirms it. */
  origin?: 'contractor' | 'provider';
  reversedReason?: string | null;
  allocations?: { deliveryId: string; deliveryDate: string | null; amount: number }[];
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

/** The status as this side sees it; a payment the supplier logged is the store's to confirm (PAY-11). */
function statusOf(p: Payment, seller: boolean): [string, string] {
  const logged = p.origin === 'provider';
  if (p.status === 'pending') {
    if (logged)
      return seller ? [mark('Waiting for the store'), 'warn'] : [mark('Please confirm'), 'warn'];
    return seller ? [mark('To check'), 'warn'] : STATUS.pending;
  }
  if (p.status === 'rejected' && logged)
    return seller ? [mark('Store said not right'), 'bad'] : [mark('You said not right'), 'bad'];
  return STATUS[p.status];
}

export function PaymentRow({
  p,
  seller,
  children,
}: {
  p: Payment;
  seller: boolean;
  children?: ReactNode;
}) {
  const [label, tone] = statusOf(p, seller);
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
          {p.origin === 'provider' && !seller ? ` · ${t('logged by the supplier')}` : ''}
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
        {p.reversedReason ? (
          <span className="small">{t('Reversed: {reason}', { reason: p.reversedReason })}</span>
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

/** How a payment is split over deliveries: "3 Dec ₩10,000 · 4 Dec ₩5,000". */
export function splitText(p: Payment): string {
  return (p.allocations ?? [])
    .map((a) => `${a.deliveryDate ? shortDate(a.deliveryDate) : '—'} ${won(a.amount)}`)
    .join(' · ');
}

/**
 * PAY-11, PAY-12: the supplier logged a payment it received from this store. It counts only once
 * the store confirms it; if it is not right, the store says why and the supplier fixes it.
 */
export function ConfirmLogged({ p, onDone }: { p: Payment; onDone: (msg: string) => void }) {
  const [disputing, setDisputing] = useState(false);
  const [reason, setReason] = useState('');
  const act = useAction();
  async function send(path: 'confirm' | 'dispute') {
    const ok = await act.run(() =>
      post(`/payments/${p.id}/${path}`, path === 'dispute' ? { reason: reason.trim() } : {}),
    );
    if (ok === undefined) return;
    onDone(
      path === 'confirm'
        ? t('Confirmed. Your balance is updated.')
        : t('Sent back to {name} with your reason.', { name: p.provider?.name ?? '' }),
    );
  }
  return (
    <div className="stack" style={{ gap: 8 }} data-testid="confirm-logged">
      {splitText(p) ? (
        <span className="muted small">{t('For deliveries: {split}', { split: splitText(p) })}</span>
      ) : null}
      {disputing ? (
        <label>
          {t('What is wrong with it?')}
          <input
            value={reason}
            maxLength={500}
            onChange={(e) => setReason(e.target.value)}
            placeholder={t('e.g. we paid ₩50,000, not ₩60,000')}
            required
          />
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        {disputing ? (
          <>
            <button className="ghost" onClick={() => setDisputing(false)}>
              {t('Back')}
            </button>
            <button disabled={act.busy || !reason.trim()} onClick={() => void send('dispute')}>
              {t('Send back')}
            </button>
          </>
        ) : (
          <>
            <button className="ghost" onClick={() => setDisputing(true)}>
              {t('Not right')}
            </button>
            <button disabled={act.busy} onClick={() => void send('confirm')}>
              {t('Confirm {amount}', { amount: won(p.submittedAmount) })}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** A store can withdraw a payment it sent while the supplier has not checked it (PAY-2). */
export function Withdraw({ p, onDone }: { p: Payment; onDone: () => void }) {
  const act = useAction();
  return (
    <div className="row">
      <ErrorNote error={act.error} />
      <button
        className="ghost"
        disabled={act.busy}
        onClick={() => {
          if (
            !window.confirm(
              t('Withdraw this payment of {amount}?', { amount: won(p.submittedAmount) }),
            )
          )
            return;
          void act
            .run(() => post(`/payments/${p.id}/cancel`))
            .then((r) => {
              if (r !== undefined) onDone();
            });
        }}
      >
        {t('Withdraw')}
      </button>
    </div>
  );
}

/** True for a payment the supplier logged that this store still has to confirm. */
export const toConfirm = (p: Payment) => p.origin === 'provider' && p.status === 'pending';
