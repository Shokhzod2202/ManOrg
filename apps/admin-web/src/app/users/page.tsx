'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../components/ui';
import { get, post } from '../../lib/api';
import { shortDate } from '../../lib/format';
import { useAction, useLoad } from '../../lib/use-load';

interface UserRow {
  id: string;
  name: string;
  email: string | null;
  createdAt: string;
  deleted: boolean;
  telegramLinked: boolean;
  activeOrganizations: number;
}
interface UserDetail {
  id: string;
  name: string;
  email: string | null;
  locale: string;
  createdAt: string;
  deleted: boolean;
  hasPassword: boolean;
  telegramLinked: boolean;
  memberships: {
    id: string;
    role: string;
    status: string;
    owner: boolean;
    organization: { id: string; name: string; typeLabel: string };
  }[];
}

function UserDetailView({ id }: { id: string }) {
  const state = useLoad(() => get<UserDetail>(`/platform-admin/users/${id}`, { org: null }), [id]);
  const act = useAction();
  const [done, setDone] = useState<string | null>(null);
  return (
    <Loaded state={state}>
      {(u) => (
        <div className="stack">
          <PageHead
            title={u.name}
            sub={u.email ?? 'No email (Telegram sign-in)'}
            actions={
              <Link className="btn ghost" href="/users">
                All accounts
              </Link>
            }
          />
          <div className="card">
            <dl className="kv">
              <dt>Since</dt>
              <dd>{shortDate(u.createdAt)}</dd>
              <dt>Language</dt>
              <dd>{u.locale}</dd>
              <dt>Email sign-in</dt>
              <dd>{u.hasPassword ? 'Set up' : 'Not set up'}</dd>
              <dt>Telegram</dt>
              <dd>{u.telegramLinked ? 'Linked' : 'Not linked'}</dd>
              <dt>Status</dt>
              <dd>{u.deleted ? 'Deleted' : 'Active'}</dd>
            </dl>
          </div>
          <div className="card">
            <h3>Organizations</h3>
            <table>
              <tbody>
                {u.memberships.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link href={`/organizations?id=${m.organization.id}`}>
                        {m.organization.name}
                      </Link>
                    </td>
                    <td>{m.organization.typeLabel}</td>
                    <td>{m.owner ? 'Owner' : m.role}</td>
                    <td className="muted small">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card stack">
            <h3>Help with sign-in</h3>
            {done ? <div className="notice">{done}</div> : null}
            <ErrorNote error={act.error} />
            <div className="row">
              <button
                className="ghost"
                disabled={act.busy || !u.email}
                onClick={async () => {
                  const r = await act.run(() =>
                    post(`/platform-admin/users/${u.id}/password-reset`, undefined, { org: null }),
                  );
                  if (r) setDone(`A password reset link went to ${u.email}.`);
                }}
              >
                Send a password reset email
              </button>
              <button
                className="danger"
                disabled={act.busy}
                onClick={async () => {
                  const r = await act.run(() =>
                    post<{ sessionsEnded: number }>(
                      `/platform-admin/users/${u.id}/sign-out-everywhere`,
                      undefined,
                      { org: null },
                    ),
                  );
                  if (r) setDone(`Signed out of ${r.sessionsEnded} sessions.`);
                }}
              >
                Sign out everywhere
              </button>
            </div>
          </div>
        </div>
      )}
    </Loaded>
  );
}

function UserList() {
  const [q, setQ] = useState('');
  const state = useLoad(
    () =>
      get<{ items: UserRow[] }>(`/platform-admin/users?limit=100&q=${encodeURIComponent(q)}`, {
        org: null,
      }),
    [q],
  );
  return (
    <div className="stack">
      <PageHead title="Accounts" />
      <input
        placeholder="Search by name or email"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No accounts match.">
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th className="num">Organizations</th>
                  <th>Since</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((u) => (
                  <tr key={u.id} style={{ opacity: u.deleted ? 0.5 : 1 }}>
                    <td>
                      <Link href={`/users?id=${u.id}`}>{u.name}</Link>
                      {u.telegramLinked ? (
                        <span className="pill grey" style={{ marginLeft: 6 }}>
                          Telegram
                        </span>
                      ) : null}
                    </td>
                    <td className="small">{u.email ?? '—'}</td>
                    <td className="num">{u.activeOrganizations}</td>
                    <td className="small">{shortDate(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Loaded>
    </div>
  );
}

function Page() {
  const id = useSearchParams().get('id');
  return id ? <UserDetailView id={id} /> : <UserList />;
}

export default function Users() {
  return (
    <Suspense>
      <Page />
    </Suspense>
  );
}
