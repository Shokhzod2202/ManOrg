'use client';

import { useState } from 'react';
import { get, post } from '../lib/api';
import { seoulDate, won } from '../lib/format';
import { intl, mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { CallClient } from './client-phone';
import { ErrorNote, Loaded } from './ui';

type Period = 'day' | 'week' | 'month';
type Filter = 'all' | 'to_glance' | 'on_hold' | 'waiting' | 'approved' | 'rejected';
type State = 'waiting' | 'to_glance' | 'on_hold' | 'approved' | 'rejected' | 'cancelled';

export interface CouponItem {
  id: string;
  receiptNo: string;
  client: { userId: string; name: string };
  price: number;
  value: number;
  status: string;
  state: State;
  sentAt: string | null;
  senderName: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  rejectReason: string | null;
  autoApproved: boolean;
  glancedAt: string | null;
  held: { at: string; by: string | null; note: string } | null;
  amountDiffers: boolean;
  sms: {
    amount: number | null;
    depositor: string | null;
    receivedAt: string;
    matchKind: string | null;
    matchScore: number | null;
  } | null;
  proof: { url: string; type: string } | null;
}

interface CouponOrders {
  period: Period;
  day: string;
  from: string;
  to: string;
  items: CouponItem[];
  summary: {
    bought: number;
    received: number;
    valueGiven: number;
    used: number;
    unused: number;
    rejected: number;
  };
  open: { toGlance: number; onHold: number; waiting: number };
}

const PERIODS: { id: Period; label: string }[] = [
  { id: 'day', label: mark('Day') },
  { id: 'week', label: mark('Week') },
  { id: 'month', label: mark('Month') },
];

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: mark('All') },
  { id: 'approved', label: mark('Approved') },
  { id: 'rejected', label: mark('Rejected') },
];

/** Paid and Cancelled get different colours (owner plan, 2026-12-24). */
const STATE: Record<State, { label: string; cls: string }> = {
  waiting: { label: mark('Waiting for a check'), cls: 'grey' },
  to_glance: { label: mark('To glance at'), cls: 'warn' },
  on_hold: { label: mark('On hold'), cls: 'bad' },
  approved: { label: mark('Approved'), cls: 'ok' },
  rejected: { label: mark('Rejected'), cls: 'bad' },
  cancelled: { label: mark('Cancelled'), cls: 'grey' },
};

const clock = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString(intl(), {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Seoul',
      })
    : '';

const shortDay = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(intl(), {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

/** Moves a day by a whole period. */
export function shiftPeriod(day: string, period: Period, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  if (period === 'month') {
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() + n);
  } else {
    d.setUTCDate(d.getUTCDate() + n * (period === 'week' ? 7 : 1));
  }
  return d.toISOString().slice(0, 10);
}

/**
 * Decided 2026-12-24 (owner): coupon purchases apart from purchase transfers. Coupons a bank
 * SMS approved wait in "To glance at" until someone taps "Looks right" or "Something's wrong";
 * below is the history by day, week or month with the money received, the coupon value given, and
 * the coupon money used and still unused.
 */
export function CouponPurchases({ onChange }: { onChange?: () => void } = {}) {
  const today = seoulDate();
  const [period, setPeriod] = useState<Period>('day');
  const [day, setDay] = useState(today);
  const [filter, setFilter] = useState<Filter>('all');
  const history = useLoad(
    () => get<CouponOrders>(`/checkout/coupon-orders?period=${period}&day=${day}&filter=${filter}`),
    [period, day, filter],
  );
  const glance = useLoad(() => get<CouponOrders>('/checkout/coupon-orders?filter=to_glance'), []);
  const held = useLoad(() => get<CouponOrders>('/checkout/coupon-orders?filter=on_hold'), []);
  const reload = async () => {
    await Promise.all([history.reload(), glance.reload(), held.reload()]);
    onChange?.();
  };
  const open = [...(glance.data?.items ?? []), ...(held.data?.items ?? [])];
  const latest = shiftPeriod(day, period, 1) > today;

  return (
    <section className="stack" data-testid="coupon-purchases">
      <h2>{t('Coupon purchases')}</h2>
      {open.length ? (
        <div className="card stack" data-testid="coupon-glance">
          <div className="row between">
            <b>{t('To glance at')}</b>
            <span className="badge-count">{open.length}</span>
          </div>
          <p className="muted small">
            {t(
              'A bank message approved these on their own. Compare each with your bank app. Nothing here takes coupon money back.',
            )}
          </p>
          {open.map((i) => (
            <CouponRow key={i.id} item={i} onChange={reload} flat />
          ))}
        </div>
      ) : glance.data && held.data ? (
        <p className="muted small" data-testid="coupon-glance-empty">
          {t('Nothing to glance at. Every coupon a bank message approved has been looked at.')}
        </p>
      ) : null}

      <div className="seg" role="tablist" aria-label={t('Period')}>
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={period === p.id}
            className={period === p.id ? 'on' : ''}
            onClick={() => setPeriod(p.id)}
            data-testid={`coupon-period-${p.id}`}
          >
            {t(p.label)}
          </button>
        ))}
      </div>
      <div className="day-nav">
        <button
          type="button"
          className="ghost"
          aria-label={t('Earlier')}
          onClick={() => setDay(shiftPeriod(day, period, -1))}
          data-testid="coupon-prev"
        >
          ‹
        </button>
        <span data-testid="coupon-range" style={{ flex: 1, textAlign: 'center' }}>
          {history.data
            ? history.data.from === history.data.to
              ? shortDay(history.data.from)
              : `${shortDay(history.data.from)} – ${shortDay(history.data.to)}`
            : ''}
        </span>
        <button
          type="button"
          className="ghost"
          aria-label={t('Later')}
          disabled={latest}
          onClick={() => setDay(latest ? today : shiftPeriod(day, period, 1))}
          data-testid="coupon-next"
        >
          ›
        </button>
      </div>
      {day !== today ? (
        <button type="button" className="link small" onClick={() => setDay(today)}>
          {t('Back to today')}
        </button>
      ) : null}
      {history.data ? (
        <div className="hist-sum" data-testid="coupon-summary">
          <span>
            <b>{won(history.data.summary.received)}</b>
            <span className="muted small">
              {t('Received · {n} coupons', { n: history.data.summary.bought })}
            </span>
          </span>
          <span>
            <b>{won(history.data.summary.valueGiven)}</b>
            <span className="muted small">{t('Value given')}</span>
          </span>
          <span>
            <b>{won(history.data.summary.used)}</b>
            <span className="muted small">{t('Used')}</span>
          </span>
          <span>
            <b>{won(history.data.summary.unused)}</b>
            <span className="muted small">{t('Still unused')}</span>
          </span>
        </div>
      ) : null}
      <p className="muted small">
        {t(
          'Received and value given count coupons approved in this period. Used is coupon money spent in this period; still unused is what clients hold today.',
        )}
      </p>
      <div className="chips" role="group" aria-label={t('Show')}>
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`chip-btn${filter === f.id ? ' on' : ''}`}
            onClick={() => setFilter(f.id)}
            data-testid={`coupon-filter-${f.id}`}
          >
            {t(f.label)}
          </button>
        ))}
      </div>
      <Loaded
        state={history}
        isEmpty={(d) => !d.items.length}
        empty={t('No coupons were bought in this period.')}
      >
        {(d) => (
          <div className="stack">
            {d.items.map((i) => (
              <CouponRow key={i.id} item={i} onChange={reload} />
            ))}
          </div>
        )}
      </Loaded>
    </section>
  );
}

function CouponRow({
  item: i,
  onChange,
  flat = false,
}: {
  item: CouponItem;
  onChange: () => Promise<void>;
  /** Inside the To glance at card: no card of its own, a line above instead. */
  flat?: boolean;
}) {
  const act = useAction();
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const send = async (result: 'looks_right' | 'something_wrong') => {
    const ok = await act.run(() =>
      post(`/checkout/coupon-orders/${i.id}/glance`, {
        result,
        ...(result === 'something_wrong' ? { note } : {}),
      }),
    );
    if (ok) {
      setAsking(false);
      setNote('');
      await onChange();
    }
  };
  const state = STATE[i.state];
  const canGlance = i.state === 'to_glance' || i.state === 'on_hold';
  return (
    <div
      className={flat ? 'stack coupon-flat' : 'card stack hist-row'}
      data-testid="coupon-row"
      data-state={i.state}
    >
      <div className="row between">
        <div style={{ minWidth: 0 }}>
          <b>{i.client.name}</b>
          <CallClient userId={i.client.userId} />
          <div className="muted small">
            {t('Coupon {value}', { value: won(i.value) })} ·{' '}
            {t('sent {time}', { time: clock(i.sentAt) })}
          </div>
        </div>
        <b style={{ fontSize: 18 }}>{won(i.price)}</b>
      </div>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className={`pill ${state.cls}`}>{t(state.label)}</span>
        {i.autoApproved ? (
          <span className="pill grey">
            {i.glancedAt ? t('Bank message · looked at') : t('Bank message')}
          </span>
        ) : null}
      </div>
      {i.sms ? (
        <div className="sender-line" data-testid="coupon-sms">
          <span className="muted small">{t('Bank message')}</span>
          <span>
            {i.sms.depositor ?? '—'} · {i.sms.amount === null ? '—' : won(i.sms.amount)} ·{' '}
            {clock(i.sms.receivedAt)}
          </span>
        </div>
      ) : i.senderName ? (
        <div className="sender-line">
          <span className="muted small">{t('Sender name')}</span>
          <span>{i.senderName}</span>
        </div>
      ) : null}
      {i.amountDiffers && i.sms?.amount != null ? (
        <span className="pill warn">
          {t('Paid {paid} for {total}', { paid: won(i.sms.amount), total: won(i.price) })}
        </span>
      ) : null}
      {i.held ? (
        <span className="small" data-testid="coupon-held">
          {t('On hold by {name}: “{note}”', { name: i.held.by ?? '', note: i.held.note })}
        </span>
      ) : null}
      {i.reviewedBy || i.rejectReason ? (
        <span className="muted small">
          {i.reviewedBy
            ? t('{name} decided at {time}', { name: i.reviewedBy, time: clock(i.reviewedAt) })
            : ''}
          {i.rejectReason ? ` · “${i.rejectReason}”` : ''}
        </span>
      ) : null}
      {i.proof ? (
        <a className="small" href={i.proof.url} target="_blank" rel="noreferrer">
          {t('See the transfer screenshot')}
        </a>
      ) : null}
      {canGlance ? (
        asking ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void send('something_wrong');
            }}
          >
            <input
              autoFocus
              required
              maxLength={300}
              placeholder={t('What looks wrong? e.g. The bank shows a smaller amount')}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              data-testid="coupon-hold-note"
            />
            <div className="row">
              <button disabled={act.busy} data-testid="coupon-hold-confirm">
                {t('Put on hold')}
              </button>
              <button type="button" className="ghost" onClick={() => setAsking(false)}>
                {t('Back')}
              </button>
            </div>
          </form>
        ) : (
          <div className="row wrap">
            <button
              type="button"
              disabled={act.busy}
              onClick={() => void send('looks_right')}
              data-testid="coupon-looks-right"
            >
              {t('Looks right')}
            </button>
            {i.state === 'to_glance' ? (
              <button
                type="button"
                className="ghost"
                onClick={() => setAsking(true)}
                data-testid="coupon-something-wrong"
              >
                {t('Something’s wrong')}
              </button>
            ) : null}
          </div>
        )
      ) : null}
      <ErrorNote error={act.error} />
    </div>
  );
}
