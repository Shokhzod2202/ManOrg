'use client';
import { useState } from 'react';
import { DepositList, DepositTotals } from '../../../components/deposit-history';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { ApiError, get } from '../../../lib/api';
import { type Deposit, type DepositDay, clampDay, shiftDay } from '../../../lib/deposits';
import { seoulDate } from '../../../lib/format';
import { t } from '../../../lib/i18n';
import { useLoad } from '../../../lib/use-load';

const PAGE = 50;
const url = (day: string, cursor?: string) =>
  `/checkout/bank-sms/history?date=${day}&limit=${PAGE}${cursor ? `&cursor=${cursor}` : ''}`;

/**
 * Decided 2026-12-13 (owner, issue #51): More → Transfer History. Every real bank deposit the
 * store's phone forwarded, one Seoul day at a time, matched or not, so the owner can see money
 * that came in even when no client logged a transfer. Read-only; store admins only (the server
 * checks checkout.manage). "Not a deposit" messages are never shown or counted.
 */
export default function TransferHistoryPage() {
  const today = seoulDate();
  const [day, setDay] = useState(today);
  const go = (next: string) => setDay(clampDay(next, today));
  const state = useLoad(() => get<DepositDay>(url(day)), [day]);
  // Pages after the first, for this day only.
  const [more, setMore] = useState<{ day: string; items: Deposit[]; cursor: string | null }>({
    day: '',
    items: [],
    cursor: null,
  });
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState<string | null>(null);
  const extra = more.day === day && state.data?.date === day ? more : null;

  const loadMore = async (first: DepositDay) => {
    const cursor = extra ? extra.cursor : first.nextCursor;
    if (!cursor) return;
    setMoreBusy(true);
    setMoreError(null);
    try {
      const page = await get<DepositDay>(url(day, cursor));
      setMore({
        day,
        items: [...(extra?.items ?? []), ...page.items],
        cursor: page.nextCursor,
      });
    } catch (e) {
      setMoreError(e instanceof ApiError ? e.message : t('Something went wrong. Try again.'));
    } finally {
      setMoreBusy(false);
    }
  };

  return (
    <div className="stack" data-testid="transfer-history">
      <PageHead
        title={t('Transfer History')}
        sub={t('Every bank deposit your phone forwarded, matched or not.')}
      />
      <div className="day-nav">
        <button
          type="button"
          className="ghost"
          aria-label={t('Day before')}
          onClick={() => go(shiftDay(day, -1))}
          data-testid="deposit-prev"
        >
          ‹
        </button>
        <input
          type="date"
          value={day}
          max={today}
          aria-label={t('Day')}
          onChange={(e) => e.target.value && go(e.target.value)}
          data-testid="deposit-day"
        />
        <button
          type="button"
          className="ghost"
          aria-label={t('Day after')}
          disabled={day >= today}
          onClick={() => go(shiftDay(day, 1))}
          data-testid="deposit-next"
        >
          ›
        </button>
      </div>
      {day !== today ? (
        <button type="button" className="link small" onClick={() => setDay(today)}>
          {t('Back to today')}
        </button>
      ) : null}
      <Loaded state={state}>
        {(d) => {
          const items = [...d.items, ...(extra?.items ?? [])];
          const cursor = extra ? extra.cursor : d.nextCursor;
          return (
            <div className="stack">
              <DepositTotals summary={d.summary} />
              <DepositList items={items} />
              {cursor ? (
                <div className="stack" style={{ alignItems: 'center' }}>
                  <span className="muted small">
                    {t('Showing {n} of {total}', { n: items.length, total: d.summary.count })}
                  </span>
                  <button
                    type="button"
                    className="ghost"
                    disabled={moreBusy}
                    onClick={() => void loadMore(d)}
                    data-testid="deposit-more"
                  >
                    {moreBusy ? t('Loading…') : t('Show more')}
                  </button>
                  <ErrorNote error={moreError} />
                </div>
              ) : null}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
