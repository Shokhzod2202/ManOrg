'use client';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorNote } from './ui';
import { get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useAction, useDebounced, useLoad } from '../lib/use-load';

export interface SupplierAccessState {
  access: {
    id: string;
    status: 'offered' | 'active';
    organization: { id: string; name: string };
  } | null;
}
interface Account {
  id: string;
  name: string;
  /** Already one of the store's connected suppliers. */
  connected: boolean;
}

/**
 * Decided 2026-12-29 (owner, issue 167): "Connecting the manual suppliers should be just giving
 * access to the real supplier." Replaces "Joined Haydar Store?", which archived the page: the store
 * picks the supplier's account, sees what it will get, and confirms. Nothing moves.
 */
export function SupplierAccess({
  supplier,
  onChanged,
}: {
  supplier: { id: string; name: string; mergedInto: { id: string; name: string | null } | null };
  onChanged: () => void;
}) {
  const path = `/market/custom-suppliers/${supplier.id}/access`;
  const state = useLoad(() => get<SupplierAccessState>(path), [path]);
  const act = useAction();
  const [open, setOpen] = useState(false);

  const give = async (organizationId: string) => {
    const r = await act.run(() => post<SupplierAccessState>(path, { organizationId }));
    if (!r) return;
    state.setData(r);
    setOpen(false);
    onChanged();
  };
  const takeBack = async (name: string) => {
    if (!window.confirm(t('Take the access back from {name}? The page stays as it is.', { name })))
      return;
    const r = await act.run(() => post<SupplierAccessState>(`${path}/end`));
    if (r) state.setData(r);
  };

  if (!state.data || state.data.access === undefined)
    return state.error ? <ErrorNote error={state.error} /> : null;
  const a = state.data.access;
  const old = supplier.mergedInto;

  return (
    <section className="card stack" data-testid="supplier-access">
      <h2 style={{ margin: 0 }}>{t('Let the supplier look after this page')}</h2>
      {a ? (
        <>
          <div className="notice">
            {a.status === 'active'
              ? t('Now looked after by {name}. Everything you had is still here.', {
                  name: a.organization.name,
                })
              : t('Waiting for {name} to accept. You keep ordering as before.', {
                  name: a.organization.name,
                })}
          </div>
          <button
            type="button"
            className="ghost"
            disabled={act.busy}
            data-testid="access-take-back"
            onClick={() => void takeBack(a.organization.name)}
          >
            {t('Take the access back')}
          </button>
        </>
      ) : old ? (
        <>
          <span className="muted small">
            {t(
              'You moved to {name} before. Bring this page back with everything it had, and let them look after it.',
              { name: old.name ?? supplier.name },
            )}
          </span>
          <button
            type="button"
            disabled={act.busy}
            data-testid="access-bring-back"
            onClick={() => void give(old.id)}
          >
            {t('Bring it back and give {name} access', { name: old.name ?? supplier.name })}
          </button>
        </>
      ) : open ? (
        <Give name={supplier.name} busy={act.busy} onGive={give} onCancel={() => setOpen(false)} />
      ) : (
        <>
          <span className="muted small">
            {t(
              'If this supplier uses Haydar, they can keep the items and prices right for you. Nothing is moved or removed.',
            )}
          </span>
          <button
            type="button"
            className="ghost"
            data-testid="access-open"
            onClick={() => setOpen(true)}
          >
            {t('Give the supplier access')}
          </button>
        </>
      )}
      <ErrorNote error={act.error} />
    </section>
  );
}

/** Step one picks the account, step two shows what it gets. */
function Give({
  name,
  busy,
  onGive,
  onCancel,
}: {
  name: string;
  busy: boolean;
  onGive: (id: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Account | null>(null);
  const query = useDebounced(q.trim());
  const linked = useLoad(() =>
    get<{ items: { organization: { id: string; name: string; type: string } }[] }>(
      '/market/suppliers',
    ),
  );
  const listed = useLoad(
    () =>
      get<{ items: { id: string; name: string }[] }>(
        `/market/directory?limit=50&q=${encodeURIComponent(query)}`,
      ),
    [query],
  );
  const mine = (linked.data?.items ?? [])
    .map((l) => l.organization)
    .filter((o) => o.type === 'distributor')
    .filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()))
    .map((o) => ({ id: o.id, name: o.name, connected: true }));
  const accounts: Account[] = [
    ...mine,
    ...(listed.data?.items ?? [])
      .filter((o) => !mine.some((m) => m.id === o.id))
      .map((o) => ({ id: o.id, name: o.name, connected: false })),
  ];

  if (picked)
    return (
      <div className="stack">
        <b>{t('What {name} gets', { name: picked.name })}</b>
        <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
          <li>{t('They see and change the items, their names and prices.')}</li>
          <li>{t('They see your past orders, and get new ones in their Haydar app.')}</li>
          <li>{t('A new price counts at once. You are told the old and the new one.')}</li>
          <li>{t('They never see your note, files, payments or tax invoices.')}</li>
          <li>{t('You can take the access back at any time.')}</li>
        </ul>
        <button
          type="button"
          disabled={busy}
          data-testid="access-give"
          onClick={() => void onGive(picked.id)}
        >
          {t('Give {name} access', { name: picked.name })}
        </button>
        <button type="button" className="ghost" onClick={() => setPicked(null)}>
          {t('Pick another account')}
        </button>
      </div>
    );
  return (
    <div className="stack">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('Find the Haydar account of {name}', { name })}
        aria-label={t('Find the Haydar account of {name}', { name })}
        enterKeyHint="search"
      />
      <ErrorNote error={linked.error ?? listed.error} />
      {accounts.length ? (
        <div className="list" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {accounts.map((o) => (
            <button
              key={o.id}
              type="button"
              className="list-row"
              data-testid="access-account"
              onClick={() => setPicked(o)}
            >
              <b className="grow" style={{ textAlign: 'start' }}>
                {o.name}
              </b>
              {o.connected ? <span className="pill">{t('Connected')}</span> : null}
            </button>
          ))}
        </div>
      ) : linked.data && listed.data ? (
        <div className="empty">
          {t('No account found. Ask them to list themselves in Find suppliers, or connect first.')}{' '}
          <Link href="/app/distributors">{t('Find suppliers')}</Link>
        </div>
      ) : null}
      <button type="button" className="ghost" onClick={onCancel}>
        {t('Cancel')}
      </button>
    </div>
  );
}
