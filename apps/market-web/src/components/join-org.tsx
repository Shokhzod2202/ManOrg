'use client';
/**
 * Decided 2026-12-11 (owner): anyone can ask to join an existing organization of any kind,
 * at sign-up, while waiting, and in Organization management. The search shows public details
 * only; the request goes to that organization's admins. Organization management also lists the
 * person's organizations, with Leave, and for an owner Delete (password; restorable 30 days).
 */
import { type FormEvent, useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { mark, t } from '../lib/i18n';
import { type OrgType, useSession } from '../lib/session';
import { useAction, useLoad } from '../lib/use-load';
import { ErrorNote, FieldError } from './ui';

export interface FoundOrg {
  id: string;
  name: string;
  type: OrgType;
  typeLabel: string;
  address: string | null;
  description: string | null;
  myStatus: 'active' | 'pending' | null;
}

export interface MyOrg {
  membershipId: string;
  status: 'active' | 'pending';
  role: 'admin' | 'employee';
  manager?: boolean;
  owner: boolean;
  requestedAt: string;
  canRestore: boolean;
  organization: {
    id: string;
    name: string;
    type: OrgType;
    typeLabel: string;
    suspended: boolean;
    deletedAt: string | null;
    restorableUntil: string | null;
  };
}

export const KIND_CHIPS: { type: OrgType; label: string }[] = [
  { type: 'contractor', label: mark('Store') },
  { type: 'distributor', label: mark('Distributor') },
  { type: 'provider', label: mark('Producer or bakery') },
];

/** The kind of organization, then its name; the results show public details only. */
export function OrgSearch({
  picked,
  onPick,
  onSent,
  sendNow = true,
}: {
  picked?: FoundOrg | null;
  onPick?: (o: FoundOrg | null) => void;
  /** Called after a request was sent (sendNow), with the organization. */
  onSent?: (o: FoundOrg) => void;
  /** False at sign-up: picking only chooses; the request is sent with the new account. */
  sendNow?: boolean;
}) {
  const [type, setType] = useState<OrgType>('contractor');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const act = useAction();
  const [sent, setSent] = useState<string[]>([]);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const found = useLoad(
    () =>
      debounced.length < 2
        ? Promise.resolve({ items: [] as FoundOrg[] })
        : get<{ items: FoundOrg[] }>(
            `/organizations?limit=8&type=${type}&q=${encodeURIComponent(debounced)}`,
            { org: null },
          ),
    [debounced, type],
  );
  return (
    <div className="stack" style={{ gap: 10 }} data-testid="org-search">
      <div className="chips" role="radiogroup" aria-label={t('Kind of business')}>
        {KIND_CHIPS.map((k) => (
          <button
            key={k.type}
            type="button"
            role="radio"
            aria-checked={type === k.type}
            className={`chip-btn${type === k.type ? ' on' : ''}`}
            onClick={() => setType(k.type)}
          >
            {t(k.label)}
          </button>
        ))}
      </div>
      <input
        type="search"
        placeholder={t('Organization name')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label={t('Organization name')}
        data-testid="org-search-input"
      />
      <ErrorNote error={act.error ?? found.error} />
      {debounced.length >= 2 && found.data && !found.data.items.length && !found.loading ? (
        <p className="muted small">
          {t('No organization with that name. Check the spelling or the kind.')}
        </p>
      ) : null}
      <div className="list">
        {(found.data?.items ?? []).map((o) => {
          const status = sent.includes(o.id) ? 'pending' : o.myStatus;
          const isPicked = picked?.id === o.id;
          return (
            <div key={o.id} className={`list-row${isPicked ? ' picked' : ''}`}>
              <span className="grow">
                <b>{o.name}</b>
                <span className="muted small block">
                  {t(KIND_CHIPS.find((k) => k.type === o.type)?.label ?? o.typeLabel)}
                </span>
                {o.address ? <span className="muted small block">{o.address}</span> : null}
                {o.description ? <span className="muted small block">{o.description}</span> : null}
              </span>
              {status === 'active' ? (
                <span className="pill">{t('Member')}</span>
              ) : status === 'pending' ? (
                <span className="pill grey">{t('Waiting')}</span>
              ) : sendNow ? (
                <button
                  type="button"
                  className="small"
                  disabled={act.busy}
                  data-testid="ask-to-join"
                  onClick={() =>
                    void act
                      .run(() =>
                        post(`/organizations/${o.id}/applications`, undefined, { org: null }),
                      )
                      .then((r) => {
                        if (!r) return;
                        setSent((s) => [...s, o.id]);
                        onSent?.(o);
                      })
                  }
                >
                  {t('Ask to join')}
                </button>
              ) : (
                <button
                  type="button"
                  className={`small${isPicked ? '' : ' ghost'}`}
                  onClick={() => onPick?.(isPicked ? null : o)}
                  data-testid="pick-org"
                >
                  {isPicked ? t('Chosen') : t('Choose')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Requests waiting for an answer, with Cancel. */
export function PendingRequests({ items, onChange }: { items: MyOrg[]; onChange: () => void }) {
  const act = useAction();
  if (!items.length) return null;
  return (
    <div className="list" data-testid="pending-requests">
      {items.map((m) => (
        <div key={m.membershipId} className="list-row">
          <span className="grow">
            <b>{m.organization.name}</b>
            <span className="muted small block">
              {t('Waiting for its admins to approve your request.')}
            </span>
          </span>
          <button
            className="ghost small"
            disabled={act.busy}
            onClick={() =>
              void act
                .run(() =>
                  post(`/organizations/${m.organization.id}/leave`, undefined, { org: null }),
                )
                .then((r) => r && onChange())
            }
          >
            {t('Cancel')}
          </button>
        </div>
      ))}
      <ErrorNote error={act.error} />
    </div>
  );
}

function DeleteOrg({ m, onDone }: { m: MyOrg; onDone: () => void }) {
  const act = useAction();
  const [password, setPassword] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    const r = await act.run(() =>
      post(`/organizations/${m.organization.id}/delete`, { password }, { org: null }),
    );
    if (r) onDone();
  }
  return (
    <form className="form delete-org" onSubmit={submit} data-testid="delete-org">
      <p className="small">
        {t(
          '{name} will be hidden from search and nobody can open it. Nothing is erased: you can restore it here for 30 days.',
          { name: m.organization.name },
        )}
      </p>
      <label>
        {t('Your password')}
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
        <FieldError fields={act.fields} name="password" />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button className="danger" disabled={act.busy || !password}>
          {t('Delete the organization')}
        </button>
      </div>
    </form>
  );
}

/** The person's organizations, with ⋯: Leave, and Delete for the owner; Restore when deleted. */
export function MyOrganizations({ refreshKey = 0 }: { refreshKey?: number }) {
  const { reloadMe, chooseOrg, org } = useSession();
  const state = useLoad(
    () => get<{ items: MyOrg[] }>('/me/organizations', { org: null }),
    [refreshKey],
  );
  const act = useAction();
  const [menu, setMenu] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const reload = async () => {
    setMenu(null);
    setDeleting(null);
    await state.reload();
    await reloadMe();
  };
  const items = state.data?.items ?? [];
  const pending = items.filter((m) => m.status === 'pending');
  const mine = items.filter((m) => m.status === 'active');
  return (
    <section className="card stack" data-testid="my-organizations">
      <h2>{t('My organizations')}</h2>
      {state.loading && !state.data ? <p className="muted">{t('Loading…')}</p> : null}
      <ErrorNote error={state.error ?? act.error} />
      {note ? <p className="notice">{note}</p> : null}
      <div className="list">
        {mine.map((m) => {
          const d = m.organization.deletedAt;
          const open = menu === m.organization.id;
          return (
            <div key={m.membershipId} className="stack" style={{ gap: 6 }}>
              <div className="list-row">
                <span className="grow">
                  <b>{m.organization.name}</b>
                  <span className="muted small block">
                    {t(KIND_CHIPS.find((k) => k.type === m.organization.type)?.label ?? '')} ·{' '}
                    {m.owner
                      ? t('Owner')
                      : m.role === 'admin'
                        ? t('Admin')
                        : m.manager
                          ? t('Manager')
                          : t('Employee')}
                  </span>
                  {d ? (
                    <span className="small block bad-text">
                      {m.canRestore
                        ? t('Deleted. You can restore it until {date}.', {
                            date: new Date(m.organization.restorableUntil!).toLocaleDateString(),
                          })
                        : t('Deleted. Ask Haydar.Store support to restore it.')}
                    </span>
                  ) : org?.organization.id === m.organization.id ? (
                    <span className="muted small block">{t('Open now')}</span>
                  ) : null}
                </span>
                {d && m.canRestore ? (
                  <button
                    className="small"
                    disabled={act.busy}
                    data-testid="restore-org"
                    onClick={() =>
                      void act
                        .run(() =>
                          post(`/organizations/${m.organization.id}/restore`, undefined, {
                            org: null,
                          }),
                        )
                        .then(async (r) => {
                          if (!r) return;
                          setNote(t('{name} is back.', { name: m.organization.name }));
                          await reload();
                        })
                    }
                  >
                    {t('Restore')}
                  </button>
                ) : null}
                {/* Decided 2026-12-29 (issue 140): a bakery too; it opens in the Bakery app, signed in. */}
                {!d && org?.organization.id !== m.organization.id ? (
                  <button className="ghost small" onClick={() => chooseOrg(m.organization.id)}>
                    {t('Open')}
                  </button>
                ) : null}
                {!d ? (
                  <button
                    className="icon-btn"
                    aria-label={t('More')}
                    aria-expanded={open}
                    data-testid="org-menu"
                    onClick={() => setMenu(open ? null : m.organization.id)}
                  >
                    ⋯
                  </button>
                ) : null}
              </div>
              {open ? (
                <div className="menu-list" role="menu">
                  <button
                    role="menuitem"
                    className="ghost"
                    disabled={act.busy}
                    onClick={() => {
                      if (!window.confirm(t('Leave {name}?', { name: m.organization.name })))
                        return;
                      void act
                        .run(() =>
                          post(`/organizations/${m.organization.id}/leave`, undefined, {
                            org: null,
                          }),
                        )
                        .then(async (r) => {
                          if (!r) return;
                          setNote(t('You left {name}.', { name: m.organization.name }));
                          await reload();
                        });
                    }}
                  >
                    {t('Leave the organization')}
                  </button>
                  {m.owner ? (
                    <button
                      role="menuitem"
                      className="ghost danger-text"
                      onClick={() => setDeleting(m.organization.id)}
                    >
                      {t('Delete the organization')}
                    </button>
                  ) : null}
                </div>
              ) : null}
              {deleting === m.organization.id ? (
                <DeleteOrg
                  m={m}
                  onDone={() => {
                    setNote(
                      t('{name} was deleted. You can restore it here for 30 days.', {
                        name: m.organization.name,
                      }),
                    );
                    void reload();
                  }}
                />
              ) : null}
            </div>
          );
        })}
      </div>
      {pending.length ? (
        <>
          <h3>{t('Waiting for approval')}</h3>
          <PendingRequests items={pending} onChange={() => void reload()} />
        </>
      ) : null}
    </section>
  );
}

/** "Join an organization" panel for Organization management. */
export function JoinOrganization({ onSent }: { onSent?: () => void }) {
  const [sent, setSent] = useState<string | null>(null);
  return (
    <section className="card stack" data-testid="join-organization">
      <h2>{t('Join an organization')}</h2>
      <p className="muted small">
        {t('Choose the kind, then find it by name. Its admins approve your request.')}
      </p>
      {sent ? (
        <p className="notice">
          {t('Request sent to {name}. You will be told when it is approved.', { name: sent })}
        </p>
      ) : null}
      <OrgSearch
        onSent={(o) => {
          setSent(o.name);
          onSent?.();
        }}
      />
    </section>
  );
}
