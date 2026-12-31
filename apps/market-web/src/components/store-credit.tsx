'use client';
import { useState } from 'react';
import { get, put } from '../lib/api';
import { won } from '../lib/format';
import { useSmartDefaults } from '../lib/habits';
import { t } from '../lib/i18n';
import { useAction, useLoad } from '../lib/use-load';
import { Switch } from './settings-sections';
import { ErrorNote, Loaded } from './ui';

/** How much a store may owe a distributor, and what it uses (GET …/credit). */
export interface Credit {
  limit: number | null;
  block: boolean;
  owed: number;
  onOrder: number;
  left: number | null;
}
/** GET …/credit/suggestion; the amounts are null while there is too little to go by. */
interface Suggestion {
  days: number;
  paidBack: number | null;
  usualDelivery: number | null;
  suggested: number | null;
}

/**
 * Decided 2026-12-30: a distributor sets how much one store may owe. What the store owes now is on
 * the card before a number is asked for, and the empty field means no limit, as before.
 */
export function StoreCreditCard({ linkId }: { linkId: string }) {
  const state = useLoad(() => get<Credit>(`/market/customers/${linkId}/credit`), [linkId]);
  return (
    <section className="card stack" data-testid="store-credit">
      <h2 style={{ margin: 0 }}>{t('Credit limit')}</h2>
      <Loaded state={state}>
        {(c) => (
          <CreditForm key={`${c.limit}-${c.block}`} c={c} linkId={linkId} onSaved={state.setData} />
        )}
      </Loaded>
    </section>
  );
}

function CreditForm({
  c,
  linkId,
  onSaved,
}: {
  c: Credit;
  linkId: string;
  onSaved: (c: Credit) => void;
}) {
  const act = useAction();
  const [text, setText] = useState(c.limit === null ? '' : String(c.limit));
  const [block, setBlock] = useState(c.block);
  const limit = text === '' ? null : Number(text);
  const dirty = limit !== c.limit || (limit !== null && block !== c.block);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const r = await act.run(() =>
          put<Credit>(`/market/customers/${linkId}/credit`, {
            limit,
            block: limit !== null && block,
          }),
        );
        if (r) onSaved(r);
      }}
    >
      <div className="stack" style={{ gap: 4 }}>
        <span className="row between">
          <span className="muted">{t('Owes now')}</span>
          <b data-testid="credit-owed">{won(c.owed)}</b>
        </span>
        <span className="row between">
          <span className="muted">{t('Orders not delivered yet')}</span>
          <b data-testid="credit-on-order">{won(c.onOrder)}</b>
        </span>
        {c.left !== null ? (
          <span className="row between">
            <span className="muted">{c.left < 0 ? t('Over the limit') : t('Left to order')}</span>
            <b className={c.left < 0 ? 'pill bad' : ''} data-testid="credit-left">
              {won(Math.abs(c.left))}
            </b>
          </span>
        ) : null}
      </div>
      <label className="form">
        {t('This store may owe up to (₩, empty: no limit)')}
        <input
          inputMode="numeric"
          value={text}
          data-testid="credit-limit"
          onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 9))}
        />
      </label>
      <SuggestedLimit
        linkId={linkId}
        limit={limit}
        onUse={(n) => {
          setText(String(n));
          act.setError(null);
        }}
      />
      {limit !== null ? (
        <Switch
          label={t('Refuse orders over the limit')}
          sub={
            block
              ? t('The store is asked to pay something first or order less.')
              : t('Off: the order comes in and waits for you to confirm it.')
          }
          checked={block}
          disabled={act.busy}
          onChange={setBlock}
        />
      ) : null}
      <ErrorNote error={act.error} />
      <button disabled={act.busy || !dirty} data-testid="credit-save">
        {t('Save')}
      </button>
    </form>
  );
}

/**
 * Decided 2026-12-31: a limit worth considering, with how it was made. Use only fills the field;
 * nothing is set until Save. Not shown with Smart defaults off, or once the field says the same.
 */
function SuggestedLimit({
  linkId,
  limit,
  onUse,
}: {
  linkId: string;
  limit: number | null;
  onUse: (n: number) => void;
}) {
  const on = useSmartDefaults();
  const s = useLoad(
    () =>
      on ? get<Suggestion>(`/market/customers/${linkId}/credit/suggestion`) : Promise.resolve(null),
    [linkId, on],
  ).data;
  if (!s || s.suggested === null || s.suggested === limit) return null;
  const { suggested } = s;
  return (
    <div className="stack" style={{ gap: 4 }} data-testid="credit-suggestion">
      <div className="row between">
        <b>{t('Suggested limit: {amount}', { amount: won(suggested) })}</b>
        <button
          type="button"
          className="ghost small"
          onClick={() => onUse(suggested)}
          data-testid="credit-suggestion-use"
        >
          {t('Use this')}
        </button>
      </div>
      <span className="muted small">
        {s.paidBack
          ? t(
              'In the last {days} days it owed up to {most} and paid it back. This adds one usual delivery, {usual}.',
              { days: s.days, most: won(s.paidBack), usual: won(s.usualDelivery ?? 0) },
            )
          : t(
              'In the last {days} days it always paid on the day. This is one usual delivery, {usual}.',
              {
                days: s.days,
                usual: won(s.usualDelivery ?? 0),
              },
            )}
      </span>
    </div>
  );
}

/** On the store's order review: what is left of its credit with this order, or how far over. */
export function CreditLine({ supplierId, total }: { supplierId: string; total: number }) {
  const state = useLoad(() => get<Credit>(`/market/suppliers/${supplierId}/credit`), [supplierId]);
  const c = state.data;
  if (!c || c.left === null) return null;
  const left = c.left - total;
  if (left >= 0)
    return (
      <div className="row between small muted" data-testid="credit-line">
        <span>{t('Credit left after this order')}</span>
        <span>{won(left)}</span>
      </div>
    );
  return (
    <div className={`notice ${c.block ? 'error' : 'warn'}`} data-testid="credit-line">
      {c.block
        ? t('{over} over your credit limit. Pay something first, or order less.', {
            over: won(-left),
          })
        : t('{over} over your credit limit. The supplier checks the order before confirming it.', {
            over: won(-left),
          })}
    </div>
  );
}
