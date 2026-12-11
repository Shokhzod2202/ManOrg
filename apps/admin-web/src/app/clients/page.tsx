'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { BarList, compact, StatTile } from '../../components/charts';
import { Loaded, PageHead } from '../../components/ui';
import { get } from '../../lib/api';
import { shortDate, won } from '../../lib/format';
import { useLoad } from '../../lib/use-load';

interface ClientRow {
  userId: string;
  name: string;
  email: string | null;
  phone: string;
  joinedAt: string;
  stores: number;
  purchases: number;
  spent: number;
  lastPurchaseAt: string | null;
}
interface ClientDetail {
  userId: string;
  name: string;
  email: string | null;
  phone: string;
  joinedAt: string;
  stores: {
    organization: { id: string; name: string };
    source: string;
    joinedAt: string;
    lastVisitAt: string;
    leftAt: string | null;
    purchases: number;
    spent: number;
  }[];
  purchases: {
    id: string;
    store: { id: string; name: string };
    status: string;
    total: number;
    items: number;
    paidAt: string | null;
    lastActivityAt: string;
  }[];
}

const STATUS_PILL: Record<string, string> = {
  paid: 'ok',
  checked: 'ok',
  approved: 'ok',
  open: 'grey',
  refunded: 'warn',
  rejected: 'bad',
};

function ClientView({ id }: { id: string }) {
  const state = useLoad(
    () => get<ClientDetail>(`/platform-admin/clients/${id}`, { org: null }),
    [id],
  );
  return (
    <Loaded state={state}>
      {(c) => {
        const spent = c.stores.reduce((a, s) => a + s.spent, 0);
        const count = c.stores.reduce((a, s) => a + s.purchases, 0);
        return (
          <div className="stack">
            <PageHead
              title={c.name}
              sub={`${c.phone}${c.email ? ` · ${c.email}` : ''} · client since ${shortDate(c.joinedAt)}`}
              actions={
                <>
                  <Link className="btn ghost" href={`/users?id=${c.userId}`}>
                    Account
                  </Link>
                  <Link className="btn ghost" href="/clients">
                    All clients
                  </Link>
                </>
              }
            />
            <div className="tiles">
              <StatTile
                label="Stores"
                value={String(c.stores.filter((s) => !s.leftAt).length)}
                hint={`${c.stores.filter((s) => s.leftAt).length} left`}
              />
              <StatTile label="Purchases" value={compact(count)} />
              <StatTile label="Spent" value={won(spent)} />
            </div>
            <div className="grid2 wide">
              <section className="card">
                <h3>Spent per store</h3>
                <BarList
                  items={c.stores.map((s) => ({
                    key: s.organization.id,
                    label: (
                      <>
                        <Link href={`/organizations?id=${s.organization.id}`}>
                          {s.organization.name}
                        </Link>{' '}
                        <span className="muted small">
                          {s.purchases} purchases
                          {s.leftAt ? ` · left ${shortDate(s.leftAt)}` : ''}
                        </span>
                      </>
                    ),
                    value: s.spent,
                  }))}
                  format={won}
                  empty="Not connected to any store."
                />
              </section>
              <section className="card">
                <h3>Connections</h3>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Store</th>
                        <th>Joined</th>
                        <th>Last visit</th>
                        <th>How</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.stores.map((s) => (
                        <tr key={s.organization.id}>
                          <td>{s.organization.name}</td>
                          <td className="small">{shortDate(s.joinedAt)}</td>
                          <td className="small">{shortDate(s.lastVisitAt)}</td>
                          <td className="small muted">{s.source}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
            <section className="card">
              <h3>Last purchases</h3>
              {c.purchases.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Store</th>
                        <th>Status</th>
                        <th className="num">Items</th>
                        <th className="num">Total</th>
                        <th>Paid</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.purchases.map((p) => (
                        <tr key={p.id}>
                          <td>{p.store.name}</td>
                          <td>
                            <span className={`pill ${STATUS_PILL[p.status] ?? 'grey'}`}>
                              {p.status}
                            </span>
                          </td>
                          <td className="num">{p.items}</td>
                          <td className="num">{won(p.total)}</td>
                          <td className="small">{shortDate(p.paidAt)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">No purchases yet.</p>
              )}
            </section>
          </div>
        );
      }}
    </Loaded>
  );
}

function ClientList() {
  const router = useRouter();
  const [q, setQ] = useState('');
  const state = useLoad(
    () =>
      get<{ items: ClientRow[] }>(`/platform-admin/clients?limit=100&q=${encodeURIComponent(q)}`, {
        org: null,
      }),
    [q],
  );
  return (
    <div className="stack">
      <PageHead
        title="Clients"
        sub="Shoppers who use the client app, the stores they are connected to and what they bought."
      />
      <div className="filters">
        <input
          placeholder="Search by name, email or phone"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          style={{ flex: '1 1 260px' }}
        />
      </div>
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty="No clients match.">
        {(d) => (
          <div className="card flush">
            <div className="table-scroll">
              <table className="rows">
                <thead>
                  <tr>
                    <th>Client</th>
                    <th>Phone</th>
                    <th className="num">Stores</th>
                    <th className="num">Purchases</th>
                    <th className="num">Spent</th>
                    <th>Last purchase</th>
                  </tr>
                </thead>
                <tbody>
                  {d.items.map((c) => (
                    <tr
                      key={c.userId}
                      className="clickable"
                      onClick={() => router.push(`/clients?id=${c.userId}`)}
                    >
                      <td>
                        <Link href={`/clients?id=${c.userId}`}>{c.name}</Link>
                        <div className="muted small">{c.email}</div>
                      </td>
                      <td className="small">{c.phone}</td>
                      <td className="num">{c.stores}</td>
                      <td className="num">{c.purchases}</td>
                      <td className="num">{won(c.spent)}</td>
                      <td className="small">{shortDate(c.lastPurchaseAt)}</td>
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
  return id ? <ClientView id={id} /> : <ClientList />;
}

export default function Clients() {
  return (
    <Suspense>
      <Page />
    </Suspense>
  );
}
