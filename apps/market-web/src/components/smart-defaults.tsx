'use client';
import { useState } from 'react';
import { get, patch } from '../lib/api';
import { seoulDate } from '../lib/format';
import { clearHabits, forgetHabits, type Habit, useSmartDefaults } from '../lib/habits';
import { mark, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import type { Supplier } from '../lib/suppliers';
import { useAction, useLoad } from '../lib/use-load';
import { ErrorNote, Loaded } from './ui';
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
  'stock.cover': {
    label: mark('Order enough for'),
    values: { '7': mark('1 week'), '14': mark('2 weeks'), '28': mark('4 weeks') },
  },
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
  const act = useAction();
  const [open, setOpen] = useState(false);

  async function turn(next: boolean) {
    await act.run(() => patch('/me', { preferences: { smartDefaults: next } }, { org: null }));
    forgetHabits();
    await reloadMe();
  }

  async function clear() {
    if (
      !window.confirm(
        t('Forget what the app learned about your choices here? Your orders and data stay.'),
      )
    )
      return;
    await act.run(clearHabits);
    void habits.reload();
  }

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
          <div className="row">
            <button
              type="button"
              className="ghost danger"
              disabled={act.busy}
              onClick={() => void clear()}
              data-testid="smart-clear"
            >
              {t('Clear what was learned')}
            </button>
          </div>
        </div>
      </details>
    </section>
  );
}
