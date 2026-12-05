'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../components/ui';
import { get, post, put } from '../../lib/api';
import { shortDate, won } from '../../lib/format';
import { TYPE_LABEL } from '../../lib/session';
import { useAction, useLoad } from '../../lib/use-load';

interface OrgRow {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  createdAt: string;
  activeMembers: number;
  owner: { id: string; name: string; email: string | null } | null;
}
interface Link_ {
  linkId: string;
  status: string;
  organization: { id: string; name: string };
}
interface Detail {
  id: string;
  name: string;
  type: string;
  typeLabel: string;
  timezone: string;
  createdAt: string;
  address: string | null;
  phone: string | null;
  contactEmail: string | null;
  suspendedAt: string | null;
  subscription: {
    plan: { code?: string; name: string; priceMonthly: number };
    status: string;
    trialEndsAt: string | null;
    currentPeriodEnd: string | null;
    note?: string | null;
  };
  members: {
    id: string;
    role: string;
    status: string;
    owner: boolean;
    user: { id: string; name: string; email: string | null };
  }[];
  sellsTo: Link_[];
  buysFrom: Link_[];
}
interface Plan {
  code: string;
  name: string;
  active: boolean;
}

function OrgDetail({ id }: { id: string }) {
  const state = useLoad(
    () => get<Detail>(`/platform-admin/organizations/${id}`, { org: null }),
    [id],
  );
  const plans = useLoad(() => get<{ items: Plan[] }>('/platform-admin/plans', { org: null }));
  const act = useAction();
  const [planCode, setPlanCode] = useState('');
  const [status, setStatus] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [reason, setReason] = useState('');
  const [newOwner, setNewOwner] = useState('');

  return (
    <Loaded state={state}>
      {(o) => (
        <div className="stack">
          <PageHead
            title={o.name}
            sub={`${o.typeLabel} · since ${shortDate(o.createdAt)} · ${o.timezone}`}
            actions={
              <Link className="btn ghost" href="/organizations">
                All organizations
              </Link>
            }
          />
          {o.suspendedAt ? (
            <div className="notice error">
              Suspended since {shortDate(o.suspendedAt)}. Members cannot use it.
            </div>
          ) : null}
          <ErrorNote error={act.error} />
          <div className="grid2">
            <div className="card">
              <h3>Contact</h3>
              <dl className="kv">
                <dt>Address</dt>
                <dd>{o.address ?? '—'}</dd>
                <dt>Phone</dt>
                <dd>{o.phone ?? '—'}</dd>
                <dt>Email</dt>
                <dd>{o.contactEmail ?? '—'}</dd>
              </dl>
            </div>
            <div className="card form">
              <h3>Subscription</h3>
              <p>
                <strong>{o.subscription.plan.name}</strong> ·{' '}
                {won(o.subscription.plan.priceMonthly)} a month · {o.subscription.status}
                {o.subscription.currentPeriodEnd
                  ? ` · until ${shortDate(o.subscription.currentPeriodEnd)}`
                  : ''}
              </p>
              <div className="row">
                <select value={planCode} onChange={(e) => setPlanCode(e.target.value)}>
                  <option value="">Plan…</option>
                  {(plans.data?.items ?? []).map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="">Status…</option>
                  {['trial', 'active', 'past_due', 'cancelled'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => setPeriodEnd(e.target.value)}
                  title="Paid until"
                />
              </div>
              <button
                disabled={!planCode || !status || act.busy}
                onClick={() =>
                  void act
                    .run(() =>
                      put(
                        `/platform-admin/organizations/${o.id}/subscription`,
                        {
                          planCode,
                          status,
                          currentPeriodEnd: periodEnd ? `${periodEnd}T00:00:00.000Z` : null,
                        },
                        { org: null },
                      ),
                    )
                    .then(() => state.reload())
                }
              >
                Change subscription
              </button>
            </div>
          </div>
          <div className="card">
            <h3>Members</h3>
            <table>
              <tbody>
                {o.members.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <Link href={`/users?id=${m.user.id}`}>{m.user.name}</Link>
                      <div className="muted small">{m.user.email}</div>
                    </td>
                    <td>
                      {m.owner ? (
                        <span className="pill warn">Owner</span>
                      ) : (
                        <span className="pill">{m.role}</span>
                      )}
                    </td>
                    <td className="muted small">{m.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="row" style={{ marginTop: '0.8rem' }}>
              <select value={newOwner} onChange={(e) => setNewOwner(e.target.value)}>
                <option value="">Hand ownership to…</option>
                {o.members
                  .filter((m) => !m.owner && m.status === 'active')
                  .map((m) => (
                    <option key={m.user.id} value={m.user.id}>
                      {m.user.name}
                    </option>
                  ))}
              </select>
              <button
                className="ghost"
                disabled={!newOwner || act.busy}
                onClick={() =>
                  void act
                    .run(() =>
                      post(
                        `/platform-admin/organizations/${o.id}/owner`,
                        { userId: newOwner },
                        { org: null },
                      ),
                    )
                    .then(() => state.reload())
                }
              >
                Transfer ownership
              </button>
            </div>
          </div>
          <div className="grid2">
            <div className="card">
              <h3>Sells to</h3>
              {o.sellsTo.length ? (
                <ul>
                  {o.sellsTo.map((l) => (
                    <li key={l.linkId}>
                      <Link href={`/organizations?id=${l.organization.id}`}>
                        {l.organization.name}
                      </Link>{' '}
                      <span className="muted small">{l.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No one.</p>
              )}
            </div>
            <div className="card">
              <h3>Buys from</h3>
              {o.buysFrom.length ? (
                <ul>
                  {o.buysFrom.map((l) => (
                    <li key={l.linkId}>
                      <Link href={`/organizations?id=${l.organization.id}`}>
                        {l.organization.name}
                      </Link>{' '}
                      <span className="muted small">{l.status}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">No one.</p>
              )}
            </div>
          </div>
          <div className="card form">
            <h3>{o.suspendedAt ? 'Resume' : 'Suspend'}</h3>
            <label>
              Reason (recorded in the organization&apos;s own log)
              <input value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row">
              <button
                className={o.suspendedAt ? '' : 'danger'}
                disabled={!reason.trim() || act.busy}
                onClick={() =>
                  void act
                    .run(() =>
                      post(
                        `/platform-admin/organizations/${o.id}/suspension`,
                        { suspended: !o.suspendedAt, reason },
                        { org: null },
                      ),
                    )
                    .then(() => {
                      setReason('');
                      return state.reload();
                    })
                }
              >
                {o.suspendedAt ? 'Resume organization' : 'Suspend organization'}
              </button>
            </div>
          </div>
        </div>
      )}
    </Loaded>
  );
}

function OrgList() {
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const state = useLoad(
    () =>
      get<{ items: OrgRow[] }>(
        `/platform-admin/organizations?limit=100&q=${encodeURIComponent(q)}${type ? `&type=${type}` : ''}`,
        {
          org: null,
        },
      ),
    [q, type],
  );
  return (
    <div className="stack">
      <PageHead title="Organizations" />
      <div className="row">
        <input
          placeholder="Search by name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1 }}
        />
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 200 }}>
          <option value="">Every type</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No organizations match.">
        {(d) => (
          <div className="card">
            <table>
              <thead>
                <tr>
                  <th>Organization</th>
                  <th>Type</th>
                  <th>Owner</th>
                  <th className="num">Members</th>
                  <th>Since</th>
                </tr>
              </thead>
              <tbody>
                {d.items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/organizations?id=${o.id}`}>{o.name}</Link>
                    </td>
                    <td>{o.typeLabel}</td>
                    <td>{o.owner?.name ?? '—'}</td>
                    <td className="num">{o.activeMembers}</td>
                    <td className="small">{shortDate(o.createdAt)}</td>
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
  return id ? <OrgDetail id={id} /> : <OrgList />;
}

export default function Organizations() {
  return (
    <Suspense>
      <Page />
    </Suspense>
  );
}
