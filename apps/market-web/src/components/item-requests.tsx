'use client';
import { useState } from 'react';
import { ErrorNote, Loaded } from './ui';
import { get, post, put } from '../lib/api';
import { intl, mark, t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

interface Wanted {
  ids: string[];
  text: string;
  inStock: boolean;
  clients: number;
  firstAskedAt: string;
  status: 'open' | 'arrived' | 'declined';
  note: string | null;
  answeredAt: string | null;
}
const STATUS: Record<Wanted['status'], [string, string]> = {
  open: [mark('Waiting'), 'warn'],
  arrived: [mark('Arrived'), 'ok'],
  declined: [mark('Declined'), 'grey'],
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString(intl(), {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Seoul',
  });

/**
 * Roadmap "Store AI for shoppers": the switch that lets clients ask what the store has, and what
 * they asked it to bring in, the most wanted first. One answer goes to everyone who asked.
 */
export function ItemRequests({ admin, onChange }: { admin: boolean; onChange: () => void }) {
  const [filter, setFilter] = useState<'open' | 'done'>('open');
  const state = useLoad(
    () => get<{ enabled: boolean; items: Wanted[] }>(`/checkout/item-requests?filter=${filter}`),
    [filter],
  );
  const act = useAction();
  const [declining, setDeclining] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const run = async (fn: () => Promise<unknown>) => {
    if (!(await act.run(fn))) return;
    setDeclining(null);
    setWhy('');
    await state.reload();
    onChange();
  };
  const answer = (w: Wanted, status: 'arrived' | 'declined') =>
    run(() =>
      post('/checkout/item-requests/answer', {
        ids: w.ids.slice(0, 200),
        status,
        ...(status === 'declined' && why.trim() ? { note: why.trim() } : {}),
      }),
    );

  return (
    <div className="stack" data-testid="item-requests">
      <Loaded state={state}>
        {(d) => (
          <>
            <div className="card">
              <label className="switch-row">
                <span>
                  {t('Clients can ask what you have')}
                  <span className="muted small co-switch-sub">
                    {d.enabled
                      ? t(
                          'On: in HayPay your clients write what they look for and see your products, their prices and whether they are in stock, never how many.',
                        )
                      : t('Off: clients cannot look up products by name.')}
                  </span>
                </span>
                <input
                  type="checkbox"
                  role="switch"
                  checked={d.enabled}
                  disabled={!admin || act.busy}
                  onChange={(e) => {
                    const enabled = e.target.checked;
                    void run(() => put('/checkout/item-requests/switch', { enabled }));
                  }}
                  data-testid="ask-switch"
                />
              </label>
              {admin ? null : (
                <span className="muted small">{t('An admin turns this on or off.')}</span>
              )}
            </div>
            <div className="seg" role="tablist">
              {(['open', 'done'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={filter === id}
                  className={filter === id ? 'on' : ''}
                  onClick={() => setFilter(id)}
                  data-testid={`wanted-${id}`}
                >
                  {id === 'open' ? t('Asked for') : t('Answered')}
                </button>
              ))}
            </div>
            <ErrorNote error={act.error} />
            {d.items.length ? null : (
              <div className="empty">
                {filter === 'open'
                  ? t('Clients have not asked for anything new.')
                  : t('Nothing here yet.')}
              </div>
            )}
            {d.items.map((w) => (
              <div className="card stack" key={w.ids[0]} data-testid="wanted-item">
                <div className="row between">
                  <b className="wanted-name">{w.text}</b>
                  <span className={`pill ${w.status === 'open' ? 'grey' : STATUS[w.status][1]}`}>
                    {w.status === 'open'
                      ? w.clients === 1
                        ? t('1 client')
                        : t('{n} clients', { n: w.clients })
                      : t(STATUS[w.status][0])}
                  </span>
                </div>
                <span className="muted small">
                  {w.status === 'open'
                    ? t('Asked since {date}', { date: day(w.firstAskedAt) })
                    : `${w.answeredAt ? day(w.answeredAt) : ''}${w.note ? ` · “${w.note}”` : ''}`}
                </span>
                {w.status === 'open' && w.inStock ? (
                  <div className="notice">{t('This is in stock now.')}</div>
                ) : null}
                {w.status !== 'open' ? null : declining === w.ids[0] ? (
                  <form
                    className="stack"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void answer(w, 'declined');
                    }}
                  >
                    <input
                      value={why}
                      maxLength={200}
                      autoFocus
                      placeholder={t('Why not? The client sees this. (optional)')}
                      onChange={(e) => setWhy(e.target.value)}
                      data-testid="wanted-reason"
                    />
                    <div className="row">
                      <button type="submit" disabled={act.busy}>
                        {t('Decline')}
                      </button>
                      <button type="button" className="ghost" onClick={() => setDeclining(null)}>
                        {t('Back')}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="row">
                    <button
                      type="button"
                      disabled={act.busy}
                      onClick={() => void answer(w, 'arrived')}
                      data-testid="wanted-arrived"
                    >
                      {t('We have it now')}
                    </button>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setDeclining(w.ids[0]!);
                        setWhy('');
                      }}
                      data-testid="wanted-decline"
                    >
                      {t('Decline')}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
      </Loaded>
    </div>
  );
}
