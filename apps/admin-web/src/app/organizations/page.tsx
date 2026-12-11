'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { AreaChart, BarList, compact, StatTile } from '../../components/charts';
import { ErrorNote, FieldError, Loaded, PageHead } from '../../components/ui';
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
  suspendedAt: string | null;
  deletedAt: string | null;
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
  deletedAt: string | null;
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
    joinedAt: string;
    user: { id: string; name: string; email: string | null };
  }[];
  sellsTo: Link_[];
  buysFrom: Link_[];
}
type Series = { day: string; value: number }[];
interface Insights {
  traffic: {
    actionsByDay: Series;
    activeUsers7d: number;
    activeUsers30d: number;
    lastActivityAt: string | null;
    signIns30d: number;
    peopleSignedIn30d: number;
  };
  sales: { amount30d: number; items30d: number; byDay: Series };
  orders: { received30d: number; placed30d: number };
  clients: { count: number; purchases30d: number; purchasesAmount30d: number };
  smartDefaults: { key: string; people: number; uses: number; lastUsedAt: string | null }[];
}
interface Plan {
  code: string;
  name: string;
  active: boolean;
}
interface Person {
  id: string;
  name: string;
  email: string | null;
}

const TABS = ['Overview', 'Members & access', 'Connections', 'Sales', 'Smart defaults', 'Traffic'];
const kwon = (n: number) => `₩${compact(n)}`;

function StatePill({ o }: { o: { suspendedAt: string | null; deletedAt: string | null } }) {
  if (o.deletedAt) return <span className="pill bad">● Deleted</span>;
  if (o.suspendedAt) return <span className="pill warn">● Suspended</span>;
  return <span className="pill ok">● Active</span>;
}

/** Restore a deleted organization (any time) with a reason. */
function RestoreCard({ o, done }: { o: Detail; done: () => void }) {
  const act = useAction();
  const [reason, setReason] = useState('');
  const days = Math.floor((Date.now() - Date.parse(o.deletedAt!)) / 86_400_000);
  return (
    <div className="notice error stack">
      <div>
        <strong>Deleted {shortDate(o.deletedAt)}</strong> ({days} days ago). It is hidden from
        search and its members cannot open it.{' '}
        {days < 30
          ? `The owner can still restore it for ${30 - days} more days.`
          : 'The owner can no longer restore it; only support can.'}
      </div>
      <div className="row">
        <input
          placeholder="Reason, e.g. owner asked by phone and confirmed their ID"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          style={{ flex: 1 }}
          data-testid="restore-reason"
        />
        <button
          disabled={!reason.trim() || act.busy}
          onClick={() =>
            void act
              .run(() =>
                post(`/platform-admin/organizations/${o.id}/restore`, { reason }, { org: null }),
              )
              .then((r) => r && done())
          }
        >
          Restore organization
        </button>
      </div>
      <ErrorNote error={act.error} />
    </div>
  );
}

/** Give an account access after checking who they are (e.g. an owner who lost access). */
function GiveAccess({ orgId, done }: { orgId: string; done: () => void }) {
  const act = useAction();
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Person | null>(null);
  const [role, setRole] = useState<'admin' | 'employee'>('admin');
  const [reason, setReason] = useState('');
  const found = useLoad(
    () =>
      q.trim().length < 2
        ? Promise.resolve({ items: [] as Person[] })
        : get<{ items: Person[] }>(
            `/platform-admin/users?limit=6&q=${encodeURIComponent(q.trim())}`,
            { org: null },
          ),
    [q],
  );
  return (
    <div className="card form">
      <h3>Give access to an account</h3>
      <p className="muted small">
        Use this after checking who the person is, for example an owner who lost access. Say what
        you checked; it is recorded here and in the organization&apos;s own log. To make them owner,
        give admin access, then use Change owner above.
      </p>
      {picked ? (
        <div className="row between picked">
          <span>
            <strong>{picked.name}</strong> <span className="muted small">{picked.email}</span>
          </span>
          <button className="link" onClick={() => setPicked(null)}>
            Change
          </button>
        </div>
      ) : (
        <>
          <input
            placeholder="Find the account by name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            data-testid="access-search"
          />
          {found.data?.items.length ? (
            <ul className="pick-list">
              {found.data.items.map((u) => (
                <li key={u.id}>
                  <button className="ghost" onClick={() => setPicked(u)}>
                    {u.name} <span className="muted small">{u.email}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : q.trim().length >= 2 && !found.loading ? (
            <p className="muted small">No account matches.</p>
          ) : null}
        </>
      )}
      <div className="seg">
        {(['admin', 'employee'] as const).map((r) => (
          <button key={r} className={role === r ? 'on' : ''} onClick={() => setRole(r)}>
            {r === 'admin' ? 'Admin' : 'Employee'}
          </button>
        ))}
      </div>
      <label>
        What you checked
        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. ID card matches the owner's name; old receipts"
        />
        <FieldError fields={act.fields} name="reason" />
      </label>
      <ErrorNote error={act.error} />
      <div className="row">
        <button
          disabled={!picked || !reason.trim() || act.busy}
          onClick={() =>
            void act
              .run(() =>
                post(
                  `/platform-admin/organizations/${orgId}/access`,
                  { userId: picked!.id, role, reason },
                  { org: null },
                ),
              )
              .then((r) => {
                if (!r) return;
                setPicked(null);
                setQ('');
                setReason('');
                done();
              })
          }
        >
          Give {role} access
        </button>
      </div>
    </div>
  );
}

function OrgDetail({ id }: { id: string }) {
  const state = useLoad(
    () => get<Detail>(`/platform-admin/organizations/${id}`, { org: null }),
    [id],
  );
  const insights = useLoad(
    () => get<Insights>(`/platform-admin/organizations/${id}/insights`, { org: null }),
    [id],
  );
  const plans = useLoad(() => get<{ items: Plan[] }>('/platform-admin/plans', { org: null }));
  const act = useAction();
  const [tab, setTab] = useState(TABS[0]);
  const [planCode, setPlanCode] = useState('');
  const [status, setStatus] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [reason, setReason] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const reload = () => {
    void state.reload();
    void insights.reload();
  };

  return (
    <Loaded state={state}>
      {(o) => {
        const i = insights.data;
        return (
          <div className="stack">
            <PageHead
              title={o.name}
              sub={`${o.typeLabel} · since ${shortDate(o.createdAt)} · ${o.timezone}`}
              actions={
                <>
                  <StatePill o={o} />
                  <Link className="btn ghost" href="/organizations">
                    All organizations
                  </Link>
                </>
              }
            />
            {o.deletedAt ? <RestoreCard o={o} done={reload} /> : null}
            {o.suspendedAt ? (
              <div className="notice">
                Suspended since {shortDate(o.suspendedAt)}. Members cannot use it.
              </div>
            ) : null}
            {note ? <div className="notice ok">{note}</div> : null}
            <ErrorNote error={act.error} />
            <div className="tabs" role="tablist">
              {TABS.map((t) => (
                <button
                  key={t}
                  role="tab"
                  aria-selected={tab === t}
                  className={tab === t ? 'on' : ''}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            <ErrorNote error={insights.error} />

            {tab === 'Overview' ? (
              <>
                {i ? (
                  <div className="tiles">
                    <StatTile
                      label="Active people, 7 days"
                      value={String(i.traffic.activeUsers7d)}
                      hint={`${i.traffic.activeUsers30d} in 30 days`}
                      trend={i.traffic.actionsByDay.map((d) => d.value)}
                    />
                    <StatTile
                      label="Sales, 30 days"
                      value={kwon(i.sales.amount30d)}
                      hint={`${compact(i.sales.items30d)} items`}
                      trend={i.sales.byDay.map((d) => d.value)}
                    />
                    <StatTile
                      label="Clients"
                      value={String(i.clients.count)}
                      hint={`${i.clients.purchases30d} purchases · ${won(i.clients.purchasesAmount30d)}`}
                    />
                    <StatTile
                      label="Orders, 30 days"
                      value={String(i.orders.received30d + i.orders.placed30d)}
                      hint={`${i.orders.received30d} received · ${i.orders.placed30d} placed`}
                    />
                  </div>
                ) : null}
                <div className="grid2">
                  <div className="card">
                    <h3>Basic information</h3>
                    <dl className="kv">
                      <dt>Kind</dt>
                      <dd>{o.typeLabel}</dd>
                      <dt>Owner</dt>
                      <dd>
                        {o.members.find((m) => m.owner && m.status === 'active')?.user.name ??
                          'No owner'}
                      </dd>
                      <dt>Active members</dt>
                      <dd>{o.members.filter((m) => m.status === 'active').length}</dd>
                      <dt>Address</dt>
                      <dd>{o.address ?? '—'}</dd>
                      <dt>Phone</dt>
                      <dd>{o.phone ?? '—'}</dd>
                      <dt>Email</dt>
                      <dd>{o.contactEmail ?? '—'}</dd>
                      <dt>Last activity</dt>
                      <dd>{shortDate(i?.traffic.lastActivityAt)}</dd>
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
                {!o.deletedAt ? (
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
                ) : null}
              </>
            ) : null}

            {tab === 'Members & access' ? (
              <>
                <div className="card">
                  <h3>Members</h3>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Person</th>
                          <th>Role</th>
                          <th>Status</th>
                          <th>Since</th>
                          <th />
                        </tr>
                      </thead>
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
                            <td className="small">{shortDate(m.joinedAt)}</td>
                            <td className="num">
                              {m.status === 'active' ? (
                                <button
                                  className="link small"
                                  disabled={act.busy}
                                  onClick={() =>
                                    void act
                                      .run(() =>
                                        post(
                                          `/platform-admin/users/${m.user.id}/sign-out-everywhere`,
                                          undefined,
                                          { org: null },
                                        ),
                                      )
                                      .then(
                                        (r) =>
                                          r && setNote(`${m.user.name} was signed out everywhere.`),
                                      )
                                  }
                                >
                                  Sign out everywhere
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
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
                      Change owner
                    </button>
                  </div>
                </div>
                <GiveAccess orgId={o.id} done={() => void state.reload()} />
              </>
            ) : null}

            {tab === 'Connections' ? (
              <div className="grid2">
                {(
                  [
                    ['Sells to', o.sellsTo],
                    ['Buys from', o.buysFrom],
                  ] as const
                ).map(([title, links]) => (
                  <div key={title} className="card">
                    <h3>
                      {title} <span className="muted small">({links.length})</span>
                    </h3>
                    {links.length ? (
                      <ul className="plain">
                        {links.map((l) => (
                          <li key={l.linkId} className="row between">
                            <Link href={`/organizations?id=${l.organization.id}`}>
                              {l.organization.name}
                            </Link>
                            <span className={`pill ${l.status === 'approved' ? 'ok' : 'grey'}`}>
                              {l.status}
                            </span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="muted">No one.</p>
                    )}
                  </div>
                ))}
                <div className="card">
                  <h3>Clients</h3>
                  <p>
                    <span className="big">{i?.clients.count ?? '—'}</span>{' '}
                    <span className="muted">connected shoppers</span>
                  </p>
                  <Link href="/clients">See clients</Link>
                </div>
              </div>
            ) : null}

            {tab === 'Sales' && i ? (
              <div className="card">
                <div className="card-head">
                  <h3>Sales by day</h3>
                  <span className="muted small">
                    {won(i.sales.amount30d)} · {compact(i.sales.items30d)} items in 30 days
                  </span>
                </div>
                <AreaChart data={i.sales.byDay} label="Sales" format={won} />
                <p className="muted small">
                  Client purchases: {i.clients.purchases30d} paid ·{' '}
                  {won(i.clients.purchasesAmount30d)}. Orders: {i.orders.received30d} received,{' '}
                  {i.orders.placed30d} placed.
                </p>
              </div>
            ) : null}

            {tab === 'Smart defaults' && i ? (
              <div className="card">
                <div className="card-head">
                  <h3>What smart defaults learned</h3>
                  <span className="muted small">Choices only, counted; never the values</span>
                </div>
                <BarList
                  items={i.smartDefaults.map((h) => ({
                    key: h.key,
                    label: (
                      <>
                        <code>{h.key}</code>{' '}
                        <span className="muted small">
                          {h.people} {h.people === 1 ? 'person' : 'people'} · last{' '}
                          {shortDate(h.lastUsedAt)}
                        </span>
                      </>
                    ),
                    value: h.uses,
                  }))}
                  format={(n) => `${compact(n)} uses`}
                  empty="Nothing learned yet, or people turned smart defaults off."
                />
              </div>
            ) : null}

            {tab === 'Traffic' && i ? (
              <>
                <div className="tiles">
                  <StatTile label="Active people, 7 days" value={String(i.traffic.activeUsers7d)} />
                  <StatTile
                    label="Active people, 30 days"
                    value={String(i.traffic.activeUsers30d)}
                  />
                  <StatTile
                    label="Sign-ins, 30 days"
                    value={String(i.traffic.signIns30d)}
                    hint={`${i.traffic.peopleSignedIn30d} people`}
                  />
                  <StatTile label="Last activity" value={shortDate(i.traffic.lastActivityAt)} />
                </div>
                <div className="card">
                  <div className="card-head">
                    <h3>Recorded actions by day</h3>
                    <span className="muted small">From the organization&apos;s audit log</span>
                  </div>
                  <AreaChart data={i.traffic.actionsByDay} label="Actions" />
                </div>
              </>
            ) : null}
            {tab !== 'Overview' && tab !== 'Members & access' && tab !== 'Connections' && !i ? (
              <div className="empty">{insights.loading ? 'Loading…' : 'No data.'}</div>
            ) : null}
          </div>
        );
      }}
    </Loaded>
  );
}

const STATUS = [
  ['', 'All'],
  ['active', 'Active'],
  ['suspended', 'Suspended'],
  ['deleted', 'Deleted'],
] as const;

function OrgList() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const state = useLoad(
    () =>
      get<{ items: OrgRow[] }>(
        `/platform-admin/organizations?limit=100&q=${encodeURIComponent(q)}${type ? `&type=${type}` : ''}${status ? `&status=${status}` : ''}`,
        { org: null },
      ),
    [q, type, status],
  );
  return (
    <div className="stack">
      <PageHead title="Organizations" sub="Open one to see its activity, sales and members." />
      <div className="filters">
        <input
          placeholder="Search by name"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: '1 1 220px' }}
        />
        <select value={type} onChange={(e) => setType(e.target.value)} style={{ width: 200 }}>
          <option value="">Every kind</option>
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <div className="seg">
          {STATUS.map(([k, label]) => (
            <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No organizations match.">
        {(d) => (
          <div className="card flush">
            <div className="table-scroll">
              <table className="rows">
                <thead>
                  <tr>
                    <th>Organization</th>
                    <th>Kind</th>
                    <th>Owner</th>
                    <th className="num">Members</th>
                    <th>State</th>
                    <th>Since</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((o) => (
                    <tr
                      key={o.id}
                      className="clickable"
                      onClick={() => router.push(`/organizations?id=${o.id}`)}
                    >
                      <td>
                        <Link href={`/organizations?id=${o.id}`}>{o.name}</Link>
                      </td>
                      <td>{o.typeLabel}</td>
                      <td>
                        {o.owner?.name ?? '—'}
                        {o.owner?.email ? <div className="muted small">{o.owner.email}</div> : null}
                      </td>
                      <td className="num">{o.activeMembers}</td>
                      <td>
                        <StatePill o={o} />
                      </td>
                      <td className="small">{shortDate(o.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
