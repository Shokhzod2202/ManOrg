'use client';
import { type FormEvent, useState } from 'react';
import { get, post, put } from '../lib/api';
import { count, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { dayLabel, hm, hoursText, monthLabel } from '../lib/shift-days';
import { useAction, useLoad } from '../lib/use-load';
import { ConfirmDialog } from './confirm-dialog';
import { ErrorNote, Loaded } from './ui';

/**
 * Decided 2026-12-26 (owner): the store's hours as on the Bakery app's Work hours page. Hours come
 * from ended shifts only, never from the week plan. Admins log salary advances; hourly pay is for
 * owners only. Managers and staff read their own hours and advances.
 */
interface Advance {
  id: string;
  amount: number;
  paidOn: string;
  note: string | null;
  cancelledAt: string | null;
}
interface PersonHours {
  employee: { id: string; name: string };
  removedOn: string | null;
  minutes: number;
  daysWorked: number;
  unfinished: number;
  openSince: string[];
  days: { date: string; minutes: number; shifts: number }[];
  advances: { total: number; items: Advance[] };
  hourlyRate: number | null;
  laborCost: number | null;
}
interface Month {
  month: string;
  from: string;
  to: string;
  today: string;
  people: PersonHours[];
  totals: { minutes: number; advances: number };
}

const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
};

export function MonthHours() {
  const { org } = useSession();
  const admin = org?.role === 'admin';
  const owner = admin && org.owner;
  const [month, setMonth] = useState<string | null>(null);
  const data = useLoad(() => get<Month>(`/work-hours${month ? `?month=${month}` : ''}`), [month]);
  const [open, setOpen] = useState<string | null>(null);
  const shown = month ?? data.data?.month ?? null;
  const current = data.data?.today.slice(0, 7);
  // Never another month's hours under this month's name while they load.
  const stale = !!data.data && data.data.month !== shown;
  return (
    <section className="card stack" data-testid="hours">
      <div className="row between cal-nav">
        <button
          type="button"
          className="ghost"
          aria-label={t('Previous month')}
          disabled={!shown}
          onClick={() => shown && setMonth(shiftMonth(shown, -1))}
        >
          ‹
        </button>
        <b data-testid="hours-month">{shown ? monthLabel(`${shown}-01`) : '…'}</b>
        <button
          type="button"
          className="ghost"
          aria-label={t('Next month')}
          disabled={!shown || !current || shown >= current}
          onClick={() => shown && setMonth(shiftMonth(shown, 1))}
        >
          ›
        </button>
      </div>
      <Loaded
        state={stale ? { ...data, data: null, loading: data.loading || !data.error } : data}
        isEmpty={(d) => !d.people.length}
        empty={t('No hours this month yet.')}
      >
        {(d) => (
          <div className="stack">
            {admin ? (
              <div className="hours-sums">
                <span>
                  <span className="muted small">{t('Worked')}</span>
                  <b>{hoursText(d.totals.minutes)}</b>
                </span>
                <span>
                  <span className="muted small">{t('Salary advances')}</span>
                  <b>{won(d.totals.advances)}</b>
                </span>
              </div>
            ) : null}
            <span className="muted small">
              {t('Finished shifts only, by server time. Breaks are left out.')}
            </span>
            {d.people.map((p) => {
              const on = !admin || open === p.employee.id;
              return (
                <div key={p.employee.id} className="hours-person" data-testid="hours-person">
                  <button
                    type="button"
                    className="list-row as-button"
                    aria-expanded={on}
                    disabled={!admin}
                    onClick={() => setOpen(on ? null : p.employee.id)}
                  >
                    <span className="grow">
                      <b>
                        {p.removedOn
                          ? t('{name} (left)', { name: p.employee.name })
                          : p.employee.name}
                      </b>
                      <span className="muted small">
                        {count(p.daysWorked, 'day')}
                        {p.advances.total
                          ? ` · ${t('advances {amount}', { amount: won(p.advances.total) })}`
                          : ''}
                        {p.unfinished
                          ? ` ${t('· {unfinished} shift not ended', { unfinished: p.unfinished })}`
                          : ''}
                      </span>
                    </span>
                    <b className="nowrap">{hoursText(p.minutes)}</b>
                  </button>
                  {on ? (
                    <div className="stack hours-detail">
                      <Days person={p} />
                      <Advances person={p} month={d} admin={admin} onChanged={data.reload} />
                      {owner ? <HourlyPay person={p} onChanged={data.reload} /> : null}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Loaded>
    </section>
  );
}

function Days({ person: p }: { person: PersonHours }) {
  return (
    <div className="hours-block">
      <b>{t('Days worked')}</b>
      {p.days.length ? null : (
        <span className="muted small">{t('No finished shifts this month.')}</span>
      )}
      {p.days.map((d) => (
        <div key={d.date} className="hours-line">
          <span>
            {dayLabel(d.date)}
            {d.shifts > 1 ? (
              <span className="muted small"> · {t('{n} shifts', { n: d.shifts })}</span>
            ) : null}
          </span>
          <b>{hoursText(d.minutes)}</b>
        </div>
      ))}
      {p.openSince.map((at) => (
        <span key={at} className="small cal-flag">
          {t('Not ended: started {date} {time}. It counts once ended.', {
            date: dayLabel(new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' })),
            time: hm(at),
          })}
        </span>
      ))}
    </div>
  );
}

function Advances({
  person: p,
  month,
  admin,
  onChanged,
}: {
  person: PersonHours;
  month: Month;
  admin: boolean;
  onChanged: () => void;
}) {
  const inMonth = month.today >= month.from && month.today <= month.to;
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(inMonth ? month.today : month.to);
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState<Advance | 'new' | null>(null);
  const act = useAction();
  const value = Math.round(Number(amount));
  const name = p.employee.name;

  async function confirm() {
    const ok = await act.run(async () => {
      if (asking === 'new')
        await post('/salary-advances', {
          employeeId: p.employee.id,
          amount: value,
          paidOn,
          ...(note.trim() ? { note: note.trim() } : {}),
        });
      else if (asking) await post(`/salary-advances/${asking.id}/cancel`, {});
      return true;
    });
    setAsking(null);
    if (!ok) return;
    if (asking === 'new') {
      setAmount('');
      setNote('');
    }
    onChanged();
  }

  return (
    <div className="hours-block" data-testid="advances">
      <b>{t('Salary advances')}</b>
      {p.advances.items.length ? null : (
        <span className="muted small">{t('No advances this month.')}</span>
      )}
      {p.advances.items.map((a) => (
        <div key={a.id} className="hours-line" data-testid="advance">
          <span>
            {dayLabel(a.paidOn)}
            {a.note ? <span className="muted small"> · {a.note}</span> : null}
            {a.cancelledAt ? <span className="muted small"> · {t('cancelled')}</span> : null}
          </span>
          {a.cancelledAt ? <s className="muted">{won(a.amount)}</s> : <b>{won(a.amount)}</b>}
          {admin && !a.cancelledAt ? (
            <button
              type="button"
              className="ghost"
              aria-label={t('Cancel the {amount} advance of {date}', {
                amount: won(a.amount),
                date: dayLabel(a.paidOn),
              })}
              onClick={() => setAsking(a)}
            >
              ✕
            </button>
          ) : null}
        </div>
      ))}
      {admin ? (
        <form
          className="stack"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            if (value > 0) setAsking('new');
          }}
        >
          <div className="two-fields">
            <label>
              {t('Amount (₩)')}
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={100_000_000}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            <label>
              {t('Day the money was sent')}
              <input
                type="date"
                value={paidOn}
                max={month.today}
                onChange={(e) => e.target.value && setPaidOn(e.target.value)}
              />
            </label>
          </div>
          <label>
            {t('Note (optional)')}
            <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button className="ghost" disabled={act.busy || !(value > 0)}>
            {t('Log advance')}
          </button>
        </form>
      ) : null}
      <ErrorNote error={act.error} />
      {asking ? (
        <ConfirmDialog
          title={asking === 'new' ? t('Log this advance?') : t('Cancel this advance?')}
          line={
            asking === 'new'
              ? `${name} · ${won(value)} · ${dayLabel(paidOn)}`
              : `${name} · ${won(asking.amount)} · ${dayLabel(asking.paidOn)}`
          }
          detail={
            asking === 'new'
              ? t('{name} sees it in My hours.', { name })
              : t('It stays listed as cancelled and no longer counts.')
          }
          confirmLabel={asking === 'new' ? t('Log advance') : t('Cancel advance')}
          busy={act.busy}
          onConfirm={() => void confirm()}
          onCancel={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}

/** What an hour of this person's work is paid, from now on; past days keep the pay they had. */
function HourlyPay({ person: p, onChanged }: { person: PersonHours; onChanged: () => void }) {
  const [value, setValue] = useState(p.hourlyRate === null ? '' : String(p.hourlyRate));
  const [saved, setSaved] = useState(false);
  const act = useAction();
  const next = Math.round(Number(value));
  return (
    <form
      className="hours-block"
      data-testid="hourly-pay"
      onSubmit={async (e) => {
        e.preventDefault();
        setSaved(false);
        const ok = await act.run(async () => {
          await put(`/employees/${p.employee.id}/hourly-rate`, { hourlyRate: next });
          return true;
        });
        if (!ok) return;
        setSaved(true);
        onChanged();
      }}
    >
      <b>{t('Hourly pay')}</b>
      <span className="muted small">{t('Only owners see this.')}</span>
      <div className="punch-row">
        <label>
          {t('Won per hour')}
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={10_000_000}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
            }}
          />
        </label>
        <button
          className="ghost"
          disabled={act.busy || !value.trim() || !(next >= 0) || next === p.hourlyRate}
        >
          {t('Save')}
        </button>
      </div>
      {p.laborCost === null ? null : (
        <span className="small">
          {t('This month: {amount} for {hours}', {
            amount: won(p.laborCost),
            hours: hoursText(p.minutes),
          })}
        </span>
      )}
      {saved ? (
        <span className="small punch-done" role="status">
          {t('Saved. It applies from now on.')}
        </span>
      ) : null}
      <ErrorNote error={act.error} />
    </form>
  );
}
