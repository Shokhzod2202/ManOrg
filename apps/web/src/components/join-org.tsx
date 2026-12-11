'use client';
/**
 * Decided 2026-12-11 (owner): in Organization management everyone sees their organizations,
 * with Leave, and for the owner Delete (password; restorable for 30 days) and Restore, and can
 * ask to join another organization of any kind found by name (public details only).
 * Same as the store app (apps/market-web/src/components/join-org.tsx).
 */
import { type FormEvent, useEffect, useState } from 'react';
import { get, post } from '../lib/api';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { useApi } from '../lib/use-api';
import { confirmAction } from './confirm';
import { MoreMenu } from './menu';
import { useRun } from './org-parts';
import { ErrorBox, Loading } from './ui';

type OrgType = 'provider' | 'contractor' | 'distributor';
interface FoundOrg {
  id: string;
  name: string;
  type: OrgType;
  address: string | null;
  description: string | null;
  myStatus: 'active' | 'pending' | null;
}
interface MyOrg {
  membershipId: string;
  status: 'active' | 'pending';
  role: 'admin' | 'employee';
  owner: boolean;
  canRestore: boolean;
  organization: {
    id: string;
    name: string;
    type: OrgType;
    deletedAt: string | null;
    restorableUntil: string | null;
  };
}

const KINDS: OrgType[] = ['provider', 'contractor', 'distributor'];
const kindLabel = (type: OrgType) =>
  type === 'provider'
    ? t('Producer or bakery')
    : type === 'contractor'
      ? t('Store')
      : t('Distributor');

export function MyOrganizations({ refreshKey }: { refreshKey: number }) {
  const s = useSession();
  const list = useApi<{ items: MyOrg[] }>(`/me/organizations?r=${refreshKey}`);
  const r = useRun();
  const [deleting, setDeleting] = useState<MyOrg | null>(null);
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const after = async (text: string) => {
    setNote(text);
    setDeleting(null);
    setPassword('');
    await list.reload();
    await s.reload();
  };
  async function leave(m: MyOrg) {
    if (!(await confirmAction(t('Leave {name}?', { name: m.organization.name }), { danger: true })))
      return;
    const ok = await r.run(() =>
      post(`/organizations/${m.organization.id}/leave`, undefined, { org: null }),
    );
    if (ok !== undefined) await after(t('You left {name}.', { name: m.organization.name }));
  }
  async function remove(e: FormEvent) {
    e.preventDefault();
    if (!deleting) return;
    const ok = await r.run(() =>
      post(`/organizations/${deleting.organization.id}/delete`, { password }, { org: null }),
    );
    if (ok !== undefined)
      await after(
        t('{name} was deleted. You can restore it here for 30 days.', {
          name: deleting.organization.name,
        }),
      );
  }
  const items = list.data?.items ?? [];
  return (
    <section className="card stack" data-testid="my-organizations">
      <h2>{t('My organizations')}</h2>
      {list.loading && !list.data ? <Loading /> : null}
      {list.error ? <ErrorBox error={list.error} onRetry={() => void list.reload()} /> : null}
      {r.error ? <ErrorBox error={r.error} inlineFields /> : null}
      {note ? <p className="notice">{note}</p> : null}
      {items.map((m) => {
        const d = m.organization.deletedAt;
        return (
          <div key={m.membershipId} className="row between wrap" data-testid="my-org-row">
            <span>
              <b>{m.organization.name}</b>
              <br />
              <span className="muted small">
                {kindLabel(m.organization.type)} ·{' '}
                {m.status === 'pending'
                  ? t('Waiting for approval')
                  : m.owner
                    ? t('Owner')
                    : m.role === 'admin'
                      ? t('Admin')
                      : t('Employee')}
              </span>
              {d ? (
                <>
                  <br />
                  <span className="small error">
                    {m.canRestore
                      ? t('Deleted. You can restore it until {date}.', {
                          date: new Date(m.organization.restorableUntil!).toLocaleDateString(),
                        })
                      : t('Deleted. Ask Haydar.Store support to restore it.')}
                  </span>
                </>
              ) : null}
            </span>
            {d && m.canRestore ? (
              <button
                className="btn small-btn"
                disabled={r.busy}
                onClick={() =>
                  void r
                    .run(() =>
                      post(`/organizations/${m.organization.id}/restore`, undefined, { org: null }),
                    )
                    .then((ok) =>
                      ok === undefined
                        ? undefined
                        : after(t('{name} is back.', { name: m.organization.name })),
                    )
                }
              >
                {t('Restore')}
              </button>
            ) : d ? null : m.status === 'pending' ? (
              <button
                className="btn ghost small-btn"
                disabled={r.busy}
                onClick={() => void leave(m)}
              >
                {t('Cancel')}
              </button>
            ) : (
              <MoreMenu
                label={t('Actions for {name}', { name: m.organization.name })}
                items={[
                  { label: t('Leave the organization'), onSelect: () => void leave(m) },
                  ...(m.owner
                    ? [
                        {
                          label: t('Delete the organization'),
                          danger: true,
                          onSelect: () => setDeleting(m),
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </div>
        );
      })}
      {deleting ? (
        <form className="stack" onSubmit={remove} data-testid="delete-org">
          <p className="small">
            {t(
              '{name} will be hidden from search and nobody can open it. Nothing is erased: you can restore it here for 30 days.',
              { name: deleting.organization.name },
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
          </label>
          <div className="row">
            <button className="btn danger" disabled={r.busy || !password}>
              {t('Delete the organization')}
            </button>
            <button type="button" className="btn ghost" onClick={() => setDeleting(null)}>
              {t('Cancel')}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

export function JoinOrganization({ onSent }: { onSent: () => void }) {
  const [type, setType] = useState<OrgType>('provider');
  const [q, setQ] = useState('');
  const [found, setFound] = useState<FoundOrg[] | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const r = useRun();
  useEffect(() => {
    const query = q.trim();
    if (query.length < 2) {
      setFound(null);
      return;
    }
    let live = true;
    const id = setTimeout(() => {
      void get<{ items: FoundOrg[] }>(
        `/organizations?limit=8&type=${type}&q=${encodeURIComponent(query)}`,
        { org: null },
      )
        .then((res) => live && setFound(res.items))
        .catch(() => live && setFound([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(id);
    };
  }, [q, type]);
  return (
    <section className="card stack" data-testid="join-organization">
      <h2>{t('Join an organization')}</h2>
      <span className="muted small">
        {t('Choose the kind, then find it by name. Its admins approve your request.')}
      </span>
      <div className="tabs" role="radiogroup" aria-label={t('Kind of business')}>
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={type === k}
            className={type === k ? 'on' : ''}
            onClick={() => setType(k)}
          >
            {kindLabel(k)}
          </button>
        ))}
      </div>
      <input
        type="text"
        inputMode="search"
        placeholder={t('Organization name')}
        aria-label={t('Organization name')}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {sent ? (
        <p className="notice">
          {t('Request sent to {name}. You will be told when it is approved.', { name: sent })}
        </p>
      ) : null}
      {r.error ? <ErrorBox error={r.error} /> : null}
      {found && !found.length ? (
        <span className="muted small">
          {t('No organization with that name. Check the spelling or the kind.')}
        </span>
      ) : null}
      {(found ?? []).map((o) => (
        <div key={o.id} className="row between wrap">
          <span>
            <b>{o.name}</b>
            <br />
            <span className="muted small">
              {kindLabel(o.type)}
              {o.address ? ` · ${o.address}` : ''}
            </span>
            {o.description ? (
              <>
                <br />
                <span className="muted small">{o.description}</span>
              </>
            ) : null}
          </span>
          {o.myStatus === 'active' ? (
            <span className="pill">{t('Member')}</span>
          ) : o.myStatus === 'pending' || sent === o.name ? (
            <span className="pill">{t('Waiting')}</span>
          ) : (
            <button
              className="btn small-btn"
              disabled={r.busy}
              onClick={() =>
                void r
                  .run(() => post(`/organizations/${o.id}/applications`, undefined, { org: null }))
                  .then((ok) => {
                    if (ok === undefined) return;
                    setSent(o.name);
                    onSent();
                  })
              }
            >
              {t('Ask to join')}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
