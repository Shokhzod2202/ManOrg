'use client';
import { type Terms, termsText } from '../../../components/terms';
import Link from 'next/link';
import { useState } from 'react';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';

interface Supplier {
  linkId: string;
  status: 'pending' | 'approved';
  organization: {
    id: string;
    name: string;
    typeLabel: string;
    phone: string | null;
    address: string | null;
  };
  tier: { name: string; discountPercent: number } | null;
  terms: Terms;
}
interface Listed {
  id: string;
  name: string;
  typeLabel: string;
  address: string | null;
  description: string | null;
}

/** A store's suppliers, and the directory of distributors to ask (store platform M1). */
export default function Suppliers() {
  const mine = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const [q, setQ] = useState('');
  const query = useDebounced(q);
  const dir = useLoad(
    () => get<{ items: Listed[] }>(`/market/directory?limit=50&q=${encodeURIComponent(query)}`),
    [query],
  );
  const act = useAction();
  const linked = new Set((mine.data?.items ?? []).map((s) => s.organization.id));

  return (
    <div className="stack">
      <PageHead
        title="Find suppliers"
        sub="Ask distributors and bakeries to supply you. Each one sets the price you pay."
      />
      <Loaded
        state={mine}
        isEmpty={(d) => !d.items.length}
        empty="No suppliers yet. Find one below and ask to buy from them."
      >
        {(d) => (
          <div className="grid2">
            {d.items.map((s) => (
              <div key={s.linkId} className="card stack">
                <div className="row between">
                  <h3>{s.organization.name}</h3>
                  <span className={`pill ${s.status === 'pending' ? 'warn' : ''}`}>
                    {s.status === 'pending' ? 'Waiting for approval' : s.organization.typeLabel}
                  </span>
                </div>
                <span className="muted small">
                  {[s.organization.address, s.organization.phone].filter(Boolean).join(' · ')}
                </span>
                {s.status === 'approved' && s.organization.typeLabel === 'Distributor' ? (
                  <span className="small">
                    {s.tier ? (
                      <span className="pill" style={{ marginRight: 6 }}>
                        {s.tier.name} {s.tier.discountPercent}%
                      </span>
                    ) : null}
                    {termsText(s.terms)}
                  </span>
                ) : null}
                {s.status === 'approved' ? (
                  <Link className="btn ghost" href={`/app/order?supplier=${s.organization.id}`}>
                    See catalog and order
                  </Link>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Loaded>
      <h2 style={{ marginTop: '1rem' }}>Find a distributor</h2>
      <input placeholder="Search by name" value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={act.error} />
      <Loaded state={dir} isEmpty={(d) => !d.items.length} empty="No listed distributors match.">
        {(d) => (
          <div className="grid2">
            {d.items.map((o) => (
              <div key={o.id} className="card stack">
                <h3>{o.name}</h3>
                <span className="muted small">{o.address}</span>
                {o.description ? <p className="small">{o.description}</p> : null}
                {linked.has(o.id) ? (
                  <span className="pill">Already linked</span>
                ) : (
                  <button
                    disabled={act.busy}
                    onClick={() =>
                      void act
                        .run(() => post(`/organizations/${o.id}/applications`))
                        .then(() => mine.reload())
                    }
                  >
                    Ask to buy from them
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Loaded>
    </div>
  );
}
