'use client';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import {
  type Balance,
  type Party,
  type Payment,
  PaymentRow,
  SendPayment,
} from '../../../components/payments';
import { Icon } from '../../../components/icons';
import { ApiError, get, post } from '../../../lib/api';
import { seoulDate, won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';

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
          `This is ${won(left)} more than the store owes for delivered goods. Lower the amount.`,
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
          Reason for the store
          <input value={reason} onChange={(e) => setReason(e.target.value)} required />
        </label>
      ) : (
        <div className="row">
          <label style={{ flex: 1 }}>
            Amount received (₩)
            <input
              type="number"
              min={1}
              inputMode="numeric"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label style={{ flex: 1 }}>
            Received on
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
      )}
      <ErrorNote error={act.error} />
      <div className="row">
        {rejecting ? (
          <>
            <button className="ghost" onClick={() => setRejecting(false)}>
              Back
            </button>
            <button disabled={act.busy || !reason.trim()} onClick={() => void reject()}>
              Reject payment
            </button>
          </>
        ) : (
          <>
            <button className="ghost" onClick={() => setRejecting(true)}>
              Reject
            </button>
            <button disabled={act.busy || !(Number(amount) > 0)} onClick={() => void approve()}>
              Confirm received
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
  const reload = () => {
    void balances.reload();
    void payments.reload();
  };

  const total = (balances.data ?? []).reduce((n, b) => n + b.outstanding, 0);
  const pending = (payments.data?.items ?? []).filter((p) => p.status === 'pending');

  return (
    <div className="stack">
      <PageHead
        title="Payments"
        sub={
          seller
            ? 'What each store owes you for delivered goods, and payments to check.'
            : 'What you owe each supplier for delivered goods, and the payments you sent.'
        }
        actions={
          !seller ? (
            <button onClick={() => setSending(!sending)} disabled={!balances.data?.length}>
              {sending ? 'Close' : 'Send a payment'}
            </button>
          ) : null
        }
      />
      <section className="card" data-testid="total">
        <span className="muted small">{seller ? 'Stores owe you' : 'You owe in total'}</span>
        <p className="big" style={{ margin: '4px 0' }}>
          {balances.data ? won(total) : '…'}
        </p>
        <span className="muted small">
          {pending.length
            ? seller
              ? `${pending.length} payment${pending.length > 1 ? 's' : ''} to check`
              : `${pending.length} payment${pending.length > 1 ? 's' : ''} waiting for the supplier`
            : 'No payments waiting'}
        </span>
      </section>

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
          <h2>To check</h2>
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
                    Check payment
                  </button>
                )}
              </PaymentRow>
            ))}
          </div>
        </>
      ) : null}

      <h2>{seller ? 'Stores' : 'Suppliers'}</h2>
      <Loaded
        state={balances}
        isEmpty={(d) => !d.length}
        empty={seller ? 'No stores buy from you yet.' : 'No suppliers yet. Find one in Suppliers.'}
      >
        {(d) => (
          <div className="card list">
            {d.map((b) => (
              <div key={b.id} className="list-row" data-testid="balance">
                <span className="ico">
                  <Icon name={seller ? 'store' : 'truck'} />
                </span>
                <span className="grow">
                  <b>{b.name}</b>
                  <span className="muted small">
                    {b.pendingPayments
                      ? `${won(b.pendingPayments)} waiting for confirmation`
                      : b.outstanding
                        ? 'Owed for delivered goods'
                        : 'Settled'}
                  </span>
                </span>
                <b>{won(b.outstanding)}</b>
              </div>
            ))}
          </div>
        )}
      </Loaded>

      <h2>History</h2>
      <Loaded
        state={payments}
        isEmpty={(d) => !d.items.some((p) => !(seller && p.status === 'pending'))}
        empty="No payments yet."
      >
        {(d) => (
          <div className="card list">
            {d.items
              .filter((p) => !(seller && p.status === 'pending'))
              .map((p) => (
                <PaymentRow key={p.id} p={p} seller={seller}>
                  {!seller && p.status === 'pending' ? <Withdraw p={p} onDone={reload} /> : null}
                </PaymentRow>
              ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}

/** A store can withdraw a payment while the supplier has not checked it (PAY-2). */
function Withdraw({ p, onDone }: { p: Payment; onDone: () => void }) {
  const act = useAction();
  return (
    <div className="row">
      <ErrorNote error={act.error} />
      <button
        className="ghost"
        disabled={act.busy}
        onClick={() =>
          void act
            .run(() => post(`/payments/${p.id}/cancel`))
            .then((r) => {
              if (r !== undefined) onDone();
            })
        }
      >
        Withdraw
      </button>
    </div>
  );
}
