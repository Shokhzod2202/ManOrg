'use client';
import { useState } from 'react';
import { get, patch, post } from '../lib/api';
import { seoulDate, shortDate } from '../lib/format';
import {
  type DeletedHabit,
  forgetHabits,
  type Habit,
  type HabitKey,
  useSmartDefaults,
} from '../lib/habits';
import { mark, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Supplier } from '../lib/suppliers';
import { useAction, useLoad } from '../lib/use-load';
import { TAX_PERIOD_LABEL } from '../lib/tax-period';
import { METHOD_LABEL } from './own-supplier-money';
import { ErrorNote, FieldError, Loaded } from './ui';
import { Switch } from './settings-sections';

const CHOICES: Record<string, { label: string; values: Record<string, string> }> = {
  'reports.view': {
    label: mark('Sales report view'),
    values: {
      day: mark('By day'),
      hour: mark('By hour'),
      month: mark('By month'),
      product: mark('By product'),
    },
  },
  'reports.range': {
    label: mark('Sales report dates'),
    values: {
      '7': mark('7 days'),
      '30': mark('30 days'),
      month: mark('This month'),
      '12m': mark('12 months'),
    },
  },
  'reports.order': {
    label: mark('Order of products in the sales report'),
    values: {
      sales: mark('Most sales'),
      profit: mark('Most profit'),
      margin: mark('Lowest margin'),
      slow: mark('Slow sellers'),
    },
  },
  'stock.cover': {
    label: mark('Order enough for'),
    values: { '7': mark('1 week'), '14': mark('2 weeks'), '28': mark('4 weeks') },
  },
  'stock.history': {
    label: mark('Dates in Stock Statistics'),
    values: { '7': mark('7 days'), '30': mark('30 days'), '90': mark('90 days') },
  },
  'trends.days': {
    label: mark('Dates of what you delivered'),
    values: { '7': mark('7 days'), '30': mark('30 days'), '90': mark('90 days') },
  },
  'trends.order': {
    label: mark('Order of stores and products in what you delivered'),
    values: { most: mark('Most sold'), fell: mark('Fell most') },
  },
  'pick.copy': {
    label: mark('Pick list copy'),
    values: {
      code: mark('by Product Code'),
      barcode: mark('by Barcode'),
      full: mark('Full copy'),
    },
  },
  'shifts.span': {
    label: mark('Shift calendar view'),
    values: { day: mark('Day'), week: mark('Week'), month: mark('Month') },
  },
  'taxInvoices.period': { label: mark('Tax invoice period'), values: TAX_PERIOD_LABEL },
  'supplier.paidBy': { label: mark('How you pay Manual suppliers'), values: METHOD_LABEL },
};

const valueLabel = (key: string, v: string) => t(CHOICES[key]?.values[v] ?? v);

interface Usual {
  basedOn: number;
  sameWeekday: boolean;
  items: { productId: string; quantity: number; times: number }[];
}

/** Usual orders per supplier: what the order form would show as grey guesses for its next day. */
function UsualOrders() {
  const state = useLoad(async () => {
    const s = await get<{ items: Supplier[] }>('/market/suppliers');
    const approved = s.items.filter((x) => x.status === 'approved');
    return Promise.all(
      approved.map(async (x) => {
        const date = x.nextDeliveryDays.find((d) => d.open)?.date ?? seoulDate(1);
        const u = await get<Usual>(
          `/market/suppliers/${x.organization.id}/usual?date=${date}`,
        ).catch(() => null);
        return { name: x.organization.name, date, usual: u };
      }),
    );
  });
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.length}
      empty={t('No suppliers yet. Usual orders appear after a few orders.')}
    >
      {(rows) => (
        <div className="list" data-testid="usual-orders">
          {rows.map((r) => (
            <div key={r.name} className="list-row">
              <span className="grow">
                <b>{r.name}</b>
                <span className="muted small">
                  {r.usual && r.usual.items.length
                    ? t('{n} products, from your last {orders} orders', {
                        n: r.usual.items.length,
                        orders: r.usual.basedOn,
                      })
                    : t('Still learning: order a few times and your usual order appears.')}
                </span>
              </span>
            </div>
          ))}
        </div>
      )}
    </Loaded>
  );
}

/**
 * Decided 2026-12-10 (owner): Settings → Smart defaults. Like a shop that remembers its
 * regulars: the app learns what this person usually picks here and opens on it. This section
 * shows everything it learned (Smart Default Data), turns it off and forgets it. Usual order
 * quantities come from the store's own orders, so clearing does not change them; turning smart
 * defaults off hides them.
 */
export function SmartDefaultsSection() {
  const { org, reloadMe } = useSession();
  const on = useSmartDefaults();
  const store = org?.organization.type === 'contractor';
  const habits = useLoad(() => get<{ items: Habit[] }>('/me/habits'), [org?.organization.id]);
  const deleted = useLoad(
    () => get<{ items: DeletedHabit[] }>('/me/habits/deleted'),
    [org?.organization.id],
  );
  const act = useAction();
  const [open, setOpen] = useState(false);

  async function turn(next: boolean) {
    await act.run(() => patch('/me', { preferences: { smartDefaults: next } }, { org: null }));
    forgetHabits();
    await reloadMe();
  }

  async function forget(key: HabitKey) {
    await act.run(() => post('/me/habits/forget', { key }));
    forgetHabits();
    void habits.reload();
    void deleted.reload();
  }

  const changed = () => {
    forgetHabits();
    void habits.reload();
    void deleted.reload();
  };

  return (
    <section className="card stack" data-testid="smart-defaults">
      <div>
        <h2 style={{ margin: 0 }}>{t('Smart defaults')}</h2>
        <span className="muted small">
          {t(
            'The app learns what you usually pick here and starts on it, like your usual order in grey. You always see it and can change it before anything is saved.',
          )}
        </span>
      </div>
      <Switch
        label={t('Use smart defaults')}
        checked={on}
        disabled={act.busy}
        onChange={(v) => void turn(v)}
      />
      <ErrorNote error={act.error} />
      <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary data-testid="smart-data-open">{t('Smart Default Data')}</summary>
        <div className="stack" style={{ marginTop: 8 }}>
          <b>{t('Your choices')}</b>
          <Loaded
            state={habits}
            isEmpty={(d) => !d.items.length}
            empty={t('Nothing learned yet. Use the app and your usual choices show here.')}
          >
            {(d) => (
              <div className="list" data-testid="smart-habits">
                {d.items.map((h) => (
                  <div key={h.key} className="list-row">
                    <span className="grow">
                      <b>{t(CHOICES[h.key]?.label ?? h.key)}</b>
                      <span className="muted small">
                        {Object.entries(h.counts)
                          .sort((a, b) => b[1] - a[1])
                          .map(([v, n]) => `${valueLabel(h.key, v)} ×${n}`)
                          .join(' · ')}
                      </span>
                    </span>
                    {h.value ? (
                      <span className="pill">{valueLabel(h.key, h.value)}</span>
                    ) : (
                      <span className="pill grey">{t('Learning')}</span>
                    )}
                    <button
                      type="button"
                      className="ghost small"
                      disabled={act.busy}
                      title={t('Forget this choice. You can restore it for 30 days.')}
                      onClick={() => void forget(h.key)}
                      data-testid={`smart-forget-${h.key}`}
                    >
                      {t('Forget')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Loaded>
          {store && open ? (
            <>
              <b>{t('Usual orders')}</b>
              <span className="muted small">
                {t(
                  'From your own last orders to each supplier (the same weekday when you have them). They show in grey on New order.',
                )}
              </span>
              <UsualOrders />
            </>
          ) : null}
          <RecentlyDeleted state={deleted} onChange={changed} />
          <details className="deep" data-testid="smart-manage">
            <summary className="muted small">{t('Manage learned data')}</summary>
            <DeleteLearned habits={habits.data?.items ?? []} onDone={changed} />
          </details>
        </div>
      </details>
    </section>
  );
}

/**
 * SDD-5: Recently deleted. Deleted choices wait here 30 days, are not used or learned again, and
 * come back as they were with Restore. After the date shown, a daily job removes them for good.
 */
function RecentlyDeleted({
  state,
  onChange,
}: {
  state: ReturnType<typeof useLoad<{ items: DeletedHabit[] }>>;
  onChange: () => void;
}) {
  const act = useAction();
  async function restore(scope: HabitKey | 'all') {
    await act.run(() => post('/me/habits/restore', { scope }));
    onChange();
  }
  if (!state.data?.items.length) return state.error ? <ErrorNote error={state.error} /> : null;
  const items = state.data.items;
  return (
    <div className="stack" data-testid="smart-deleted">
      <b>{t('Recently deleted')}</b>
      <span className="muted small">
        {t(
          'Not used or learned again while here. Restore brings them back as they were; after the date shown they are removed for good.',
        )}
      </span>
      <div className="list">
        {items.map((h) => (
          <div key={h.key} className="list-row">
            <span className="grow">
              <b>{t(CHOICES[h.key]?.label ?? h.key)}</b>
              <span className="muted small">
                {t('Removed for good on {date}', { date: shortDate(h.removeAfter) })}
              </span>
            </span>
            <button
              type="button"
              className="ghost small"
              disabled={act.busy}
              onClick={() => void restore(h.key)}
              data-testid={`smart-restore-${h.key}`}
            >
              {t('Restore')}
            </button>
          </div>
        ))}
      </div>
      {items.length > 1 ? (
        <div className="row">
          <button
            type="button"
            className="ghost small"
            disabled={act.busy}
            onClick={() => void restore('all')}
            data-testid="smart-restore-all"
          >
            {t('Restore all')}
          </button>
        </div>
      ) : null}
      <ErrorNote error={act.error} />
    </div>
  );
}

type Step = 'closed' | 'scope' | 'understand' | 'prove' | 'final' | 'done';

/**
 * Decided 2026-12-10 (owner, SDD-3, SDD-4): deleting learned data is deep and slow on purpose:
 * Manage learned data → a small link → choose what (with real counts) → read and tick what
 * happens → type DELETE and the password → a last confirm. Every step has Cancel, and the
 * result can be restored for 30 days. Usual orders come from orders, so they are not touched.
 */
function DeleteLearned({ habits, onDone }: { habits: Habit[]; onDone: () => void }) {
  const act = useAction();
  const [step, setStep] = useState<Step>('closed');
  const [scope, setScope] = useState<HabitKey | 'all'>('all');
  const [understood, setUnderstood] = useState(false);
  const [word, setWord] = useState('');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState<{ deleted: number; removeAfter: string } | null>(null);

  const reset = () => {
    setStep('closed');
    setScope('all');
    setUnderstood(false);
    setWord('');
    setPassword('');
  };
  const chosen = scope === 'all' ? habits : habits.filter((h) => h.key === scope);
  const picks = chosen.reduce((n, h) => n + h.uses, 0);
  const restoreBy = shortDate(new Date(Date.now() + 30 * 86_400_000).toISOString());

  async function remove() {
    const r = await act.run(() =>
      post<{ deleted: number; removeAfter: string }>('/me/habits/delete', {
        scope,
        confirm: word,
        password,
      }),
    );
    if (!r) {
      setStep('prove');
      return;
    }
    setResult(r);
    reset();
    setStep('done');
    onDone();
  }

  const cancel = (
    <button type="button" className="ghost" onClick={reset} data-testid="smart-delete-cancel">
      {t('Cancel')}
    </button>
  );

  if (step === 'done' && result)
    return (
      <p className="small" data-testid="smart-delete-done">
        {t('{n} choices moved to Recently deleted. You can restore them until {date}.', {
          n: result.deleted,
          date: shortDate(result.removeAfter),
        })}
      </p>
    );
  if (step === 'closed')
    return (
      <div className="stack" style={{ marginTop: 8 }}>
        <span className="muted small">
          {t(
            'To fix one wrong guess, use Forget next to it. Turning smart defaults off stops using all of them.',
          )}
        </span>
        <button
          type="button"
          className="link small muted"
          disabled={!habits.length}
          onClick={() => setStep('scope')}
          data-testid="smart-delete-start"
        >
          {t('Delete learned data…')}
        </button>
      </div>
    );
  return (
    <div className="card stack confirm-box" data-testid="smart-delete">
      <span className="muted small">
        {t('Step {n} of 4', {
          n: { scope: 1, understand: 2, prove: 3, final: 4 }[step as 'scope'] ?? 1,
        })}
      </span>
      {step === 'scope' ? (
        <>
          <b>{t('What should be deleted?')}</b>
          <label className="row">
            <input
              type="radio"
              name="sdd-scope"
              checked={scope === 'all'}
              onChange={() => setScope('all')}
            />
            {t('Everything learned here ({n} choices, {picks} picks)', {
              n: habits.length,
              picks: habits.reduce((n, h) => n + h.uses, 0),
            })}
          </label>
          {habits.map((h) => (
            <label key={h.key} className="row">
              <input
                type="radio"
                name="sdd-scope"
                checked={scope === h.key}
                onChange={() => setScope(h.key)}
              />
              {t(CHOICES[h.key]?.label ?? h.key)} ({t('{picks} picks', { picks: h.uses })})
            </label>
          ))}
          <div className="row">
            <button
              type="button"
              onClick={() => setStep('understand')}
              data-testid="smart-delete-next"
            >
              {t('Continue')}
            </button>
            {cancel}
          </div>
        </>
      ) : null}
      {step === 'understand' ? (
        <>
          <b>{t('What happens')}</b>
          <ul className="small">
            <li>
              {t('{n} choices ({picks} picks) stop being used and learned at once.', {
                n: chosen.length,
                picks,
              })}
            </li>
            <li>{t('Screens open on their normal start again.')}</li>
            <li>
              {t('You can restore them until {date}. After that they are removed for good.', {
                date: restoreBy,
              })}
            </li>
            <li>{t('Your orders, sales and usual orders are not changed.')}</li>
            <li>
              <b>
                {t(
                  'Only want it to stop? Turning smart defaults off is enough; nothing is deleted.',
                )}
              </b>
            </li>
          </ul>
          <label className="row">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => setUnderstood(e.target.checked)}
              data-testid="smart-delete-understand"
            />
            {t('I understand')}
          </label>
          <div className="row">
            <button
              type="button"
              disabled={!understood}
              onClick={() => setStep('prove')}
              data-testid="smart-delete-next"
            >
              {t('Continue')}
            </button>
            {cancel}
          </div>
        </>
      ) : null}
      {step === 'prove' ? (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            setStep('final');
          }}
        >
          <label>
            {t('Type DELETE to confirm')}
            <input
              value={word}
              autoComplete="off"
              onChange={(e) => setWord(e.target.value)}
              data-testid="smart-delete-word"
            />
          </label>
          <label>
            {t('Your password')}
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              data-testid="smart-delete-password"
            />
            <FieldError fields={act.fields} name="password" />
          </label>
          <ErrorNote error={act.error} />
          <div className="row">
            <button disabled={word !== 'DELETE' || !password} data-testid="smart-delete-next">
              {t('Continue')}
            </button>
            {cancel}
          </div>
        </form>
      ) : null}
      {step === 'final' ? (
        <>
          <b>{t('Delete {n} learned choices now?', { n: chosen.length })}</b>
          <span className="small">
            {t('You can restore them until {date}.', { date: restoreBy })}
          </span>
          <div className="row">
            {cancel}
            <button
              type="button"
              className="danger"
              disabled={act.busy}
              onClick={() => void remove()}
              data-testid="smart-delete-confirm"
            >
              {t('Delete')}
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
}
