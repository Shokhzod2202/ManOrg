'use client';
import { useState } from 'react';
import { Loaded } from './ui';
import { get } from '../lib/api';
import { seoulDate, shortDate, won } from '../lib/format';
import { useLoad } from '../lib/use-load';
import { t } from '../lib/i18n';
import {
  EVENT_STATUS,
  type FinanceDelivery,
  type FinanceEvent,
  type Period,
  type PeriodChoice,
  periodDates,
  type Range,
  type Totals,
} from '../lib/finance-rules';

export type { Period, Totals };

/**
 * The money a store has with one supplier, as the old contractor account showed it (F-001):
 * deliveries with value, paid and left; the history of deliveries and payments; and the
 * settlement schedule. Values use delivered quantities and the price fixed on the delivery day.
 */

/** The dates the money view covers, and the way to choose others. */
export function usePeriodChoice(periods: Period[] | null) {
  const [chosen, setChoice] = useState<PeriodChoice | null>(null);
  return { ...periodDates(periods, chosen), setChoice };
}

export function PeriodPicker({
  value,
  options,
  onChange,
  range,
}: {
  value: PeriodChoice;
  options: [PeriodChoice, string][];
  onChange: (c: PeriodChoice) => void;
  range: Range;
}) {
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="seg" role="tablist" aria-label={t('Dates')}>
        {options.map(([c, label]) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={value === c}
            className={value === c ? 'on' : ''}
            onClick={() => onChange(c)}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <span className="muted small" data-testid="range">
        {t('{from} to {to}', { from: shortDate(range.from), to: shortDate(range.to) })}
      </span>
    </div>
  );
}

/** Delivered in the dates, with what was paid next to it (contrast), and what is owed now. */
export function PeriodCards({ totals }: { totals: Totals }) {
  return (
    <div className="grid2" data-testid="period-cards">
      <section className="card">
        <span className="muted small">{t('You owe now')}</span>
        <p className="big" style={{ margin: '4px 0' }}>
          {won(totals.outstanding)}
        </p>
        <span className="muted small">
          {totals.pendingPayments
            ? t('{pendingPayments} sent, waiting for them to confirm', {
                pendingPayments: won(totals.pendingPayments),
              })
            : t('No payments waiting')}
        </span>
      </section>
      <section className="card">
        <span className="muted small">{t('Delivered in these dates')}</span>
        <p className="big" style={{ margin: '4px 0' }}>
          {won(totals.deliveredValue)}
        </p>
        <span className="muted small">
          {t('Paid in these dates: {approvedPayments}', {
            approvedPayments: won(totals.approvedPayments),
          })}
        </span>
      </section>
    </div>
  );
}

/** CFD-1, CFD-2, PAY-8: each delivery with its lines, value, paid so far and what is left. */
export function DeliveryValues({ providerId, range }: { providerId: string; range: Range }) {
  const list = useLoad(
    () =>
      get<{ items: FinanceDelivery[] }>(
        `/finance/deliveries?provider_id=${providerId}&from=${range.from}&to=${range.to}`,
      ),
    [providerId, range.from, range.to],
  );
  return (
    <Loaded
      state={list}
      isEmpty={(d) => !d.items.length}
      empty={t('No deliveries in these dates.')}
    >
      {(d) => (
        <div className="list" data-testid="delivery-values">
          {d.items.map((x) => (
            <details key={x.id} className="money-row">
              <summary className="list-row">
                <span className="grow">
                  <b>{shortDate(x.deliveryDate)}</b>
                  <span className="muted small">
                    {t('{value} · paid {paid}', {
                      value: won(x.totalValue),
                      paid: won(x.paidValue),
                    })}
                  </span>
                </span>
                <span style={{ textAlign: 'right' }}>
                  {x.remainingValue > 0 ? (
                    <>
                      <b>{won(x.remainingValue)}</b>
                      <br />
                      <span className="muted small">{t('left to pay')}</span>
                    </>
                  ) : (
                    <span className="pill ok">{t('Paid')}</span>
                  )}
                </span>
              </summary>
              <table className="money-lines">
                <tbody>
                  {x.lines.map((l, i) => (
                    <tr key={`${l.productName}${i}`}>
                      <td>{l.productName}</td>
                      <td className="muted">
                        {l.deliveredQuantity} × {won(l.unitPrice)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <b>{won(l.lineValue)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          ))}
        </div>
      )}
    </Loaded>
  );
}

/** CFD-6: deliveries, payments and corrections in date order. */
export function MoneyHistory({ providerId, range }: { providerId: string; range: Range }) {
  const list = useLoad(
    () =>
      get<{ items: FinanceEvent[] }>(
        `/finance/history?provider_id=${providerId}&from=${range.from}&to=${range.to}`,
      ),
    [providerId, range.from, range.to],
  );
  return (
    <Loaded state={list} isEmpty={(d) => !d.items.length} empty={t('Nothing in these dates.')}>
      {(d) => (
        <div className="list" data-testid="money-history">
          {d.items.map((e) => (
            <div key={`${e.kind}${e.id}`} className="list-row">
              <span className="grow">
                <b>
                  {e.kind === 'delivery'
                    ? t('Delivery')
                    : e.kind === 'payment'
                      ? t('Payment, {status}', {
                          status: t(EVENT_STATUS[e.status] ?? e.status),
                        })
                      : t('Correction')}
                </b>
                <span className="muted small">
                  {shortDate(e.date)}
                  {e.note ? ` · ${e.note}` : ''}
                </span>
              </span>
              {/* Only a confirmed payment lowers what is owed (PAY-4); others are shown, not counted. */}
              {e.kind === 'payment' && e.status !== 'approved' ? (
                <span className="muted">{won(e.amount)}</span>
              ) : (
                <b className={e.kind === 'payment' ? 'money-in' : undefined}>
                  {e.kind === 'payment' ? '−' : ''}
                  {won(e.amount)}
                </b>
              )}
            </div>
          ))}
        </div>
      )}
    </Loaded>
  );
}

/**
 * CFD-7, SET-1, SET-2: the store's settlement periods with this supplier, read-only. Each closes
 * with what was owed at the start, delivered, paid and corrected; unpaid money carries forward.
 */
export function SettlementList({ periods }: { periods: Period[] }) {
  if (!periods.length)
    return <div className="empty">{t('This supplier has not set settlement dates yet.')}</div>;
  const today = seoulDate();
  return (
    <div className="list" data-testid="settlement">
      {[...periods]
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .map((p) => {
          const now = p.startDate <= today && today <= p.endDate;
          return (
            <details key={p.id} className="money-row">
              <summary className="list-row">
                <span className="grow">
                  <b>
                    {t('{from} to {to}', {
                      from: shortDate(p.startDate),
                      to: shortDate(p.endDate),
                    })}
                  </b>
                  <span className="muted small">
                    {t('Started owing {opening}', { opening: won(p.openingBalance) })}
                  </span>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <b>{won(p.closingBalance)}</b>
                  <br />
                  <span className={`pill ${p.status === 'closed' ? 'ok' : now ? 'warn' : 'grey'}`}>
                    {p.status === 'closed' ? t('Closed') : now ? t('Now') : t('Open')}
                  </span>
                </span>
              </summary>
              <table className="money-lines">
                <tbody>
                  <tr>
                    <td>{t('Owed at the start')}</td>
                    <td style={{ textAlign: 'right' }}>{won(p.openingBalance)}</td>
                  </tr>
                  <tr>
                    <td>{t('Delivered')}</td>
                    <td style={{ textAlign: 'right' }}>+ {won(p.deliveredValue)}</td>
                  </tr>
                  {p.adjustments ? (
                    <tr>
                      <td>{t('Corrections')}</td>
                      <td style={{ textAlign: 'right' }}>{won(p.adjustments)}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <td>{t('Paid')}</td>
                    <td style={{ textAlign: 'right' }}>− {won(p.approvedPayments)}</td>
                  </tr>
                  <tr>
                    <td>
                      <b>{p.status === 'closed' ? t('Owed at the close') : t('Owed so far')}</b>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <b>{won(p.closingBalance)}</b>
                    </td>
                  </tr>
                </tbody>
              </table>
            </details>
          );
        })}
    </div>
  );
}
