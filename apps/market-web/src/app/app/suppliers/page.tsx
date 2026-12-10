'use client';
import { type Terms, termsText } from '../../../components/terms';
import Link from 'next/link';
import { useState } from 'react';
import { Avatar } from '../../../components/settings-sections';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, post } from '../../../lib/api';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Supplier {
  linkId: string;
  status: 'pending' | 'approved';
  organization: {
    id: string;
    name: string;
    typeLabel: string;
    phone: string | null;
    address: string | null;
    logoUrl?: string | null;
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
      <PageHead title={t('Find suppliers')} />
      <Loaded
        state={mine}
        isEmpty={(d) => !d.items.length}
        empty={t('No suppliers yet. Find one below and ask to buy from them.')}
      >
        {(d) => (
          <div className="grid2">
            {d.items.map((s) => (
              <div key={s.linkId} className="card stack">
                <div className="row between">
                  <span className="row" style={{ gap: 10 }}>
                    <Avatar name={s.organization.name} url={s.organization.logoUrl} size={40} />
                    <h3>{s.organization.name}</h3>
                  </span>
                  <span className={`pill ${s.status === 'pending' ? 'warn' : ''}`}>
                    {s.status === 'pending'
                      ? t('Waiting for approval')
                      : t(s.organization.typeLabel)}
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
                    {t('See catalog and order')}
                  </Link>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Loaded>
      <h2 style={{ marginTop: '1rem' }}>{t('Find a distributor')}</h2>
      <input placeholder={t('Search by name')} value={q} onChange={(e) => setQ(e.target.value)} />
      <ErrorNote error={act.error} />
      <Loaded
        state={dir}
        isEmpty={(d) => !d.items.length}
        empty={t('No listed distributors match.')}
      >
        {(d) => (
          <div className="grid2">
            {d.items.map((o) => (
              <div key={o.id} className="card stack">
                <h3>{o.name}</h3>
                <span className="muted small">{o.address}</span>
                {o.description ? <p className="small">{o.description}</p> : null}
                {linked.has(o.id) ? (
                  <span className="pill">{t('Already linked')}</span>
                ) : (
                  <button
                    disabled={act.busy}
                    onClick={() =>
                      void act
                        .run(() => post(`/organizations/${o.id}/applications`))
                        .then(() => mine.reload())
                    }
                  >
                    {t('Ask to buy from them')}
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
