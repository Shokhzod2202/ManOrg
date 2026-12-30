'use client';
import { type ReactNode, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import Link from 'next/link';
import {
  type Balance,
  ConfirmLogged,
  type Party,
  type Payment,
  PaymentRow,
  SendPayment,
  toConfirm,
  Withdraw,
} from '../../../components/payments';
import { Icon } from '../../../components/icons';
import { LogOwnPayment, ownBalances } from '../../../components/own-supplier-money';
import { ApiError, get, post } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

/**
 * Payments and balances (store plan, approved 2026-12-06; F-001). Balances use delivered
 * quantities only, and only payments the seller approved change them. A store sends a payment
 * with proof; its distributor checks it and approves or rejects it. The server checks every
 * step and audits it.
 */

interface SummaryRow {
  contractor: Party;
  outstanding: number;
  pendingPayments: number;
}
interface Summary {
  contractors: SummaryRow[];
  totals: { outstanding: number; pendingPayments: number };
}
interface Unpaid {
  id: string;
  deliveryDate: string;
  remainingValue: number;
}

/**
 * A distributor checks a payment. Approving splits it over the store's unpaid deliveries, oldest
 * first (PAY-7 rule 4); the server checks the split again.
 */
function Review({ p, onDone }: { p: Payment; onDone: () => void }) {
  const [amount, setAmount] = useState(String(p.submittedAmount));
  const [date, setDate] = useState(seoulDate());
  const [reason, setReason] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const act = useAction();
  async function approve() {
    const ok = await act.run(async () => {
      const dels = await get<{ items: Unpaid[] }>(
        `/finance/deliveries?contractor_id=${p.contractor!.id}&from=${seoulDate(-339)}&to=${seoulDate(60)}`,
      );
      let left = Number(amount);
      const allocations: { deliveryId: string; amount: number }[] = [];
      for (const d of [...dels.items]
        .filter((x) => x.remainingValue > 0)
        .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate))) {
        if (left <= 0) break;
        const take = Math.min(left, d.remainingValue);
        allocations.push({ deliveryId: d.id, amount: take });
        left -= take;
      }
      if (left > 0)
        throw new ApiError(
          400,
          'OVER_BALANCE',
          t('This is {left} more than the store owes for delivered goods. Lower the amount.', {
            left: won(left),
          }),
        );
      return post(`/payments/${p.id}/approve`, {
        approvedAmount: Number(amount),
        paymentDate: date,
        allocations,
      });
    });
    if (ok !== undefined) onDone();
  }
  async function reject() {
    const ok = await act.run(() => post(`/payments/${p.id}/reject`, { reason: reason.trim() }));
    if (ok !== undefined) onDone();
  }
  return (
    <div className="stack" style={{ paddingTop: 10 }}>
      {rejecting ? (
        <label>
          {t('Reason for the store')}
          <input value={reason} onChange={(e) => setReason(e.target.value)} required />
        </label>
      ) : (
        <div className="row">
          <label style={{ flex: 1 }}>
            {t('Amount received (₩)')}
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label style={{ flex: 1 }}>
            {t('Received on')}
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
      )}
      <ErrorNote error={act.error} />
      <div className="row">
        {rejecting ? (
          <>
            <button className="ghost" onClick={() => setRejecting(false)}>
              {t('Back')}
            </button>
            <button disabled={act.busy || !reason.trim()} onClick={() => void reject()}>
              {t('Reject payment')}
            </button>
          </>
        ) : (
          <>
            <button className="ghost" onClick={() => setRejecting(true)}>
              {t('Reject')}
            </button>
            <button disabled={act.busy || !(Number(amount) > 0)} onClick={() => void approve()}>
              {t('Confirm received')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function Payments() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const [sending, setSending] = useState(false);
  const [logging, setLogging] = useState(false);
  const [checking, setChecking] = useState<string | null>(null);

  const balances = useLoad(async (): Promise<Balance[]> => {
    if (seller) {
      const s = await get<Summary>('/finance/summary');
      return s.contractors.map((r) => ({ ...r.contractor, ...r }));
    }
    const sup = await get<{
      items: { status: string; organization: Party }[];
    }>('/market/suppliers');
    return Promise.all(
      sup.items
        .filter((x) => x.status === 'approved')
        .map(async (x) => {
          const s = await get<Summary>(`/finance/summary?provider_id=${x.organization.id}`);
          return { ...x.organization, ...s.totals };
        }),
    );
  }, [seller]);
  const payments = useLoad(() => get<{ items: Payment[] }>('/payments'), [seller]);
  /**
   * Decided 2026-12-29 (owner, issue 167): the store's Manual suppliers, whose payments the store
   * logs itself. Only the ones it keeps this for are here.
   */
  const own = useLoad(
    async () => (seller ? [] : (await ownBalances()).filter((b) => b.owed !== null)),
    [seller],
  );
  const reload = () => {
    void own.reload();
    void balances.reload();
    void payments.reload();
  };

  const total =
    (balances.data ?? []).reduce((n, b) => n + b.outstanding, 0) +
    // Money paid ahead to one supplier does not lower what another is owed.
    (own.data ?? []).reduce((n, b) => n + Math.max(0, b.owed ?? 0), 0);
  // A store's own sent payments wait for the supplier; ones the supplier logged wait for the store.
  const pending = (payments.data?.items ?? []).filter(
    (p) => p.status === 'pending' && (seller || !toConfirm(p)),
  );
  const confirmList = seller ? [] : (payments.data?.items ?? []).filter(toConfirm);
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="stack">
      <PageHead
        title={t('Payments')}
        actions={
          !seller ? (
            <>
              {own.data?.length ? (
                <button
                  className="ghost"
                  onClick={() => setLogging(!logging)}
                  data-testid="log-own-payment"
                >
                  {t('Log a payment')}
                </button>
              ) : null}
              <button onClick={() => setSending(!sending)} disabled={!balances.data?.length}>
                {sending ? t('Close') : t('Send a payment')}
              </button>
            </>
          ) : null
        }
      />
      <section className="card" data-testid="total">
        <span className="muted small">{seller ? t('Stores owe you') : t('You owe in total')}</span>
        <p className="big" style={{ margin: '4px 0' }}>
          {balances.data && (own.data || own.error) ? won(total) : '…'}
        </p>
        <span className="muted small">
          {confirmList.length
            ? confirmList.length === 1
              ? t('{n} payment for you to confirm', { n: 1 })
              : t('{n} payments for you to confirm', { n: confirmList.length })
            : pending.length
              ? seller
                ? pending.length === 1
                  ? t('{n} payment to check', { n: 1 })
                  : t('{n} payments to check', { n: pending.length })
                : pending.length === 1
                  ? t('{n} payment waiting for the supplier', { n: 1 })
                  : t('{n} payments waiting for the supplier', { n: pending.length })
              : t('No payments waiting')}
        </span>
      </section>

      {seller ? (
        <Link className="card row between" href="/app/payments/requests" data-testid="pr-open">
          <span>
            <strong>{t('Ask stores to pay')}</strong>
            <br />
            <span className="muted small">
              {t('Requests after each delivery and reminders, sent to store admins.')}
            </span>
          </span>
          <span aria-hidden>›</span>
        </Link>
      ) : null}

      {!seller ? (
        <Link className="card row between" href="/app/tax-invoices" data-testid="tax-open">
          <span>
            <strong>{t('Tax invoices')}</strong>
            <br />
            <span className="muted small">
              {t('Compare what you paid with the tax invoices you got.')}
            </span>
          </span>
          <span aria-hidden>›</span>
        </Link>
      ) : null}

      {msg ? <div className="notice ok">{msg}</div> : null}

      {confirmList.length ? (
        <section className="card stack" data-testid="please-confirm">
          <h2 style={{ margin: 0 }}>{t('Please confirm')}</h2>
          <p className="muted small" style={{ margin: 0 }}>
            {t(
              'Your suppliers recorded these payments from you. They do not lower what you owe until you confirm them.',
            )}
          </p>
          <div className="list">
            {confirmList.map((p) => (
              <PaymentRow key={p.id} p={p} seller={false}>
                <ConfirmLogged
                  p={p}
                  onDone={(m) => {
                    setMsg(m);
                    reload();
                  }}
                />
              </PaymentRow>
            ))}
          </div>
        </section>
      ) : null}

      <ErrorNote error={own.error} />
      {logging && own.data ? (
        <LogOwnPayment
          suppliers={own.data}
          onCancel={() => setLogging(false)}
          onDone={() => {
            setLogging(false);
            setMsg(t('Payment saved.'));
            reload();
          }}
        />
      ) : null}

      {sending && balances.data ? (
        <SendPayment
          suppliers={balances.data}
          onDone={() => {
            setSending(false);
            reload();
          }}
        />
      ) : null}

      {seller && pending.length ? (
        <>
          <h2>{t('To check')}</h2>
          <div className="card list">
            {pending.map((p) => (
              <PaymentRow key={p.id} p={p} seller>
                {checking === p.id ? (
                  <Review
                    p={p}
                    onDone={() => {
                      setChecking(null);
                      reload();
                    }}
                  />
                ) : (
                  <button className="ghost" onClick={() => setChecking(p.id)}>
                    {t('Check payment')}
                  </button>
                )}
              </PaymentRow>
            ))}
          </div>
        </>
      ) : null}

      <h2>{seller ? t('Stores') : t('Suppliers')}</h2>
      <Loaded
        state={balances}
        isEmpty={(d) => !d.length && !own.data?.length}
        empty={
          seller ? t('No stores buy from you yet.') : t('No suppliers yet. Find one in Suppliers.')
        }
      >
        {(d) => (
          <div className="card list">
            {d.map((b) => (
              <BalanceRow key={b.id} seller={seller} id={b.id}>
                <span className="ico">
                  <Icon name={seller ? 'store' : 'truck'} />
                </span>
                <span className="grow">
                  <b>{b.name}</b>
                  <span className="muted small">
                    {b.pendingPayments
                      ? t('{pendingPayments} waiting for confirmation', {
                          pendingPayments: won(b.pendingPayments),
                        })
                      : b.outstanding
                        ? t('Owed for delivered goods')
                        : t('Settled')}
                  </span>
                </span>
                <b>{won(b.outstanding)}</b>
              </BalanceRow>
            ))}
            {(own.data ?? []).map((b) => (
              <Link
                key={b.supplierId}
                className="list-row"
                data-testid="own-balance"
                href={`/app/suppliers/own/${b.supplierId}/order?tab=finance`}
              >
                <span className="ico">
                  <Icon name="store" />
                </span>
                <span className="grow">
                  <b>{b.name}</b>
                  <span className="muted small">
                    {t('Manual')} ·{' '}
                    {b.owed! > 0
                      ? t('Owed for goods taken into stock')
                      : b.owed! < 0
                        ? t('You paid ahead')
                        : t('Settled')}
                  </span>
                </span>
                <b>{won(b.owed)}</b>
              </Link>
            ))}
          </div>
        )}
      </Loaded>

      <h2>{t('History')}</h2>
      {own.data?.length ? (
        <p className="muted small" style={{ margin: 0 }}>
          {t('Payments to Manual suppliers are on each supplier’s Finance tab.')}
        </p>
      ) : null}
      <Loaded
        state={payments}
        isEmpty={(d) => !d.items.some((p) => !(seller && p.status === 'pending') && !toConfirm(p))}
        empty={t('No payments yet.')}
      >
        {(d) => (
          <div className="card list">
            {d.items
              .filter((p) => !(seller && p.status === 'pending') && !toConfirm(p))
              .map((p) => (
                <PaymentRow key={p.id} p={p} seller={seller}>
                  {!seller && p.status === 'pending' && p.origin !== 'provider' ? (
                    <Withdraw p={p} onDone={reload} />
                  ) : null}
                </PaymentRow>
              ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

/**
 * Decided 2026-12-08: a store's supplier row opens that supplier's Money tab (deliveries, history,
 * settlement periods). A distributor's store rows stay plain.
 */
function BalanceRow({
  seller,
  id,
  children,
}: {
  seller: boolean;
  id: string;
  children: ReactNode;
}) {
  if (seller)
    return (
      <div className="list-row" data-testid="balance">
        {children}
      </div>
    );
  return (
    <Link className="list-row" data-testid="balance" href={`/app/distributors/${id}?tab=money`}>
      {children}
    </Link>
  );
}
