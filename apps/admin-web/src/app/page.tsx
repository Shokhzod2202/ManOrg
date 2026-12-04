'use client';
import { Loaded, PageHead } from '../components/ui';
import { get } from '../lib/api';
import { useLoad } from '../lib/use-load';

interface Overview {
  organizations: { provider: number; contractor: number; distributor: number };
  users: number;
  newOrganizations30d: number;
  newUsers30d: number;
  suspended: number;
}

export default function OverviewPage() {
  const state = useLoad(() => get<Overview>('/platform-admin/overview', { org: null }));
  return (
    <div className="stack">
      <PageHead title="Overview" sub="Every organization and account on the platform." />
      <Loaded state={state}>
        {(o) => (
          <div className="grid3">
            {(
              [
                ['Stores', o.organizations.contractor],
                ['Distributors', o.organizations.distributor],
                ['Producers (bakeries)', o.organizations.provider],
                ['Accounts', o.users],
                ['New organizations, 30 days', o.newOrganizations30d],
                ['New accounts, 30 days', o.newUsers30d],
                ['Suspended', o.suspended],
              ] as const
            ).map(([label, n]) => (
              <div key={label} className="card">
                <div className="muted small">{label}</div>
                <div className="stat">{n}</div>
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
