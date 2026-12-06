'use client';
import { type FormEvent, useState } from 'react';
import { won } from '../lib/format';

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
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Tue, Fri · order by 15:00, 2 days before · minimum ₩150,000" */
export function termsText(t: Terms): string {
  const days = t.deliveryWeekdays.length
    ? t.deliveryWeekdays.map((d) => WEEKDAYS[d]).join(', ')
    : 'Any day';
  const before =
    t.cutoffDaysBefore === 0
      ? 'the same day'
      : t.cutoffDaysBefore === 1
        ? 'the day before'
        : `${t.cutoffDaysBefore} days before`;
  const min = t.minOrderValue ? ` · minimum ${won(t.minOrderValue)}` : '';
  return `${days} · order by ${t.cutoffTime}, ${before}${min}`;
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
        <legend>Price tier</legend>
        <div className="seg">
          {[{ id: '', name: 'Base price', discountPercent: 0, archived: false }, ...tiers]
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
        <legend>Delivery days (none chosen: any day)</legend>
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
                {d}
              </button>
            );
          })}
        </div>
      </fieldset>
      <div className="row">
        <label style={{ flex: 1 }}>
          Order by (time)
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} required />
        </label>
        <label style={{ flex: 1 }}>
          Days before delivery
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
        Minimum order (₩, optional)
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
