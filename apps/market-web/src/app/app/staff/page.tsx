'use client';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { useSession } from '../../../lib/session';
import { useAction, useLoad } from '../../../lib/use-load';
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
    ]),
  );
  const act = useAction();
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
      <ErrorNote error={act.error} />
      <Loaded state={state}>
        {([members, apps]) => (
          <>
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
