'use client';
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { t } from '../lib/i18n';

/**
 * A date typed as text ("2026-12-31", "2026.12.31", "2026/12/31" or "20261231"), as YYYY-MM-DD.
 * Null when it is not a real day.
 */
export function parseDay(text: string): string | null {
  const v = text.trim();
  const m =
    v.match(/^(\d{4})[-./ ](\d{1,2})[-./ ](\d{1,2})$/) ?? v.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d)
    return null;
  return date.toISOString().slice(0, 10);
}

/**
 * Decided 2026-12-08 (owner): a date field you can type in, with a small calendar icon that opens
 * the phone's date picker. The picker is a real date input laid over the icon, so it opens on
 * every phone (iPhone too) without script.
 */
export function DateField({
  value,
  onChange,
  min,
  max,
  label,
  required,
}: {
  /** YYYY-MM-DD, or '' for none. */
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  /** Names the picker for screen readers. */
  label: string;
  required?: boolean;
}) {
  const [text, setText] = useState(value);
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(value);
    setBad(false);
  }, [value]);
  function typed(next: string) {
    setText(next);
    if (!next.trim()) {
      setBad(false);
      onChange('');
      return;
    }
    const day = parseDay(next);
    setBad(!day);
    if (day) onChange(day);
  }
  return (
    <span className="date-field">
      <span className="date-field-box">
        <input
          value={text}
          onChange={(e) => typed(e.target.value)}
          onBlur={() => {
            const day = parseDay(text);
            if (day) setText(day);
          }}
          placeholder={t('YYYY-MM-DD')}
          inputMode="numeric"
          autoComplete="off"
          required={required}
          aria-invalid={bad || undefined}
          aria-label={label}
        />
        <span className="date-field-icon" aria-hidden>
          <Icon name="cal" size={20} />
        </span>
        <input
          type="date"
          className="date-field-picker"
          value={parseDay(text) ?? ''}
          min={min}
          max={max}
          onChange={(e) => typed(e.target.value)}
          aria-label={t('Pick {what} on a calendar', { what: label })}
          tabIndex={-1}
        />
      </span>
      {bad ? <span className="field-error">{t('Type the date like 2026-12-31.')}</span> : null}
    </span>
  );
}
