'use client';
import Link from 'next/link';
import { type ReactNode, useState } from 'react';
import { ErrorNote } from './ui';
import { get, put } from '../lib/api';
import { weekday } from '../lib/format';
import { useSmartDefaults } from '../lib/habits';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

interface Reminders {
  version: number;
  time: string;
  order: { on: boolean; weekdays: number[] };
  pay: { on: boolean; day: number };
  taxInvoice: { on: boolean; day: number };
  /** The weekday the store orders here most; null when it is not clear yet. */
  usualWeekday: number | null;
}
/** Monday first, as the store reads its week. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/**
 * Decided 2026-12-29 (owner, issue 167): the store's own reminders about one supplier, the same for
 * Manual and connected ones. All start off; nothing is ordered or paid by them.
 */
export function SupplierReminders({
  kind,
  supplierId,
}: {
  kind: 'manual' | 'connected';
  supplierId: string;
}) {
  const path = `/market/supplier-reminders/${kind}/${supplierId}`;
  const state = useLoad(() => get<Reminders>(path), [path]);
  const [saved, setSaved] = useState(false);
  // An answer this screen cannot read hides the card; it never takes the settings down with it.
  if (!state.data?.order) return state.error ? <ErrorNote error={state.error} /> : null;
  return (
    <Editor
      key={state.data.version}
      r={state.data}
      path={path}
      saved={saved}
      onChange={() => setSaved(false)}
      onSaved={(next) => {
        state.setData(next);
        setSaved(true);
      }}
    />
  );
}

function Editor({
  r,
  path,
  saved,
  onChange,
  onSaved,
}: {
  r: Reminders;
  path: string;
  saved: boolean;
  onChange: () => void;
  onSaved: (r: Reminders) => void;
}) {
  const smart = useSmartDefaults();
  const [v, setV] = useState(r);
  const [guessed, setGuessed] = useState(false);
  const act = useAction();
  const change = (next: Partial<Reminders>) => {
    setV({ ...v, ...next });
    onChange();
  };
  const { order, pay, taxInvoice } = v;
  const any = order.on || pay.on || taxInvoice.on;
  const dirty = JSON.stringify(v) !== JSON.stringify(r);
  /** Switching it on starts from the day the store usually orders; it can be changed before Save. */
  const switchOrder = (on: boolean) => {
    const guess = on && !order.weekdays.length && smart ? r.usualWeekday : null;
    setGuessed(guess !== null);
    change({ order: { on, weekdays: guess !== null ? [guess] : order.weekdays } });
  };
  const toggleDay = (d: number) => {
    setGuessed(false);
    const weekdays = order.weekdays.includes(d)
      ? order.weekdays.filter((x) => x !== d)
      : [...order.weekdays, d].sort();
    change({ order: { ...order, weekdays } });
  };
  const save = () =>
    act.run(async () => {
      onSaved(
        await put<Reminders>(path, {
          version: r.version,
          time: v.time,
          order,
          pay,
          taxInvoice,
        }),
      );
    });

  return (
    <section className="card stack" data-testid="supplier-reminders">
      <h2 style={{ margin: 0 }}>{t('Reminders')}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {t('Only you are told. Nothing is ordered or paid by itself.')}
      </p>
      <Row
        label={t('Remind me to order')}
        on={order.on}
        onSwitch={switchOrder}
        note={
          guessed
            ? t('Starts on the day you usually order. Change it if you like.')
            : t('Not sent on a day you already ordered here.')
        }
        testId="remind-order"
      >
        <div className="week-days" role="group" aria-label={t('Days')}>
          {WEEK.map((d) => (
            <button
              key={d}
              type="button"
              className={order.weekdays.includes(d) ? 'chip on' : 'chip'}
              aria-pressed={order.weekdays.includes(d)}
              onClick={() => toggleDay(d)}
            >
              {weekday(d)}
            </button>
          ))}
        </div>
      </Row>
      <Row
        label={t('Remind me to pay')}
        on={pay.on}
        onSwitch={(on) => change({ pay: { ...pay, on } })}
        note={t('Only when you owe something.')}
        testId="remind-pay"
      >
        <DayOfMonth value={pay.day} onPick={(day) => change({ pay: { ...pay, day } })} />
      </Row>
      <Row
        label={t('Ask for the tax invoice')}
        on={taxInvoice.on}
        onSwitch={(on) => change({ taxInvoice: { ...taxInvoice, on } })}
        note={t('Only when last month’s is not under Tax invoices yet.')}
        testId="remind-tax"
      >
        <DayOfMonth
          value={taxInvoice.day}
          onPick={(day) => change({ taxInvoice: { ...taxInvoice, day } })}
        />
      </Row>
      {any ? (
        <label className="row between">
          <span>{t('Time')}</span>
          <input
            type="time"
            style={{ width: 'auto' }}
            value={v.time}
            onChange={(e) => change({ time: e.target.value })}
          />
        </label>
      ) : null}
      <p className="muted small" style={{ margin: 0 }}>
        {t('Sent in the app and on Telegram.')}{' '}
        <Link href="/app/organization/notifications">{t('Choose who gets them')}</Link>
      </p>
      <ErrorNote error={act.error} />
      {saved && !dirty ? <p className="notice ok">{t('Saved')}</p> : null}
      {dirty ? (
        <button
          type="button"
          disabled={act.busy || !v.time || (order.on && !order.weekdays.length)}
          onClick={() => void save()}
          data-testid="reminders-save"
        >
          {t('Save')}
        </button>
      ) : null}
    </section>
  );
}

function Row({
  label,
  on,
  onSwitch,
  note,
  testId,
  children,
}: {
  label: string;
  on: boolean;
  onSwitch: (on: boolean) => void;
  note: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <div className="stack" style={{ gap: 6 }} data-testid={testId}>
      <label className="switch-row">
        <span>{label}</span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => onSwitch(e.target.checked)}
        />
      </label>
      {on ? (
        <>
          {children}
          <span className="muted small">{note}</span>
        </>
      ) : null}
    </div>
  );
}

function DayOfMonth({ value, onPick }: { value: number; onPick: (day: number) => void }) {
  return (
    <label className="row between">
      <span>{t('Day of the month')}</span>
      <select style={{ width: 'auto' }} value={value} onChange={(e) => onPick(+e.target.value)}>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
          <option key={d} value={d}>
            {d === 31 ? t('Last day') : d}
          </option>
        ))}
      </select>
    </label>
  );
}
