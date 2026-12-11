'use client';
import Link from 'next/link';
import { AreaChart, BarList, compact, StackedColumns, StatTile } from '../components/charts';
import { Loaded, PageHead } from '../components/ui';
import { get } from '../lib/api';
import { won } from '../lib/format';
import { useLoad } from '../lib/use-load';

interface Overview {
  organizations: { provider: number; contractor: number; distributor: number };
  users: number;
  newOrganizations30d: number;
  newUsers30d: number;
  suspended: number;
}
type Series = { day: string; value: number }[];
interface Stats {
  organizations: { provider: number; contractor: number; distributor: number };
  users: number;
  clients: number;
  deleted: number;
  suspended: number;
  activeOrganizations7d: number;
  sales30d: { amount: number; items: number };
  purchases30d: { count: number; amount: number };
  signUps: {
    week: string;
    provider: number;
    contractor: number;
    distributor: number;
    users: number;
  }[];
  salesByDay: Series;
  purchasesByDay: Series;
  topStores: { id: string; name: string; amount: number }[];
}

const weekLabel = (w: string) =>
  new Date(`${w}T00:00:00Z`).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const kwon = (n: number) => `₩${compact(n)}`;

/** Decided 2026-12-11 (owner): the console opens on platform statistics. */
export default function OverviewPage() {
  const state = useLoad(async () => {
    const [stats, overview] = await Promise.all([
      get<Stats>('/platform-admin/stats', { org: null }),
      get<Overview>('/platform-admin/overview', { org: null }),
    ]);
    return { stats, overview };
  });
  return (
    <div className="stack">
      <PageHead
        title="Overview"
        sub="Every organization, account and client on Haydar.Store, with the last 30 days of trade."
        actions={
          <button className="ghost" onClick={() => void state.reload()} disabled={state.loading}>
            Refresh
          </button>
        }
      />
      <Loaded state={state}>
        {({ stats: s, overview: o }) => {
          const totalOrgs =
            s.organizations.contractor + s.organizations.distributor + s.organizations.provider;
          return (
            <>
              <div className="tiles">
                <StatTile
                  label="Organizations"
                  value={compact(totalOrgs)}
                  hint={`${s.organizations.contractor} stores · ${s.organizations.distributor} distributors · ${s.organizations.provider} bakeries`}
                  trend={s.signUps.map((w) => w.provider + w.contractor + w.distributor)}
                />
                <StatTile
                  label="Active in 7 days"
                  value={compact(s.activeOrganizations7d)}
                  hint={`${totalOrgs ? Math.round((s.activeOrganizations7d / totalOrgs) * 100) : 0}% of organizations did something`}
                />
                <StatTile
                  label="Accounts"
                  value={compact(s.users)}
                  hint={`${o.newUsers30d} new in 30 days`}
                  trend={s.signUps.map((w) => w.users)}
                />
                <StatTile
                  label="Clients"
                  value={compact(s.clients)}
                  hint="Shoppers with the client app"
                />
                <StatTile
                  label="Store sales, 30 days"
                  value={kwon(s.sales30d.amount)}
                  hint={`${compact(s.sales30d.items)} items sold`}
                  trend={s.salesByDay.map((d) => d.value)}
                />
                <StatTile
                  label="Client purchases, 30 days"
                  value={kwon(s.purchases30d.amount)}
                  hint={`${s.purchases30d.count} paid purchases`}
                  trend={s.purchasesByDay.map((d) => d.value)}
                />
                <StatTile
                  label="Suspended"
                  value={String(s.suspended)}
                  tone={s.suspended ? 'warn' : undefined}
                  hint="Members cannot use them"
                />
                <StatTile
                  label="Deleted"
                  value={String(s.deleted)}
                  tone={s.deleted ? 'bad' : undefined}
                  hint="Hidden; support can restore them"
                />
              </div>
              <div className="grid2 wide">
                <section className="card">
                  <div className="card-head">
                    <h3>Store sales by day</h3>
                    <span className="muted small">{won(s.sales30d.amount)} in 30 days</span>
                  </div>
                  <AreaChart data={s.salesByDay} label="Sales" format={won} />
                </section>
                <section className="card">
                  <div className="card-head">
                    <h3>Client purchases by day</h3>
                    <span className="muted small">{won(s.purchases30d.amount)} in 30 days</span>
                  </div>
                  <AreaChart data={s.purchasesByDay} label="Purchases" format={won} />
                </section>
              </div>
              <div className="grid2 wide">
                <section className="card">
                  <div className="card-head">
                    <h3>New organizations per week</h3>
                    <span className="muted small">Last 12 weeks</span>
                  </div>
                  <StackedColumns
                    data={s.signUps.map((w) => ({
                      x: w.week,
                      values: [w.contractor, w.distributor, w.provider],
                    }))}
                    series={['Stores', 'Distributors', 'Bakeries']}
                    xLabel={weekLabel}
                  />
                </section>
                <section className="card">
                  <div className="card-head">
                    <h3>Top stores by sales</h3>
                    <span className="muted small">30 days</span>
                  </div>
                  <BarList
                    items={s.topStores.map((t) => ({
                      key: t.id,
                      label: <Link href={`/organizations?id=${t.id}`}>{t.name}</Link>,
                      value: t.amount,
                    }))}
                    format={kwon}
                    empty="No sales recorded in 30 days."
                  />
                </section>
              </div>
            </>
          );
        }}
      </Loaded>
    </div>
  );
}
