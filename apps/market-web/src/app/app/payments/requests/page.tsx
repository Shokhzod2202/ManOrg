'use client';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../../components/ui';
import { get, post, put } from '../../../../lib/api';
import { won } from '../../../../lib/format';
import { mark, t } from '../../../../lib/i18n';
import { useAction, useLoad } from '../../../../lib/use-load';

type Mode = 'off' | 'weekly' | 'days_after';
interface Rule {
  afterDelivery: boolean;
  reminder: Mode;
  weekday: number;
  time: string;
  days: number;
}
interface StoreRow {
  contractor: { id: string; name: string };
  custom: boolean;
  version: number;
  rule: Rule;
  due: number;
  remindedOn: string | null;
}
interface Settings {
  default: { version: number; rule: Rule };
  stores: StoreRow[];
}

const DAYS = [
  mark('Sun'),
  mark('Mon'),
  mark('Tue'),
  mark('Wed'),
  mark('Thu'),
  mark('Fri'),
  mark('Sat'),
];
const MODES: [Mode, string][] = [
  ['off', mark('No reminders')],
  ['weekly', mark('Every week')],
  ['days_after', mark('Days after delivery')],
];

/** What a rule does, in one line. */
function summary(r: Rule): string {
  const parts: string[] = [];
  if (r.afterDelivery) parts.push(t('Asks after each delivery'));
  if (r.reminder === 'weekly')
    parts.push(t('reminds every {day} at {time}', { day: t(DAYS[r.weekday]!), time: r.time }));
  if (r.reminder === 'days_after')
    parts.push(t('reminds {n} days after an unpaid delivery', { n: r.days }));
  return parts.length ? parts.join(', ') : t('Asks nothing');
}

/**
 * Decided 2026-12-10 (owner): a distributor asks stores to pay after each confirmed delivery and
 * reminds them on a schedule, with a default and a rule per store. A store owing nothing is never
 * asked; once a day at most.
 */
export default function PaymentRequestsPage() {
  const s = useLoad(() => get<Settings>('/payment-requests/settings'));
  const [saved, setSaved] = useState<string | null>(null);
  const done = (next: Settings, what: string) => {
    s.setData(next);
    setSaved(what);
  };
  return (
    <div className="stack" data-testid="payment-requests">
      <PageHead
        title={t('Ask stores to pay')}
        sub={t('Requests after each delivery and reminders, sent to store admins.')}
      />
      {saved ? <p className="notice ok">{saved}</p> : null}
      <Loaded state={s}>
        {(v) => (
          <>
            <section className="card stack" data-testid="pr-default">
              <h2>{t('For every store')}</h2>
              {v.default.version === 0 ? (
                <p className="muted small">
                  {t(
                    'Nothing is sent yet. We suggest asking after each delivery and a weekly reminder.',
                  )}
                </p>
              ) : null}
              <RuleForm
                key={`d${v.default.version}`}
                rule={
                  v.default.version === 0
                    ? { ...v.default.rule, afterDelivery: true, reminder: 'weekly' }
                    : v.default.rule
                }
                testid="pr-default-save"
                onSave={async (rule) =>
                  done(
                    await put<Settings>('/payment-requests/settings', {
                      contractorId: null,
                      version: v.default.version,
                      custom: true,
                      ...rule,
                    }),
                    t('Saved'),
                  )
                }
              />
            </section>
            <section className="card stack" data-testid="pr-stores">
              <h2>{t('Stores')}</h2>
              {v.stores.length === 0 ? (
                <p className="muted">{t('No stores yet.')}</p>
              ) : (
                <div className="list">
                  {v.stores.map((row) => (
                    <StoreItem
                      key={`${row.contractor.id}${row.version}`}
                      row={row}
                      fallback={v.default.rule}
                      onSaved={(next) => done(next, t('Saved'))}
                      onReminded={(m) => {
                        setSaved(m);
                        void s.reload();
                      }}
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

function StoreItem({
  row,
  fallback,
  onSaved,
  onReminded,
}: {
  row: StoreRow;
  fallback: Rule;
  onSaved: (s: Settings) => void;
  onReminded: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const act = useAction();
  const save = (custom: boolean, rule: Rule) =>
    put<Settings>('/payment-requests/settings', {
      contractorId: row.contractor.id,
      version: row.version,
      custom,
      ...rule,
    }).then(onSaved);
  const remind = () =>
    act.run(async () => {
      const r = await post<{ sent: boolean; reason: string | null }>('/payment-requests/remind', {
        contractorId: row.contractor.id,
      });
      onReminded(
        r.sent
          ? t('Reminder sent to {store}.', { store: row.contractor.name })
          : r.reason === 'already_today'
            ? t('{store} was already reminded today.', { store: row.contractor.name })
            : t('{store} owes nothing now.', { store: row.contractor.name }),
      );
    });
  return (
    <div className="list-row stack" data-testid="pr-store" style={{ alignItems: 'stretch' }}>
      <div className="row between">
        <div>
          <strong>{row.contractor.name}</strong>
          <div className="muted small">
            {row.custom ? t('Own rule') : t('Default')}: {summary(row.rule)}
          </div>
          {row.remindedOn ? (
            <div className="muted small">
              {t('Last reminded on {date}', { date: row.remindedOn })}
            </div>
          ) : null}
        </div>
        <b>{won(row.due)}</b>
      </div>
      <div className="chip-row">
        <button
          type="button"
          className="small-btn"
          disabled={act.busy || row.due <= 0}
          onClick={() => void remind()}
          data-testid="pr-remind"
        >
          {t('Remind now')}
        </button>
        <button type="button" className="small-btn ghost" onClick={() => setOpen(!open)}>
          {open ? t('Close') : t('Own rule')}
        </button>
        {row.custom ? (
          <button
            type="button"
            className="small-btn ghost"
            disabled={act.busy}
            onClick={() => void act.run(() => save(false, fallback))}
          >
            {t('Use the default')}
          </button>
        ) : null}
      </div>
      <ErrorNote error={act.error} />
      {open ? <RuleForm rule={row.rule} onSave={(r) => save(true, r)} /> : null}
    </div>
  );
}

function RuleForm({
  rule,
  onSave,
  testid,
}: {
  rule: Rule;
  onSave: (r: Rule) => Promise<void>;
  testid?: string;
}) {
  const [r, setR] = useState(rule);
  const act = useAction();
  const set = (p: Partial<Rule>) => setR({ ...r, ...p });
  return (
    <div className="stack">
      <label className="switch-row">
        <span>{t('Ask for payment after each delivery')}</span>
        <input
          type="checkbox"
          role="switch"
          checked={r.afterDelivery}
          onChange={(e) => set({ afterDelivery: e.target.checked })}
          data-testid="pr-after"
        />
      </label>
      <div className="chip-row" role="group" aria-label={t('Reminders')}>
        {MODES.map(([m, label]) => (
          <button
            key={m}
            type="button"
            className={r.reminder === m ? 'chip on' : 'chip'}
            aria-pressed={r.reminder === m}
            onClick={() => set({ reminder: m })}
          >
            {t(label)}
          </button>
        ))}
      </div>
      {r.reminder === 'weekly' ? (
        <div className="chip-row" role="group" aria-label={t('Days')}>
          {DAYS.map((d, i) => (
            <button
              key={d}
              type="button"
              className={r.weekday === i ? 'chip on' : 'chip'}
              aria-pressed={r.weekday === i}
              onClick={() => set({ weekday: i })}
            >
              {t(d)}
            </button>
          ))}
        </div>
      ) : null}
      {r.reminder === 'days_after' ? (
        <label>
          {t('Days after delivery')}
          <input
            type="number"
            min={1}
            max={60}
            inputMode="numeric"
            value={r.days}
            onChange={(e) => set({ days: Math.max(1, Math.min(60, Number(e.target.value) || 1)) })}
          />
        </label>
      ) : null}
      {r.reminder !== 'off' ? (
        <label>
          {t('Time')}
          <input type="time" value={r.time} onChange={(e) => set({ time: e.target.value })} />
        </label>
      ) : null}
      <p className="muted small">{summary(r)}</p>
      <ErrorNote error={act.error} />
      <div className="row">
        <button
          type="button"
          disabled={act.busy}
          onClick={() => void act.run(() => onSave(r))}
          data-testid={testid}
        >
          {t('Save')}
        </button>
      </div>
    </div>
  );
}
