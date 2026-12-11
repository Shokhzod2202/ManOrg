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
interface Automation {
  prompt: { version: number; enabled: boolean; time: string };
  stores: StoreRow[];
}

/**
 * Decided 2026-12-10 (owner): a distributor asks stores to order on the last day to order, and
 * confirms trusted stores' orders at once up to a limit.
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
  const [time, setTime] = useState(p.time);
  const act = useAction();
  return (
    <section className="card stack" data-testid="oa-prompt">
      <h2>{t('Ask stores to order')}</h2>
      <p className="muted small">
        {t(
          'On the last day to order, stores without an order get a message. Their usual order is ready to check and confirm.',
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
      <label>
        {t('Time')}
        <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button
          type="button"
          disabled={act.busy}
          data-testid="oa-prompt-save"
          onClick={() =>
            void act.run(async () =>
              onSaved(
                await put<Automation>('/order-automation/prompt', {
                  version: p.version,
                  enabled,
                  time,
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
