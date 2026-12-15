'use client';
import type { ReactNode } from 'react';
import { t } from '../lib/i18n';

export function PageHead({
  title,
  sub,
  actions,
}: {
  title: string;
  sub?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {sub ? <p className="muted">{sub}</p> : null}
      </div>
      {actions ? <div className="row">{actions}</div> : null}
    </div>
  );
}

/** Loading, error and empty states in one place, so every screen has all three. */
export function Loaded<T>({
  state,
  empty,
  isEmpty,
  children,
}: {
  state: { data: T | null; error: string | null; loading: boolean; reload: () => void };
  empty?: ReactNode;
  isEmpty?: (d: T) => boolean;
  children: (d: T) => ReactNode;
}) {
  if (state.error)
    return (
      <div className="notice error row between">
        <span>{state.error}</span>
        <button className="ghost" onClick={() => state.reload()}>
          {t('Try again')}
        </button>
      </div>
    );
  if (state.loading && state.data === null) return <div className="empty">{t('Loading…')}</div>;
  if (state.data === null) return null;
  if (isEmpty?.(state.data)) return <div className="empty">{empty ?? t('Nothing here yet.')}</div>;
  return <>{children(state.data)}</>;
}

export function FieldError({ fields, name }: { fields: Record<string, string[]>; name: string }) {
  const msg = fields[name]?.[0];
  return msg ? <span className="field-error">{msg}</span> : null;
}

export function ErrorNote({ error }: { error: string | null }) {
  return error ? <div className="notice error">{error}</div> : null;
}

export function HalalPill({ status }: { status: string }) {
  if (status === 'halal') return <span className="pill">{t('Halal')}</span>;
  if (status === 'not_halal') return <span className="pill bad">{t('Not halal')}</span>;
  return <span className="pill grey">{t('Halal unknown')}</span>;
}
