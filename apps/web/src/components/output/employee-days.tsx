'use client';

import { useState } from 'react';
import { formatDate, formatMinutes, type Schemas, today } from '../../lib/api';
import { getLocale, INTL, t } from '../../lib/i18n';
import {
  monthRange,
  oneDecimal,
  outputMonth,
  pace,
  paceText,
  perHour,
  shiftMonth,
} from '../../lib/output-days';
import { useApi } from '../../lib/use-api';
import { Empty, ErrorBox, Loading } from '../ui';
import { localDate } from '../../lib/dates';

/**
 * Decided 2026-11-28: one employee's output day by day for a month, newest first: what they made
 * (personal and their share of team work), hours worked (punch cards, finished shifts), expected
 * time, pace, pieces per hour and cleaning, with the month's totals on top.
 */
export function EmployeeDays({
  employeeId,
  onBack,
  title,
  onEdit,
}: {
  employeeId: string;
  /** Admins (decided 2026-12-06): log or correct this person's output for a day. */
  onEdit?: (date: string) => void;
  /** Leave out on the person's own page (decided 2026-11-28: Output history). */
  onBack?: () => void;
  title?: string;
}) {
  const [month, setMonth] = useState(today().slice(0, 7));
  // Decided 2026-11-28: search the month's days by product.
  const [q, setQ] = useState('');
  const { from, to } = monthRange(month);
  const out = useApi<Schemas['OutputHistory']>(
    `/output?employee_id=${employeeId}&from=${from}&to=${to}`,
  );
  const hours = useApi<Schemas['WorkHoursMonth']>(
    `/work-hours?month=${month}&employee_id=${employeeId}`,
  );
  const { days, shown, query, found, total, ...of } = outputMonth(
    out.data?.days ?? [],
    hours.data?.people[0]?.days ?? [],
    q,
  );
  const loading = (out.loading && !out.data) || (hours.loading && !hours.data);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="viewbar">
        {onBack ? (
          <button type="button" className="btn ghost small-btn" onClick={onBack}>
            ← {t('All employees')}
          </button>
        ) : null}
        <div className="month-switch">
          <button
            className="btn ghost"
            aria-label={t('Previous month')}
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            ‹
          </button>
          <b>{monthLabel(month)}</b>
          <button
            className="btn ghost"
            aria-label={t('Next month')}
            disabled={month >= today().slice(0, 7)}
            onClick={() => setMonth(shiftMonth(month, 1))}
          >
            ›
          </button>
        </div>
        {onEdit ? (
          <button
            type="button"
            className="btn small-btn"
            onClick={() => onEdit(today())}
            data-testid="log-output-for"
          >
            {t('Log output')}
          </button>
        ) : null}
      </div>
      {loading ? <Loading /> : null}
      <ErrorBox error={out.error ?? hours.error} onRetry={out.reload} />
      {out.data && !loading ? (
        <>
          <section className="card day-summary">
            <h2>{title ?? out.data.employee.name}</h2>
            <div className="day-stats">
              <Stat label={t('Days')} value={String(days.length)} />
              <Stat label={t('Items')} value={String(total.items)} />
              <Stat label={t('Worked')} value={formatMinutes(total.worked)} />
              <Stat label={t('Expected')} value={formatMinutes(total.expected)} />
              <Stat label={t('Pace')} value={paceText(of.pace)} />
              <Stat label={t('Items per hour')} value={of.perHour} />
              <Stat label={t('Cleaning')} value={t('{n} min', { n: total.cleaning })} />
            </div>
            <span className="muted small">
              {t(
                'Pace is the expected time for what was made ÷ the time worked (cleaning left out); 100% is on pace.',
              )}
            </span>
            {of.untimed ? (
              <span className="hint-bad">
                {of.untimed === 1
                  ? t('1 day with output has no finished shift and is left out of pace.')
                  : t('{n} days with output have no finished shift and are left out of pace.', {
                      n: of.untimed,
                    })}
              </span>
            ) : null}
          </section>
          <input
            className="input"
            type="search"
            placeholder={t('Search products')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            aria-label={t('Search products')}
          />
          {query ? (
            <span className="muted small" data-testid="search-found">
              {t('{n} pieces on {d} days', {
                n: found,
                d: shown.length,
              })}
            </span>
          ) : null}
          {!days.length ? <Empty>{t('No output this month.')}</Empty> : null}
          {days.length && !shown.length ? <Empty>{t('No product matches.')}</Empty> : null}
          {shown.map((d) => {
            const dayPace = pace(d.expectedMinutes, d.worked, d.cleaningMinutes);
            return (
              <section key={d.date} className="card day-card" data-testid="output-day">
                <div className="row between wrap">
                  <h3 className="day-title">
                    {formatDate(d.date)}
                    {d.date === today() ? (
                      <span className="muted small"> · {t('today')}</span>
                    ) : null}
                  </h3>
                  <span className="row" style={{ gap: 6 }}>
                    <span
                      className={
                        dayPace == null ? 'pill' : dayPace >= 100 ? 'pill ok' : 'pill warn'
                      }
                    >
                      {t('Pace')} {paceText(dayPace)}
                    </span>
                    {onEdit ? (
                      <button
                        type="button"
                        className="btn ghost small-btn"
                        onClick={() => onEdit(d.date)}
                        data-testid="edit-output-day"
                      >
                        {t('Edit')}
                      </button>
                    ) : null}
                  </span>
                </div>
                <div className="day-stats">
                  <Stat label={t('Items')} value={String(oneDecimal(d.creditedQuantity))} />
                  <Stat label={t('Worked')} value={formatMinutes(d.worked)} />
                  <Stat
                    label={t('Expected')}
                    value={formatMinutes(Math.round(d.expectedMinutes))}
                  />
                  <Stat label={t('Items per hour')} value={perHour(d.creditedQuantity, d.worked)} />
                  <Stat label={t('Cleaning')} value={t('{n} min', { n: d.cleaningMinutes })} />
                </div>
                {d.worked === 0 && (d.personal.length || d.team.length) ? (
                  <span className="hint-bad">
                    {t('No finished shift this day: hours count once the shift is ended.')}
                  </span>
                ) : null}
                {d.personal.length || d.team.length ? (
                  <ul className="batch-list">
                    {d.personal.map((l) => (
                      <li key={`p${l.productId}`}>
                        <span>
                          {l.name}
                          <EnteredBy by={l.enteredBy} />
                        </span>
                        <b>{l.quantity}</b>
                      </li>
                    ))}
                    {d.team.map((l) => (
                      <li key={`t${l.team.id}${l.productId}`}>
                        <span>
                          {l.name}{' '}
                          <span className="muted small">
                            · {t('team {team}: {n} in all', { team: l.team.name, n: l.quantity })}
                          </span>
                          <EnteredBy by={l.enteredBy} />
                        </span>
                        <b>{l.creditedQuantity}</b>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="muted small">{t('Nothing logged.')}</span>
                )}
              </section>
            );
          })}
          {/* Scroll on into the month before. */}
          <button
            type="button"
            className="btn ghost"
            style={{ alignSelf: 'center' }}
            onClick={() => {
              setMonth(shiftMonth(month, -1));
              window.scrollTo({ top: 0 });
            }}
          >
            ‹ {monthLabel(shiftMonth(month, -1))}
          </button>
        </>
      ) : null}
    </div>
  );
}

/** Decided 2026-12-06: a number an admin logged or changed says who. */
function EnteredBy({ by }: { by: { name: string } | null | undefined }) {
  return by ? (
    <span className="muted small" data-testid="entered-by">
      {' '}
      · {t('by {name}', { name: by.name })}
    </span>
  ) : null;
}

export function Stat({ label, value }: { label: string; value: string }) {
  return (
    <span className="stat">
      <span className="muted small">{label}</span>
      <b>{value}</b>
    </span>
  );
}

export const monthLabel = (month: string) =>
  localDate(new Date(`${month}-01T00:00:00Z`), INTL[getLocale()], {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
