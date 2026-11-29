'use client';

import { useEffect, useState } from 'react';
import { t } from '../lib/i18n';
import { API_REFUSED, type ApiError } from '../lib/api';
import { dismiss, subscribe, type Toast, toast } from '../lib/toast';

/** Decided 2026-11-30: the big done / not saved messages (see lib/toast.ts). */
export function Toaster() {
  const [items, setItems] = useState<Toast[]>([]);
  useEffect(() => subscribe(setItems), []);
  useEffect(() => {
    const onRefused = (ev: Event) => {
      const err = (ev as CustomEvent<ApiError>).detail;
      const reasons = err.fields ? [...new Set(Object.values(err.fields).flat())] : [];
      toast.error(
        t('Not saved'),
        reasons.length ? reasons.map((r) => t(r)).join(' ') : t(err.message),
      );
    };
    window.addEventListener(API_REFUSED, onRefused);
    return () => window.removeEventListener(API_REFUSED, onRefused);
  }, []);
  return (
    <div className="toasts" aria-live="polite">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          className={`toast ${x.kind}`}
          role={x.kind === 'error' ? 'alert' : 'status'}
          data-testid="toast"
          onClick={() => dismiss(x.id)}
          aria-label={`${x.title}. ${t('Close')}`}
        >
          <span className="toast-icon" aria-hidden>
            {x.kind === 'ok' ? '✓' : '!'}
          </span>
          <span className="toast-text">
            <b>{x.title}</b>
            {x.detail ? <span>{x.detail}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * A save confirmation that used to be a small "Saved" label: shown as the big green message
 * whenever `msg` is set.
 */
export function Flash({ msg }: { msg: string | null | undefined }) {
  useEffect(() => {
    if (msg) toast.ok(t(msg));
  }, [msg]);
  return null;
}
