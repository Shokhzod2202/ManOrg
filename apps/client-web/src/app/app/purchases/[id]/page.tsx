'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CopyButton } from '../../../../components/copy';
import {
  type ProofFile,
  proofForm,
  SenderName,
  TransferProof,
} from '../../../../components/transfer-proof';
import { useSession } from '../../../../lib/session';
import { PassScreen } from '../../../../components/pass';
import { SmsCheck } from '../../../../components/sms-check';
import { ErrorNote, FieldError, Loaded } from '../../../../components/ui';
import { get, post } from '../../../../lib/api';
import { seoulDate, dayMonth, won } from '../../../../lib/format';
import { intl, t } from '../../../../lib/i18n';
import { owed, STATUS } from '../../../../lib/status';
import { rememberStore } from '../../../../lib/store-choice';
import type { Basket, Purchase } from '../../../../lib/types';
import { useAction, useLoad } from '../../../../lib/use-load';

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(intl(), {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Seoul',
      })
    : '—';

/**
 * MANUAL C4 and C5 (CL-13, CL-14, CL-18, PASS-1): one purchase. Waiting for the transfer it shows the
 * bank account with copy buttons and "I have sent it"; once sent it waits for the store; paid, it
 * shows the pass. Below is always the receipt.
 */
export default function PurchaseScreen() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const state = useLoad(() => get<{ purchase: Purchase }>(`/client/purchases/${id}`), [id]);
  const act = useAction();
  const [pass, setPass] = useState<{ code: string; expiresAt: string } | null>(null);
  const p = state.data?.purchase;
  const { reload, setData } = state;

  // Waiting on the store (transfer sent) or on the door (pass open): look again every few seconds.
  const watching =
    p && ((p.status === 'pending_payment' && p.sentAt) || (p.status === 'paid' && pass));
  useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => void reload(), pass ? 3000 : 5000);
    return () => clearInterval(timer);
  }, [watching, pass, reload]);
  // Checked at the door: the pass has done its job. A waiting pass (manual transfer check) stays
  // until it is used.
  const waitingPass =
    !!p && p.status === 'pending_payment' && (!!p.manualCheckAt || !!p.payLaterAt);
  useEffect(() => {
    if (!p || !pass) return;
    if (waitingPass ? !!p.pass?.usedAt : p.status !== 'paid') setPass(null);
  }, [p, pass, waitingPass]);

  const [proof, setProof] = useState<ProofFile | null>(null);
  const { me, reloadMe } = useSession();
  const remembered = me?.bankHolderName ?? '';
  const [sender, setSender] = useState(remembered);
  useEffect(() => {
    if (remembered && !sender) setSender(remembered);
  }, [remembered, sender]);
  // Decided 2026-12-10 (owner): sent only with the screenshot or receipt of the transfer.
  // Decided 2026-12-16 (owner): when the store confirms transfers from its bank SMS, the name alone.
  const smsConfirms = !!p?.bank?.smsConfirms;
  const sent = () =>
    act.run(async () => {
      if (!sender.trim() || (!proof && !smsConfirms)) return;
      let body: FormData;
      if (proof) body = proofForm(proof, sender);
      else {
        body = new FormData();
        body.set('senderName', sender.trim());
      }
      setData(await post<{ purchase: Purchase }>(`/client/purchases/${id}/sent`, body));
      void reloadMe();
    });
  const cancel = () =>
    act.run(async () =>
      setData(await post<{ purchase: Purchase }>(`/client/purchases/${id}/cancel`)),
    );
  const again = () =>
    act.run(async () => {
      const res = await post<{ skipped: number; basket: Basket }>(`/client/purchases/${id}/again`);
      rememberStore(res.basket.storeId);
      router.push(`/app/basket?store=${res.basket.storeId}`);
    });
  const showPass = () =>
    act.run(async () => {
      const res = await post<{ code: string; expiresAt: string; purchase: Purchase }>(
        `/client/purchases/${id}/pass`,
      );
      setData({ purchase: res.purchase });
      setPass({ code: res.code, expiresAt: res.expiresAt });
    });

  return (
    <div className="stack">
      <Loaded state={state}>
        {({ purchase }) => (
          <>
            <Status purchase={purchase} />
            {purchase.payLaterAt && purchase.status === 'pending_payment' ? (
              <TakenNow purchase={purchase} onPass={() => void showPass()} busy={act.busy} />
            ) : null}
            {purchase.status === 'pending_payment' && !purchase.sentAt ? (
              <section className="card stack" data-testid="transfer">
                <h2>
                  {t('Send {amount} by bank transfer', { amount: won(purchase.transferAmount) })}
                </h2>
                {purchase.bank ? (
                  <>
                    <div className="copy-row">
                      <span>
                        {purchase.bank.bankName} {purchase.bank.accountNumber}
                        <span className="muted small" style={{ display: 'block', fontWeight: 500 }}>
                          {purchase.bank.accountHolder}
                        </span>
                      </span>
                      <CopyButton
                        text={`${purchase.bank.bankName ?? ''} ${purchase.bank.accountNumber ?? ''}`.trim()}
                        label={t('Copy')}
                        testId="copy-account"
                      />
                    </div>
                    <div className="copy-row">
                      <span data-testid="transfer-amount">{won(purchase.transferAmount)}</span>
                      <CopyButton
                        text={String(purchase.transferAmount)}
                        label={t('Copy')}
                        testId="copy-amount"
                      />
                    </div>
                    <p className="muted small">
                      {smsConfirms
                        ? t(
                            'Open your bank app, paste the account and the amount and send it. Then type the name your bank shows and tap the button.',
                          )
                        : t(
                            'Open your bank app, paste the account and the amount, send it and take a screenshot. Then add the screenshot here and tap the button.',
                          )}
                    </p>
                  </>
                ) : (
                  <div className="notice error">
                    {t('This store does not take transfers yet. Ask staff.')}
                  </div>
                )}
                {purchase.couponAmount > 0 ? (
                  <p className="muted small">
                    {t('{amount} comes from your coupon.', { amount: won(purchase.couponAmount) })}
                  </p>
                ) : null}
                {purchase.bank ? (
                  <SenderName
                    value={sender}
                    onChange={setSender}
                    remembered={remembered}
                    disabled={act.busy}
                  />
                ) : null}
                {smsConfirms ? (
                  <p className="muted small" data-testid="sender-why" style={{ margin: 0 }}>
                    {t(
                      'Required: we match this name and the amount with the bank’s message to confirm your payment automatically. Use the name exactly as your bank shows it.',
                    )}
                  </p>
                ) : null}
                {purchase.bank && !smsConfirms ? (
                  <TransferProof
                    value={proof}
                    onChange={setProof}
                    disabled={act.busy}
                    hint={t('The store checks it before your purchase is approved. Required.')}
                  />
                ) : null}
                <ErrorNote error={act.error} />
                <button
                  onClick={() => void sent()}
                  disabled={
                    act.busy || (!proof && !smsConfirms) || !sender.trim() || !purchase.bank
                  }
                  data-testid="sent"
                >
                  {t('I have sent it')}
                </button>
                {purchase.payLaterAt ? null : (
                  <button
                    className="ghost"
                    onClick={() => void cancel()}
                    disabled={act.busy}
                    data-testid="cancel-purchase"
                  >
                    {t('Cancel this purchase')}
                  </button>
                )}
              </section>
            ) : null}
            {purchase.status === 'pending_payment' &&
            purchase.sentAt &&
            (smsConfirms || purchase.manualCheckAt) ? (
              <SmsCheck
                purchase={purchase}
                onChange={(np) => setData({ purchase: np })}
                onWaitingPass={() => void showPass()}
                passBusy={act.busy}
              />
            ) : null}
            {purchase.status === 'pending_payment' &&
            purchase.sentAt &&
            !smsConfirms &&
            !purchase.manualCheckAt ? (
              <section className="card status-card" data-testid="waiting">
                <span className="spinner" aria-hidden="true" />
                <strong>{t('Waiting for the store to see your transfer')}</strong>
                <span className="muted small">
                  {purchase.payLaterAt
                    ? t('This page updates by itself.')
                    : t(
                        'This page updates by itself. Keep your items with you until it says Paid.',
                      )}
                </span>
                {purchase.proof ? (
                  <a className="small" href={purchase.proof.url} target="_blank" rel="noreferrer">
                    {t('See the proof you sent')}
                  </a>
                ) : null}
              </section>
            ) : null}
            {purchase.status === 'paid' ? (
              <section className="card status-card">
                <span className="mark" aria-hidden="true">
                  ✅
                </span>
                {purchase.sentAt && !purchase.proof && !purchase.manualCheckAt ? (
                  <strong data-testid="sms-confirmed">{t('Payment confirmed ✅')}</strong>
                ) : null}
                <strong>{t('Paid. Show your pass at the door.')}</strong>
                <ErrorNote error={act.error} />
                <button onClick={() => void showPass()} disabled={act.busy} data-testid="show-pass">
                  {t('Show pass')}
                </button>
              </section>
            ) : null}
            {purchase.status === 'rejected' || purchase.status === 'cancelled' ? (
              <section className="card stack">
                <ErrorNote error={act.error} />
                <button onClick={() => void again()} disabled={act.busy} data-testid="buy-again">
                  {t('Put these items in the basket again')}
                </button>
              </section>
            ) : null}
            {purchase.status === 'paid' ||
            purchase.status === 'checked' ||
            purchase.refundRequest ? (
              <RefundAsk purchase={purchase} onChange={(np) => setData({ purchase: np })} />
            ) : null}
            <Receipt purchase={purchase} />
          </>
        )}
      </Loaded>
      {pass && p ? (
        <PassScreen
          code={pass.code}
          expiresAt={pass.expiresAt}
          purchase={p}
          waiting={waitingPass}
          payBy={p.status === 'pending_payment' && p.payLaterAt ? p.payBy : null}
          onClose={() => setPass(null)}
        />
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-10 (owner): a client can ask the store for a refund on a paid or checked purchase.
 * The store decides; the money goes back by the store's own transfer to the account given here.
 */
function RefundAsk({
  purchase: p,
  onChange,
}: {
  purchase: Purchase;
  onChange: (p: Purchase) => void;
}) {
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const { me } = useSession();
  const [account, setAccount] = useState('');
  const r = p.refundRequest;
  const needsAccount = p.transferAmount > 0;
  const canAsk = (p.status === 'paid' || p.status === 'checked') && r?.status !== 'pending';
  const send = () =>
    act.run(async () => {
      const res = await post<{ purchase: Purchase }>(`/client/purchases/${p.id}/refund-request`, {
        reason: reason.trim(),
        ...(needsAccount ? { refundAccount: account.trim() } : {}),
      });
      onChange(res.purchase);
      setOpen(false);
      setReason('');
    });
  const cancel = () =>
    act.run(async () => {
      const res = await post<{ purchase: Purchase }>(
        `/client/purchases/${p.id}/refund-request/cancel`,
      );
      onChange(res.purchase);
    });
  return (
    <section className="card stack" data-testid="refund">
      {r?.status === 'pending' ? (
        <>
          <strong>{t('Refund asked. Waiting for the store.')}</strong>
          <span className="muted small">{r.reason}</span>
          {r.refundAccount ? (
            <span className="muted small">
              {t('Back to: {account}', { account: r.refundAccount })}
            </span>
          ) : null}
          <ErrorNote error={act.error} />
          <button
            className="ghost"
            onClick={() => void cancel()}
            disabled={act.busy}
            data-testid="refund-cancel"
          >
            {t('Cancel the refund request')}
          </button>
        </>
      ) : null}
      {r?.status === 'declined' ? (
        <div className="notice error" data-testid="refund-declined">
          {t('The store said no to your refund: {reason}', { reason: r.declineReason ?? '' })}
        </div>
      ) : null}
      {r?.status === 'approved' ? (
        <div className="notice ok">{t('The store agreed to your refund.')}</div>
      ) : null}
      {canAsk && !open ? (
        <button className="ghost" onClick={() => setOpen(true)} data-testid="refund-ask">
          {t('Ask for a refund')}
        </button>
      ) : null}
      {canAsk && open ? (
        <>
          <h2 style={{ margin: 0 }}>{t('Ask for a refund')}</h2>
          <div className="form">
            <label>
              {t('Why?')}
              <textarea
                value={reason}
                maxLength={500}
                rows={3}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('For example: the bread was stale')}
                data-testid="refund-reason"
              />
              <FieldError fields={act.fields} name="reason" />
            </label>
            {needsAccount ? (
              <label>
                {t('Your bank and account number for the money back')}
                <input
                  value={account}
                  maxLength={120}
                  onChange={(e) => setAccount(e.target.value)}
                  placeholder={
                    me?.bankHolderName
                      ? t('For example: KB 123-45-6789, {name}', { name: me.bankHolderName })
                      : t('For example: KB 123-45-6789')
                  }
                  data-testid="refund-account"
                />
                <FieldError fields={act.fields} name="refundAccount" />
              </label>
            ) : (
              <span className="muted small">
                {t('Paid by coupon: it goes back to your coupons.')}
              </span>
            )}
          </div>
          <ErrorNote error={act.error} />
          <div className="row">
            <button
              onClick={() => void send()}
              disabled={act.busy || !reason.trim() || (needsAccount && !account.trim())}
              data-testid="refund-send"
            >
              {t('Send the request')}
            </button>
            <button className="ghost" onClick={() => setOpen(false)}>
              {t('Not now')}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

/**
 * Decided 2026-12-30: a purchase taken to pay later. The pass first, so a client in a hurry can go;
 * the transfer is right below, for now or for later from anywhere.
 */
function TakenNow({
  purchase: p,
  onPass,
  busy,
}: {
  purchase: Purchase;
  onPass: () => void;
  busy: boolean;
}) {
  const due = owed(p, seoulDate());
  return (
    <section className="card stack" data-testid="pay-later-card">
      {p.rejectReason && due ? (
        <div className="notice error">
          {t('The store did not find your transfer: {reason}', { reason: p.rejectReason })}
        </div>
      ) : null}
      {due ? (
        <strong>
          {due.overdue
            ? t('This was due on {day}. Please send {amount} now, or message the store.', {
                day: dayMonth(due.payBy),
                amount: won(p.transferAmount),
              })
            : t('You can leave with the items. Send {amount} by {day}, from anywhere.', {
                amount: won(p.transferAmount),
                day: dayMonth(due.payBy),
              })}
        </strong>
      ) : null}
      {p.pass?.usedAt ? null : (
        <button onClick={onPass} disabled={busy} data-testid="show-later-pass">
          {t('Show the pass at the door')}
        </button>
      )}
      <Link className="btn ghost" href={`/app/stores/${p.store.id}/chat`}>
        {t('Message the store')}
      </Link>
    </section>
  );
}

function Status({ purchase: p }: { purchase: Purchase }) {
  const s = STATUS[p.status];
  const due = owed(p, seoulDate());
  return (
    <div className="row between">
      <span
        className={`pill ${due?.overdue ? 'bad' : s.pill}`}
        data-testid="purchase-status"
        data-status={p.status}
      >
        {due ? t('Pay by {day}', { day: dayMonth(due.payBy) }) : t(s.label)}
      </span>
      <span className="muted small">{when(p.orderedAt)}</span>
      {p.status === 'rejected' && p.rejectReason ? (
        <div className="notice error" style={{ width: '100%' }}>
          {t('The store did not find your transfer: {reason}', { reason: p.rejectReason })}
        </div>
      ) : null}
      {p.status === 'refunded' ? (
        <div className="notice" style={{ width: '100%' }}>
          {t('Refunded {when}: {reason}', {
            when: when(p.refundedAt),
            reason: p.refundReason ?? '',
          })}
        </div>
      ) : null}
      {p.status === 'checked' ? (
        <div className="notice ok" style={{ width: '100%' }} data-testid="checked-note">
          {t('Checked at the door {when}. Thank you!', { when: when(p.checkedAt) })}
        </div>
      ) : null}
    </div>
  );
}

/** CL-18: the receipt, kept for good (decided 2026-12-09: no paper receipt, full history). */
function Receipt({ purchase: p }: { purchase: Purchase }) {
  return (
    <section className="card stack" data-testid="receipt">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Receipt')}</h2>
        <span className="muted small">{p.receiptNo}</span>
      </div>
      <div>
        {p.lines.map((l) => (
          <div className="row between" key={l.id}>
            <span>
              {l.name}
              <span className="muted small">
                {' '}
                {l.scaleLabel ? t('weighed') : `${won(l.unitPrice)} × ${l.quantity}`}
              </span>
            </span>
            <strong>{won(l.lineTotal)}</strong>
          </div>
        ))}
      </div>
      <div className="row between">
        <strong>{t('Total')}</strong>
        <strong data-testid="receipt-total">{won(p.total)}</strong>
      </div>
      {p.couponAmount > 0 ? (
        <div className="row between muted small">
          <span>{t('Coupon')}</span>
          <span>{won(p.couponAmount)}</span>
        </div>
      ) : null}
      {p.transferDiscount ? (
        <div className="row between muted small" data-testid="receipt-transfer-discount">
          <span>
            {t('Transfer discount {rate}%', {
              rate: String(Math.round((p.transferDiscountRate ?? 0) * 100) / 100),
            })}
          </span>
          <span>−{won(p.transferDiscount)}</span>
        </div>
      ) : null}
      {p.transferAmount > 0 ? (
        <div className="row between muted small">
          <span>{t('Transfer')}</span>
          <span>{won(p.transferAmount)}</span>
        </div>
      ) : null}
      {p.points ? (
        <div className="row between small" data-testid="receipt-points">
          <span>{t('Points earned')}</span>
          <strong className="points-plus">+{p.points.toLocaleString(intl())}</strong>
        </div>
      ) : null}
      {p.paidAt ? (
        <div className="muted small">{t('Paid {when}', { when: when(p.paidAt) })}</div>
      ) : null}
    </section>
  );
}
