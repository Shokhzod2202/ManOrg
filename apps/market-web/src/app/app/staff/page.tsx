'use client';
import { type FormEvent, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
import { shortDate } from '../../../lib/format';
import { t } from '../../../lib/i18n';

interface Member {
  id: string;
  role: 'admin' | 'employee';
  manager?: boolean;
  /** Punches without the location check; managers do unless switched off. */
  startAnywhere?: boolean;
  status: string;
  owner: boolean;
  title: string | null;
  version: number;
  workRoles?: string[];
  user: { id: string; name: string; email: string | null };
}
interface Application {
  id: string;
  kind: 'employee' | 'contractor';
  applicant: { name: string; email: string | null } | null;
}

interface Invite {
  id: string;
  email: string;
  role: 'admin' | 'employee';
  manager?: boolean;
  expiresAt: string;
}
interface InviteResult {
  result: 'added' | 'invited';
}

/**
 * Decided 2026-12-26 (owner): a store has three roles. A Manager is saved as an employee with the
 * manager mark, so they work shifts like staff and run the store like an admin.
 */
type Role = 'admin' | 'manager' | 'employee';
const roleOf = (m: { role: 'admin' | 'employee'; manager?: boolean }): Role =>
  m.role === 'admin' ? 'admin' : m.manager ? 'manager' : 'employee';
const roleLabel = (r: Role) =>
  r === 'admin' ? t('Admin') : r === 'manager' ? t('Manager') : t('Staff');
/** Only stores know the manager mark; a distributor's people keep to admin and staff. */
const roleBody = (r: Role, store: boolean) => ({
  role: r === 'admin' ? 'admin' : 'employee',
  ...(store && r !== 'admin' ? { manager: r === 'manager' } : {}),
});

const JOBS = ['driver', 'loader', 'picker'] as const;
const jobLabel = (j: (typeof JOBS)[number]) =>
  j === 'driver' ? t('Driver') : j === 'loader' ? t('Loader') : t('Picker');

/** A store member's role. Only an owner makes an admin, or changes one other than themselves. */
function RolePicker({
  m,
  owner,
  self,
  busy,
  onPick,
}: {
  m: Member;
  owner: boolean;
  self: boolean;
  busy: boolean;
  onPick: (r: Role) => void;
}) {
  const now = roleOf(m);
  const canChange = owner || now !== 'admin' || self;
  if (!canChange) return <span className="pill">{roleLabel(now)}</span>;
  const roles: Role[] = ['employee', 'manager'];
  if (owner || now === 'admin') roles.push('admin');
  return (
    <select
      className="role-pick"
      value={now}
      disabled={busy}
      aria-label={t('Role of {name}', { name: m.user.name })}
      data-testid={`role-${m.user.name}`}
      onChange={(e) => onPick(e.target.value as Role)}
    >
      {roles.map((r) => (
        <option key={r} value={r}>
          {roleLabel(r)}
        </option>
      ))}
    </select>
  );
}

/** Staff of a store or distributor: the same memberships as the Bakery app (one account). */
export default function Staff() {
  const { org, me } = useSession();
  const state = useLoad(() =>
    Promise.all([
      get<{ items: Member[] }>('/members?limit=100'),
      get<{ items: Application[] }>('/applications'),
      get<{ items: Invite[] }>('/members/invites'),
    ]),
  );
  const act = useAction();
  const add = useAction();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('employee');
  const [added, setAdded] = useState<string | null>(null);
  // Only owners add admins (the server checks it too).
  const owner = Boolean(org?.owner);
  const store = org?.organization.type === 'contractor';

  /**
   * Decided 2026-12-12 (owner): Add by email. Someone with an account is added at once; anyone
   * else is emailed a one-time invite link (valid 14 days) and joins with the role picked here.
   */
  async function addByEmail(e: FormEvent) {
    e.preventDefault();
    setAdded(null);
    const to = email.trim();
    const res = await add.run(() =>
      post<InviteResult>('/members/invite', { email: to, ...roleBody(role, store) }),
    );
    if (!res) return;
    setAdded(
      res.result === 'added'
        ? t('{email} is on your staff now.', { email: to })
        : t('Invite sent to {email}. The link works for 14 days.', { email: to }),
    );
    setEmail('');
    setRole('employee');
    state.reload();
  }
  const joinLink =
    typeof window !== 'undefined'
      ? `${window.location.origin}/join?org=${org?.organization.id}`
      : '';

  return (
    <div className="stack">
      <PageHead title={t('Staff')} />
      <div className="card">
        <strong>{t('Invite staff')}</strong>
        <p className="muted small">
          {t('Send them this link. They sign up, ask to join, and you approve them here.')}
        </p>
        <div className="row">
          <input
            readOnly
            value={joinLink}
            onFocus={(e) => e.currentTarget.select()}
            style={{ flex: 1 }}
          />
          <button className="ghost" onClick={() => void navigator.clipboard?.writeText(joinLink)}>
            {t('Copy')}
          </button>
        </div>
      </div>
      <form className="card" onSubmit={addByEmail} data-testid="add-by-email">
        <strong>{t('Add by email')}</strong>
        <p className="muted small">
          {t(
            'Someone who already has an account is added now. Anyone else gets an email with a link to join.',
          )}
        </p>
        <div className="row">
          <input
            type="email"
            required
            value={email}
            placeholder={t('Email')}
            aria-label={t('Email')}
            onChange={(e) => setEmail(e.target.value)}
            style={{ flex: 1 }}
          />
          <select
            value={role}
            aria-label={t('Role')}
            onChange={(e) => setRole(e.target.value as Role)}
          >
            <option value="employee">{t('Staff')}</option>
            {store ? <option value="manager">{t('Manager')}</option> : null}
            {owner ? <option value="admin">{t('Admin')}</option> : null}
          </select>
          <button disabled={add.busy || !email.trim()} data-testid="add-by-email-submit">
            {add.busy ? t('Sending…') : t('Add')}
          </button>
        </div>
        {owner ? null : <p className="muted small">{t('Only an owner can add admins.')}</p>}
        <ErrorNote error={add.error} />
        {added ? (
          <p className="small" data-testid="add-by-email-result">
            {added}
          </p>
        ) : null}
      </form>
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {([members, apps, invites]) => (
          <>
            {invites.items.length ? (
              <div className="card" data-testid="invites">
                <h3>{t('Invited')}</h3>
                <table>
                  <tbody>
                    {invites.items.map((i) => (
                      <tr key={i.id}>
                        <td>
                          {i.email}
                          <div className="muted small">
                            {t('The link works until {date}.', { date: shortDate(i.expiresAt) })}
                          </div>
                        </td>
                        <td>
                          <span className="pill">{roleLabel(roleOf(i))}</span>
                        </td>
                        <td>
                          {i.role === 'admin' && !owner ? null : (
                            <button
                              className="link"
                              onClick={() =>
                                void act
                                  .run(() => post(`/members/invites/${i.id}/revoke`))
                                  .then(() => state.reload())
                              }
                            >
                              {t('Cancel invite')}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {apps.items.filter((a) => a.kind === 'employee').length ? (
              <div className="card">
                <h3>{t('Asking to join')}</h3>
                <table>
                  <tbody>
                    {apps.items
                      .filter((a) => a.kind === 'employee')
                      .map((a) => (
                        <tr key={a.id}>
                          <td>
                            {a.applicant?.name}
                            <div className="muted small">{a.applicant?.email}</div>
                          </td>
                          <td>
                            <div className="row">
                              <button
                                onClick={() =>
                                  void act
                                    .run(() => post(`/applications/${a.id}/approve`))
                                    .then(() => state.reload())
                                }
                              >
                                {t('Approve')}
                              </button>
                              <button
                                className="link"
                                onClick={() =>
                                  void act
                                    .run(() => post(`/applications/${a.id}/reject`))
                                    .then(() => state.reload())
                                }
                              >
                                {t('Decline')}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div className="card stack">
              {store ? (
                <div className="muted small" data-testid="role-guide">
                  <div>
                    <b>{t('Admin')}</b>: {t('everything; logs no hours.')}
                  </div>
                  <div>
                    <b>{t('Manager')}</b>:{' '}
                    {t(
                      'runs the store and logs hours. No payments, expenses, sales reports, people, shift approvals or organization settings.',
                    )}
                  </div>
                  <div>
                    <b>{t('Staff')}</b>: {t('stock, own tasks and checkout; logs hours.')}
                  </div>
                  <div>
                    <b>{t('Can start anywhere')}</b>:{' '}
                    {t(
                      'no location check for this person. It matters when “Start shift only at the store” is on in Organization management.',
                    )}
                  </div>
                </div>
              ) : null}
              <table>
                <thead>
                  <tr>
                    <th>{t('Name')}</th>
                    <th>{t('Role')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {members.items.map((m) => (
                    <tr key={m.id}>
                      <td>
                        {m.user.name}
                        <div className="muted small">{m.user.email}</div>
                        <div className="job-chips" data-testid="work-roles">
                          {JOBS.map((job) => {
                            const on = (m.workRoles ?? []).includes(job);
                            return (
                              <button
                                key={job}
                                type="button"
                                className={on ? 'chip-btn on' : 'chip-btn'}
                                aria-pressed={on}
                                disabled={act.busy}
                                data-testid={`job-${job}`}
                                onClick={() =>
                                  void act
                                    .run(() =>
                                      patch(
                                        `/members/${m.id}`,
                                        {
                                          workRoles: on
                                            ? (m.workRoles ?? []).filter((j) => j !== job)
                                            : [...(m.workRoles ?? []), job],
                                        },
                                        { ifMatch: m.version },
                                      ),
                                    )
                                    .then(() => state.reload())
                                }
                              >
                                {jobLabel(job)}
                              </button>
                            );
                          })}
                        </div>
                        {store && m.role !== 'admin' ? (
                          <label className="anywhere-row">
                            <input
                              type="checkbox"
                              checked={m.startAnywhere ?? false}
                              disabled={act.busy}
                              data-testid={`anywhere-${m.user.name}`}
                              onChange={(e) => {
                                const startAnywhere = e.target.checked;
                                void act
                                  .run(() =>
                                    patch(
                                      `/members/${m.id}`,
                                      { startAnywhere },
                                      { ifMatch: m.version },
                                    ),
                                  )
                                  .then(() => state.reload());
                              }}
                            />
                            {t('Can start anywhere')}
                          </label>
                        ) : null}
                      </td>
                      {store && !m.owner ? (
                        <td colSpan={2}>
                          <RolePicker
                            m={m}
                            owner={owner}
                            self={m.user.id === me?.id}
                            busy={act.busy}
                            onPick={(r) =>
                              void act
                                .run(() =>
                                  patch(`/members/${m.id}`, roleBody(r, store), {
                                    ifMatch: m.version,
                                  }),
                                )
                                .then(() => state.reload())
                            }
                          />
                        </td>
                      ) : (
                        <>
                          <td>
                            {m.owner ? (
                              <span className="pill warn">{t('Owner')}</span>
                            ) : (
                              <span className="pill">{roleLabel(roleOf(m))}</span>
                            )}
                          </td>
                          <td>
                            {!m.owner ? (
                              <button
                                className="link"
                                onClick={() =>
                                  void act
                                    .run(() =>
                                      patch(
                                        `/members/${m.id}`,
                                        { role: m.role === 'admin' ? 'employee' : 'admin' },
                                        { ifMatch: m.version },
                                      ),
                                    )
                                    .then(() => state.reload())
                                }
                              >
                                {m.role === 'admin' ? t('Make staff') : t('Make admin')}
                              </button>
                            ) : null}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Loaded>
    </div>
  );
}
