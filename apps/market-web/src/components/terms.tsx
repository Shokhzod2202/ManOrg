'use client';
import { type FormEvent, useState } from 'react';
import { weekday, won } from '../lib/format';
import { t } from '../lib/i18n';

export interface Terms {
  deliveryWeekdays: number[];
  cutoffDaysBefore: number;
  cutoffTime: string;
  minOrderValue: number | null;
}
export interface TierOption {
  id: string;
  name: string;
  discountPercent: number;
  archived: boolean;
}
/** Sunday first, as the API counts weekdays. */
export const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];

/** "Tue, Fri · order by 15:00, 2 days before · minimum ₩150,000" */
export function termsText(terms: Terms): string {
  const days = terms.deliveryWeekdays.length
    ? terms.deliveryWeekdays.map((d) => weekday(d)).join(', ')
    : t('Any day');
  const before =
    terms.cutoffDaysBefore === 0
      ? t('the same day')
      : terms.cutoffDaysBefore === 1
        ? t('the day before')
        : t('{n} days before', { n: terms.cutoffDaysBefore });
  const text = t('{days} · order by {time}, {before}', {
    days,
    time: terms.cutoffTime,
    before,
  });
  return terms.minOrderValue
    ? `${text} · ${t('minimum {amount}', { amount: won(terms.minOrderValue) })}`
    : text;
}

/**
 * Decided 2026-12-06 (store plan): a distributor picks a store's price tier, delivery days, order
 * cut-off and minimum order in one place, when accepting it or later.
 */
export function TermsForm({
  tiers,
  tierId,
  terms,
  submitLabel,
  busy,
  onSubmit,
}: {
  tiers: TierOption[];
  tierId: string | null;
  terms: Terms;
  submitLabel: string;
  busy: boolean;
  onSubmit: (v: { tierId: string | null } & Terms) => void;
}) {
  const [tier, setTier] = useState(tierId ?? '');
  const [days, setDays] = useState<number[]>(terms.deliveryWeekdays);
  const [before, setBefore] = useState(String(terms.cutoffDaysBefore));
  const [time, setTime] = useState(terms.cutoffTime);
  const [min, setMin] = useState(terms.minOrderValue ? String(terms.minOrderValue) : '');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({
      tierId: tier || null,
      deliveryWeekdays: days,
      cutoffDaysBefore: Number(before),
      cutoffTime: time,
      minOrderValue: min ? Number(min) : null,
    });
  };
  return (
    <form className="form" onSubmit={submit}>
      <fieldset className="seg-field">
        <legend>{t('Price tier')}</legend>
        <div className="seg">
          {[{ id: '', name: t('Base price'), discountPercent: 0, archived: false }, ...tiers]
            .filter((t) => !t.archived || t.id === tierId)
            .map((t) => (
              <button
                key={t.id || 'base'}
                type="button"
                className={tier === t.id ? 'on' : ''}
                aria-pressed={tier === t.id}
                onClick={() => setTier(t.id)}
              >
                {t.name}
                {t.discountPercent ? ` ${t.discountPercent}%` : ''}
              </button>
            ))}
        </div>
      </fieldset>
      <fieldset className="seg-field">
        <legend>{t('Delivery days (none chosen: any day)')}</legend>
        <div className="row" style={{ gap: 6 }}>
          {WEEKDAYS.map((d, i) => {
            const on = days.includes(i);
            return (
              <button
                key={d}
                type="button"
                className={`chip-btn${on ? ' on' : ''}`}
                aria-pressed={on}
                onClick={() => setDays(on ? days.filter((x) => x !== i) : [...days, i].sort())}
              >
                {weekday(d)}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="row">
        <label style={{ flex: 1 }}>
          {t('Order by (time)')}
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <label style={{ flex: 1 }}>
          {t('Days before delivery')}
          <input
            type="number"
            min={0}
            max={14}
            inputMode="numeric"
            value={before}
            onChange={(e) => setBefore(e.target.value)}
            required
          />
        </label>
      </div>
      <label>
        {t('Minimum order (₩, optional)')}
        <input
          type="number"
          min={0}
          step={1000}
          inputMode="numeric"
          value={min}
          onChange={(e) => setMin(e.target.value)}
        />
      </label>
      <button disabled={busy}>{submitLabel}</button>
    </form>
  );
}
