'use client';
import { type Terms, termsText } from '../../../components/terms';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { QuickAutoStockIn } from '../../../components/auto-stock-in';
import { Avatar } from '../../../components/settings-sections';
import { SupplierForm } from '../../../components/own-supplier-form';
import { SharedSuppliers } from '../../../components/public-suppliers';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, post } from '../../../lib/api';
import { useAction, useDebounced, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';
import { runsStore, useSession } from '../../../lib/session';
import { type PastSupplier } from '../../../lib/suppliers';
import { shortDate } from '../../../lib/format';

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
interface OwnSupplier {
  id: string;
  name: string;
  logoUrl: string | null;
  phone: string | null;
  archived: boolean;
  mergedInto: { id: string; name: string | null } | null;
  /** Decided 2026-12-13 (owner, #53): stored and shown; its orders are taken in by hand. */
  autoStockIn: boolean;
  itemCount: number;
  version: number;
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
  const { org } = useSession();
  const admin = runsStore(org);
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
      {admin ? <OwnSuppliers /> : null}
      {admin ? <PastSuppliers onAsked={() => void mine.reload()} /> : null}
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
      {admin ? <SharedSuppliers query={query} /> : null}
    </div>
  );
}

/**
 * Decided 2026-12-13 (owner): suppliers with no Haydar account that the store keeps for itself
 * (e.g. a big wholesaler). Only this store sees them; store admins add and change them.
 */
function OwnSuppliers() {
  const state = useLoad(() => get<{ items: OwnSupplier[] }>('/market/custom-suppliers'));
  const act = useAction();
  const [adding, setAdding] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const items = state.data?.items ?? [];
  const archivedCount = items.filter((s) => s.archived).length;

  // Decided 2026-12-13 (owner, #53): each supplier's Auto Stock In switch, on its card.
  async function setAutoStockIn(s: OwnSupplier, on: boolean) {
    const r = await act.run(() =>
      patch<OwnSupplier>(
        `/market/custom-suppliers/${s.id}`,
        { autoStockIn: on },
        { ifMatch: s.version },
      ),
    );
    if (r)
      state.setData({
        items: items.map((x) =>
          x.id === s.id ? { ...x, autoStockIn: r.autoStockIn, version: r.version } : x,
        ),
      });
  }

  return (
    <div className="stack">
      <div className="row between" style={{ marginTop: '1rem' }}>
        <h2>{t('Manual suppliers')}</h2>
        {!adding ? <button onClick={() => setAdding(true)}>{t('Add supplier')}</button> : null}
      </div>
      <ErrorNote error={act.error} />
      {adding ? (
        <SupplierForm
          busy={act.busy}
          fields={act.fields}
          onCancel={() => setAdding(false)}
          onSave={(v) =>
            void act
              .run(() => post('/market/custom-suppliers', v))
              .then((r) => {
                if (!r) return;
                setAdding(false);
                void state.reload();
              })
          }
        />
      ) : null}
      <Loaded state={state} isEmpty={(d) => !d.items.length} empty={t('No Manual suppliers yet.')}>
        {(d) => (
          <div className="grid2">
            {d.items
              .filter((s) => showArchived || !s.archived)
              .map((s) => (
                <div
                  key={s.id}
                  className={`card own-supplier-card${s.archived ? ' muted' : ''}`}
                  data-testid="own-supplier"
                >
                  <Link
                    href={`/app/suppliers/own/${s.id}${s.archived ? '' : '/order'}`}
                    className="stack own-supplier-link"
                  >
                    <div className="row between">
                      <span className="row" style={{ gap: 10 }}>
                        <Avatar name={s.name} url={s.logoUrl} size={40} />
                        <h3>{s.name}</h3>
                      </span>
                      {s.mergedInto ? (
                        <span className="pill">{t('On Haydar Store')}</span>
                      ) : s.archived ? (
                        <span className="pill grey">{t('Archived')}</span>
                      ) : null}
                    </div>
                    <span className="muted small">
                      {[s.phone, t('{n} items', { n: s.itemCount })].filter(Boolean).join(' · ')}
                    </span>
                  </Link>
                  {/* Beside the link, so turning it never opens the supplier. */}
                  {!s.archived ? (
                    <QuickAutoStockIn
                      name={s.name}
                      checked={s.autoStockIn}
                      disabled={act.busy}
                      onChange={(on) => void setAutoStockIn(s, on)}
                    />
                  ) : null}
                </div>
              ))}
          </div>
        )}
      </Loaded>
      {archivedCount ? (
        <button className="ghost" onClick={() => setShowArchived((v) => !v)}>
          {showArchived ? t('Hide archived') : t('Show archived ({n})', { n: archivedCount })}
        </button>
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-22 (owner): suppliers this store disconnected. They are not in the Suppliers tab;
 * here a tap opens their old invoices and payments, and Connect again asks them as before.
 */
function PastSuppliers({ onAsked }: { onAsked: () => void }) {
  const state = useLoad(() => get<{ items: PastSupplier[] }>('/market/suppliers/disconnected'));
  const act = useAction();
  const [just, setJust] = useState(false);
  useEffect(() => {
    setJust(new URLSearchParams(window.location.search).get('disconnected') === '1');
  }, []);
  const items = state.data?.items ?? [];
  if (!items.length && !just) return null;
  return (
    <section className="stack" data-testid="past-suppliers">
      <h2 style={{ marginTop: '1rem' }}>{t('Disconnected')}</h2>
      {just ? (
        <div className="notice ok">
          {t('Disconnected. Its old invoices and payments are below.')}
        </div>
      ) : null}
      <ErrorNote error={act.error} />
      <div className="grid2">
        {items.map((p) => (
          <div key={p.linkId} className="card stack" data-testid="past-supplier">
            <Link
              href={`/app/distributors/${p.organization.id}`}
              className="row past-supplier-link"
              style={{ gap: 10 }}
            >
              <Avatar name={p.organization.name} url={p.organization.logoUrl} size={40} />
              <span className="stack" style={{ gap: 2 }}>
                <b>{p.organization.name}</b>
                <span className="muted small">
                  {t('Disconnected on {date}', {
                    date: shortDate(p.disconnectedAt.slice(0, 10)),
                  })}
                </span>
              </span>
            </Link>
            <div className="row">
              <Link className="btn ghost" href={`/app/distributors/${p.organization.id}`}>
                {t('Old invoices and payments')}
              </Link>
              <button
                type="button"
                className="ghost"
                disabled={act.busy}
                onClick={() =>
                  void act
                    .run(() => post(`/organizations/${p.organization.id}/applications`))
                    .then((r) => {
                      if (!r) return;
                      void state.reload();
                      onAsked();
                    })
                }
              >
                {t('Connect again')}
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
