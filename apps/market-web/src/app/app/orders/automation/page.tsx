'use client';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../components/ui';
import { get, put } from '../../../../lib/api';
import { won } from '../../../../lib/format';
import { t } from '../../../../lib/i18n';
import { useAction, useLoad } from '../../../../lib/use-load';

interface StoreRow {
  contractor: { id: string; name: string };
  autoConfirm: boolean;
  autoConfirmMax: number | null;
  promptedFor: string | null;
}
/**
 * Decided 2026-12-14 (owner): `daysBefore` the delivery day; null: last day to order. On the
 * delivery day itself (0) the message is "your delivery is today", to stores with an order.
 */
interface Reminder {
  daysBefore: number | null;
  time: string;
}
interface Automation {
  prompt: { version: number; enabled: boolean; time: string; reminders: Reminder[] };
  stores: StoreRow[];
}
const MAX_REMINDERS = 5;
const MAX_DAYS = 14;
/** The select's value for a reminder: 'last' or the number of days before. */
const LAST = 'last';
/** One reminder per line on a phone: when, time, remove. */
const ROW = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 1fr) minmax(6.5rem, auto) 44px',
  gap: '0.5rem',
  alignItems: 'center',
} as const;

/**
 * Decided 2026-12-10 (owner): a distributor asks stores to order on the last day to order, and
 * confirms trusted stores' orders at once up to a limit.
 * Decided 2026-12-14 (owner): several reminders, like calendar alerts, each some days before the
 * delivery day (or on the last day to order) at its own time.
 */
export default function OrderAutomationPage() {
  const s = useLoad(() => get<Automation>('/order-automation'));
  const [saved, setSaved] = useState(false);
  const done = (next: Automation) => {
    s.setData(next);
    setSaved(true);
  };
  return (
    <div className="stack" data-testid="order-automation">
      <PageHead
        title={t('Order automation')}
        sub={t('Ask stores to order, and confirm trusted stores at once.')}
      />
      {saved ? <p className="notice ok">{t('Saved')}</p> : null}
      <Loaded state={s}>
        {(v) => (
          <>
            <Prompt key={v.prompt.version} p={v.prompt} onSaved={done} />
            <section className="card stack">
              <h2>{t('Confirm orders at once')}</h2>
              <p className="muted small">
                {t(
                  'For stores you trust: their orders are confirmed when placed, up to the amount you set. Bigger orders wait for you.',
                )}
              </p>
              {v.stores.length === 0 ? (
                <p className="muted">{t('No stores yet.')}</p>
              ) : (
                <div className="list">
                  {v.stores.map((row) => (
                    <AutoConfirm
                      key={`${row.contractor.id}${row.autoConfirm}${row.autoConfirmMax}`}
                      row={row}
                      onSaved={done}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </Loaded>
    </div>
  );
}

function Prompt({ p, onSaved }: { p: Automation['prompt']; onSaved: (a: Automation) => void }) {
  // A first-time screen suggests the switch on, at 09:00 (smart default; saved only on Save).
  const [enabled, setEnabled] = useState(p.version === 0 ? true : p.enabled);
  const [list, setList] = useState<Reminder[]>(
    p.reminders.length ? p.reminders : [{ daysBefore: null, time: p.time }],
  );
  const act = useAction();
  const change = (i: number, next: Reminder) =>
    setList((l) => l.map((r, j) => (j === i ? next : r)));
  const remove = (i: number) => setList((l) => l.filter((_, j) => j !== i));
  // A new reminder takes the first of 3 days, 1 day and the day itself that is not in the list.
  const add = () =>
    setList((l) => {
      const used = new Set(l.map((r) => r.daysBefore));
      const days = [3, 1, 0, 2, 4, 5, 6, 7].find((n) => !used.has(n)) ?? 1;
      return [...l, { daysBefore: days, time: '09:00' }];
    });
  const twice = list.some(
    (r, i) => list.findIndex((x) => x.daysBefore === r.daysBefore && x.time === r.time) !== i,
  );
  return (
    <section className="card stack" data-testid="oa-prompt">
      <h2>{t('Ask stores to order')}</h2>
      <p className="muted small">
        {t(
          'Stores without an order for a delivery day get a reminder at each time you set. Their usual order is ready to check and confirm.',
        )}
      </p>
      <label className="switch-row">
        <span>{t('Send order reminders')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          data-testid="oa-prompt-on"
        />
      </label>
      {enabled ? (
        <div className="stack" data-testid="oa-reminders">
          {list.map((r, i) => (
            <div key={i} data-testid="oa-reminder" style={ROW}>
              <label>
                <span className="sr-only">{t('When')}</span>
                <select
                  value={r.daysBefore === null ? LAST : String(r.daysBefore)}
                  onChange={(e) =>
                    change(i, {
                      ...r,
                      daysBefore: e.target.value === LAST ? null : Number(e.target.value),
                    })
                  }
                  aria-label={t('When')}
                >
                  {Array.from({ length: MAX_DAYS }, (_, k) => MAX_DAYS - k).map((n) => (
                    <option key={n} value={String(n)}>
                      {n === 1 ? t('1 day before delivery') : t('{n} days before delivery', { n })}
                    </option>
                  ))}
                  <option value="0">{t('On the delivery day')}</option>
                  <option value={LAST}>{t('On the last day to order')}</option>
                </select>
              </label>
              <input
                type="time"
                value={r.time}
                aria-label={t('Time')}
                onChange={(e) => change(i, { ...r, time: e.target.value })}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Remove reminder')}
                title={t('Remove reminder')}
                onClick={() => remove(i)}
              >
                ✕
              </button>
            </div>
          ))}
          {list.length === 0 ? (
            <p className="muted small">{t('Add at least one reminder, or switch them off.')}</p>
          ) : null}
          {twice ? (
            <p className="muted small">{t('The same reminder twice is kept once.')}</p>
          ) : null}
          {list.length < MAX_REMINDERS ? (
            <div className="row">
              <button
                type="button"
                className="ghost small-btn"
                onClick={add}
                data-testid="oa-reminder-add"
              >
                {t('+ Add reminder')}
              </button>
            </div>
          ) : null}
          <p className="muted small">
            {t('A reminder is not sent once that store can no longer order for that day.')}
          </p>
          {list.some((r) => r.daysBefore === 0) ? (
            <p className="muted small" data-testid="oa-delivery-today-note">
              {t(
                'On the delivery day, stores with an order for that day are told their delivery is today.',
              )}
            </p>
          ) : null}
        </div>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="row">
        <button
          type="button"
          disabled={act.busy || (enabled && list.length === 0)}
          data-testid="oa-prompt-save"
          onClick={() =>
            void act.run(async () =>
              onSaved(
                await put<Automation>('/order-automation/prompt', {
                  version: p.version,
                  enabled,
                  reminders: list,
                }),
              ),
            )
          }
        >
          {t('Save')}
        </button>
      </div>
    </section>
  );
}

function AutoConfirm({ row, onSaved }: { row: StoreRow; onSaved: (a: Automation) => void }) {
  const [on, setOn] = useState(row.autoConfirm);
  const [max, setMax] = useState(row.autoConfirmMax === null ? '' : String(row.autoConfirmMax));
  const act = useAction();
  const dirty = on !== row.autoConfirm || (max === '' ? null : Number(max)) !== row.autoConfirmMax;
  return (
    <div className="list-row stack" data-testid="oa-store" style={{ alignItems: 'stretch' }}>
      <label className="switch-row">
        <span>
          <strong>{row.contractor.name}</strong>
          <br />
          <span className="muted small">
            {row.autoConfirm
              ? row.autoConfirmMax === null
                ? t('Every order is confirmed at once')
                : t('Confirmed at once up to {amount}', { amount: won(row.autoConfirmMax) })
              : t('You confirm each order')}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
          aria-label={t('Confirm orders at once')}
        />
      </label>
      {on ? (
        <label>
          {t('Up to (won, empty for any amount)')}
          <input
            inputMode="numeric"
            value={max}
            onChange={(e) => setMax(e.target.value.replace(/\D/g, ''))}
            placeholder="500000"
          />
        </label>
      ) : null}
      <ErrorNote error={act.error} />
      {dirty ? (
        <div className="row">
          <button
            type="button"
            className="small-btn"
            disabled={act.busy}
            onClick={() =>
              void act.run(async () =>
                onSaved(
                  await put<Automation>(`/order-automation/stores/${row.contractor.id}`, {
                    autoConfirm: on,
                    autoConfirmMax: max === '' ? null : Number(max),
                  }),
                ),
              )
            }
          >
            {t('Save')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
