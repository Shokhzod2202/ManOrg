'use client';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { post } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction } from '../lib/use-load';

export interface ClientMembership {
  on: boolean;
  days: number;
  until: string | null;
  /** Won that would go back if the store ended it now. */
  unused: number;
}

/**
 * Decided 2026-12-30: a client's membership at this store. Admins give one free or end one early;
 * both need a reason and the client is told. Shown once the store uses memberships.
 */
export function ClientMembershipCard({
  admin,
  userId,
  membership: m,
  onChanged,
}: {
  admin: boolean;
  userId: string;
  membership: ClientMembership | undefined;
  onChanged: () => void;
}) {
  const [mode, setMode] = useState<'give' | 'end' | null>(null);
  const [days, setDays] = useState('');
  const [reason, setReason] = useState('');
  const act = useAction();
  if (!m || (!m.on && !m.until)) return null;
  const save = async () => {
    const path = `/checkout/clients/${userId}/membership`;
    const ok = await act.run(() =>
      mode === 'end'
        ? post(`${path}/end`, { reason: reason.trim() })
        : post(path, { days: Number(days || m.days), reason: reason.trim() }),
    );
    if (!ok) return;
    setMode(null);
    setReason('');
    setDays('');
    onChanged();
  };
  return (
    <div className="card stack" data-testid="client-membership">
      <div className="row between">
        <b>{t('Membership')}</b>
        <span className={m.until ? 'pill ok' : 'muted small'}>
          {m.until ? t('Until {date}', { date: shortDate(m.until) }) : t('Not a member')}
        </span>
      </div>
      {!admin ? null : mode ? (
        <div className="stack">
          {mode === 'give' ? (
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={366}
              step={1}
              aria-label={t('Lasts (days)')}
              placeholder={t('{n} days', { n: m.days })}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              data-testid="membership-days"
            />
          ) : (
            <span className="small">
              {m.unused > 0
                ? t('{amount} for the unused days goes back to the client’s coupon balance.', {
                    amount: won(m.unused),
                  })
                : t('It was given free, so no money goes back.')}
            </span>
          )}
          <input
            placeholder={t('Reason, the client sees it when it ends')}
            aria-label={t('Reason')}
            maxLength={200}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            data-testid="membership-reason"
          />
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              disabled={act.busy || !reason.trim()}
              onClick={() => void save()}
              data-testid="membership-save"
            >
              {mode === 'give' ? t('Give membership') : t('End membership')}
            </button>
            <button type="button" className="ghost" onClick={() => setMode(null)}>
              {t('Cancel')}
            </button>
          </div>
        </div>
      ) : (
        <div className="row" style={{ gap: 8 }}>
          {m.on ? (
            <button
              type="button"
              className="ghost"
              onClick={() => setMode('give')}
              data-testid="membership-give"
            >
              {t('Give free days')}
            </button>
          ) : null}
          {m.until ? (
            <button
              type="button"
              className="ghost"
              onClick={() => setMode('end')}
              data-testid="membership-end"
            >
              {t('End early')}
            </button>
          ) : null}
        </div>
      )}
      <ErrorNote error={act.error} />
    </div>
  );
}
