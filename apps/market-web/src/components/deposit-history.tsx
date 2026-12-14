/**
 * Decided 2026-12-13 (owner, issue #51): the parts of More → Transfer History. A summary for the
 * whole day, then one row per real deposit: time, amount, depositor and how it matched.
 */
import {
  type Deposit,
  type DepositSummary,
  depositStatus,
  isDeposit,
  MATCH_KIND,
  MATCH_LEVEL,
} from '../lib/deposits';
import { won } from '../lib/format';
import { intl, t } from '../lib/i18n';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString(intl(), {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Seoul',
  });

export function DepositTotals({ summary }: { summary: DepositSummary }) {
  const others = [
    summary.needsPerson ? `${t('Needs a person')} ${summary.needsPerson}` : '',
    summary.autoConfirmOff ? `${t('Auto-confirm was off')} ${summary.autoConfirmOff}` : '',
  ].filter(Boolean);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="hist-sum" data-testid="deposit-summary">
        <span>
          <b>{won(summary.totalAmount)}</b>
          <span className="muted small">{t('Received')}</span>
        </span>
        <span>
          <b>{summary.count}</b>
          <span className="muted small">{t('Deposits')}</span>
        </span>
        <span>
          <b>{summary.matched}</b>
          <span className="muted small">{t('Matched')}</span>
        </span>
        <span>
          <b>{summary.noMatch}</b>
          <span className="muted small">{t('No match')}</span>
        </span>
      </div>
      {others.length ? <span className="muted small">{others.join(' · ')}</span> : null}
    </div>
  );
}

export function DepositRow({ deposit: d }: { deposit: Deposit }) {
  const status = depositStatus(d);
  const details = [
    d.matchKind ? t(MATCH_KIND[d.matchKind] ?? d.matchKind) : '',
    d.matchLevel ? t(MATCH_LEVEL[d.matchLevel] ?? d.matchLevel) : '',
    d.matchScore != null ? t('{score}% name', { score: d.matchScore }) : '',
    d.amountDiffers ? t('Amount differs') : '',
  ].filter(Boolean);
  return (
    <div className="list-row" data-testid="deposit-row" data-result={d.result}>
      <span className="grow" style={{ gap: 3 }}>
        <span className="row between" style={{ gap: 8 }}>
          <b style={{ fontSize: 17 }}>{won(d.amount)}</b>
          <span className="muted small">{clock(d.receivedAt)}</span>
        </span>
        {d.depositor ? (
          <span className="muted small">
            {t('Depositor')} {d.depositor}
          </span>
        ) : null}
        <span className="row wrap" style={{ gap: 6 }}>
          <span className={`pill ${status.tone}`}>{t(status.label)}</span>
          {d.matched ? (
            <span className="small" style={{ minWidth: 0 }}>
              {d.matched.clientName ? <b>{d.matched.clientName}</b> : null}
              {d.matched.clientName ? ' · ' : ''}
              {`${t('Matched order')} ${d.matched.kind === 'coupon' ? `${t('Coupon')} ` : ''}#${d.matched.receiptNo}`}
            </span>
          ) : null}
        </span>
        {details.length ? <span className="muted small">{details.join(' · ')}</span> : null}
      </span>
    </div>
  );
}

/** The day's rows, or the empty note. "Not a deposit" never reaches the screen. */
export function DepositList({ items }: { items: Deposit[] }) {
  const shown = items.filter(isDeposit);
  if (!shown.length)
    return (
      <div className="empty" data-testid="deposit-empty">
        {t('No bank deposits on this day.')}
      </div>
    );
  return (
    <div className="list">
      {shown.map((d) => (
        <DepositRow key={d.id} deposit={d} />
      ))}
    </div>
  );
}
