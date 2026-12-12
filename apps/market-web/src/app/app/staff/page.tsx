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
  expiresAt: string;
}
interface InviteResult {
  result: 'added' | 'invited';
}

const JOBS = ['driver', 'loader', 'picker'] as const;
const jobLabel = (j: (typeof JOBS)[number]) =>
  j === 'driver' ? t('Driver') : j === 'loader' ? t('Loader') : t('Picker');

/** Staff of a store or distributor: the same memberships as the Bakery app (one account). */
export default function Staff() {
  const { org } = useSession();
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
  const [role, setRole] = useState<'admin' | 'employee'>('employee');
  const [added, setAdded] = useState<string | null>(null);
  // Only owners add admins (the server checks it too).
  const owner = Boolean(org?.owner);

  /**
   * Decided 2026-12-12 (owner): Add by email. Someone with an account is added at once; anyone
   * else is emailed a one-time invite link (valid 14 days) and joins with the role picked here.
   */
  async function addByEmail(e: FormEvent) {
    e.preventDefault();
    setAdded(null);
    const to = email.trim();
    const res = await add.run(() => post<InviteResult>('/members/invite', { email: to, role }));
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
            onChange={(e) => setRole(e.target.value as 'admin' | 'employee')}
          >
            <option value="employee">{t('Staff')}</option>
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
                          <span className="pill">
                            {i.role === 'admin' ? t('Admin') : t('Staff')}
                          </span>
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
            <div className="card">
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
                      </td>
                      <td>
                        {m.owner ? (
                          <span className="pill warn">{t('Owner')}</span>
                        ) : (
                          <span className="pill">
                            {m.role === 'admin' ? t('Admin') : t('Staff')}
                          </span>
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
