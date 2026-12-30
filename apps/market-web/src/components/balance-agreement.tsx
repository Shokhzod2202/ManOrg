'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, FieldError } from './ui';
import { get, post } from '../lib/api';
import { shortDate, won } from '../lib/format';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';

interface Named {
  id: string;
  /** What was owed at the end of this day; negative when the store paid ahead. */
  asOf: string;
  amount: number;
  mine: boolean;
}
interface State {
  open: Named | null;
  agreed: Named | null;
  /** Yesterday at the store: the day offered first, and the last one allowed. */
  asOf: string | null;
  /** The store's side only: what its own record came to that evening. */
  count?: number | null;
  supplier?: { id: string; name: string } | null;
}

/**
 * Decided 2026-12-29 (owner, issue 167): "what you owe carries over only after both of you confirm
 * the amount." The same card for the store and for the supplier that looks after its page. Either
 * names an amount; the other confirms it or names another. Nothing changes until both agree.
 */
export function BalanceAgreement({
  side,
  path,
  partner,
  onAgreed,
}: {
  side: 'store' | 'supplier';
  path: string;
  /** The other side's name; the store reads its supplier's from the answer. */
  partner?: string;
  onAgreed?: () => void;
}) {
  const state = useLoad(() => get<State>(path), [path]);
  const act = useAction();
  const [naming, setNaming] = useState(false);
  const d = state.data;
  // Nobody looks after the page, or an answer this screen cannot read: no card.
  const name = partner ?? d?.supplier?.name;
  if (!d || !name || d.open === undefined)
    return state.error ? <ErrorNote error={state.error} /> : null;

  const said = (v: Named) =>
    v.amount < 0 ? t('{amount} paid ahead', { amount: won(-v.amount) }) : won(v.amount);
  const confirm = async (v: Named) => {
    const r = await act.run(() => post<State>(`${path}/confirm`, { id: v.id }));
    // Another amount may have come in meanwhile: show it.
    await state.reload();
    if (r) onAgreed?.();
  };
  const { open, agreed } = d;
  const own = side === 'store' && open?.asOf === d.asOf ? d.count : null;

  return (
    <section className="card stack" data-testid="balance-agreement">
      <h2 style={{ margin: 0 }}>{t('What is owed, agreed by both')}</h2>
      {naming ? (
        <NameAmount
          side={side}
          path={path}
          start={{ asOf: open?.asOf ?? d.asOf ?? '', amount: open?.amount ?? d.count ?? null }}
          latest={d.asOf ?? ''}
          fromRecord={!open && d.count != null}
          onDone={(r) => {
            setNaming(false);
            state.setData({ ...d, ...r });
          }}
          onCancel={() => setNaming(false)}
        />
      ) : open ? (
        <>
          <span>
            {open.mine
              ? t('Waiting for {name} to confirm the amount at the end of {date}:', {
                  name,
                  date: shortDate(open.asOf),
                })
              : t('{name} asks you to confirm the amount owed at the end of {date}:', {
                  name,
                  date: shortDate(open.asOf),
                })}
          </span>
          <b className="big" data-testid="balance-open">
            {said(open)}
          </b>
          {!open.mine && own != null ? (
            <span className={own === open.amount ? 'muted small' : 'notice'}>
              {own === open.amount
                ? t('Your own record comes to the same.')
                : t(
                    'Your own record comes to {amount}. If you confirm, it starts from their amount.',
                    {
                      amount: won(own),
                    },
                  )}
            </span>
          ) : null}
          {!open.mine ? (
            <button
              type="button"
              disabled={act.busy}
              data-testid="balance-confirm"
              onClick={() => void confirm(open)}
            >
              {t('Yes, this is right')}
            </button>
          ) : null}
          <button
            type="button"
            className="ghost"
            data-testid="balance-other"
            onClick={() => setNaming(true)}
          >
            {open.mine ? t('Change it') : t('Another amount')}
          </button>
        </>
      ) : (
        <>
          {agreed ? (
            <span data-testid="balance-agreed">
              {t('Both agreed at the end of {date}:', { date: shortDate(agreed.asOf) })}{' '}
              <b>{said(agreed)}</b>
            </span>
          ) : (
            <span className="muted small">
              {t('Agree on it once, so {name} and you start from the same number.', { name })}
            </span>
          )}
          <button
            type="button"
            className="ghost"
            data-testid="balance-name"
            onClick={() => setNaming(true)}
          >
            {agreed ? t('Agree on a new amount') : t('Name the amount')}
          </button>
        </>
      )}
      <ErrorNote error={act.error} />
    </section>
  );
}

function NameAmount({
  side,
  path,
  start,
  latest,
  fromRecord,
  onDone,
  onCancel,
}: {
  side: 'store' | 'supplier';
  path: string;
  start: { asOf: string; amount: number | null };
  /** Yesterday at the store: a day that is over. */
  latest: string;
  fromRecord: boolean;
  onDone: (r: State) => void;
  onCancel: () => void;
}) {
  const [asOf, setAsOf] = useState(start.asOf);
  const [ahead, setAhead] = useState((start.amount ?? 0) < 0);
  const [amount, setAmount] = useState(start.amount === null ? '' : String(Math.abs(start.amount)));
  const act = useAction();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(amount);
    void act
      .run(() => post<State>(path, { asOf, amount: ahead ? -n || 0 : n }))
      .then((r) => r && onDone(r));
  };
  const owes = side === 'store' ? t('I owed them') : t('They owed me');
  const paidAhead = side === 'store' ? t('They owed me') : t('I owed them');
  return (
    <form className="form" onSubmit={submit}>
      <label>
        {t('At the end of')}
        <input
          type="date"
          required
          max={latest}
          value={asOf}
          onChange={(e) => setAsOf(e.target.value)}
        />
        <FieldError fields={act.fields} name="asOf" />
      </label>
      <div className="seg" role="tablist" aria-label={t('Who owed on that day')}>
        {(
          [
            [false, owes],
            [true, paidAhead],
          ] as const
        ).map(([k, label]) => (
          <button
            key={String(k)}
            type="button"
            role="tab"
            aria-selected={ahead === k}
            className={ahead === k ? 'on' : ''}
            onClick={() => setAhead(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <label>
        {t('Amount (₩)')}
        <input
          type="number"
          min={0}
          required
          inputMode="numeric"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <FieldError fields={act.fields} name="amount" />
      </label>
      {fromRecord ? (
        <span className="muted small">
          {t('Starts from your own record. Change it if needed.')}
        </span>
      ) : null}
      <ErrorNote error={act.error} />
      <button disabled={act.busy} data-testid="balance-send">
        {t('Ask them to confirm')}
      </button>
      <button type="button" className="ghost" onClick={onCancel}>
        {t('Cancel')}
      </button>
    </form>
  );
}
