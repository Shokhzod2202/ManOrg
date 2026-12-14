'use client';
import Link from 'next/link';
import { useState } from 'react';
import { QuickAutoStockIn } from '../../../components/auto-stock-in';
import { Icon } from '../../../components/icons';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, put } from '../../../lib/api';
import { won } from '../../../lib/format';
import { useSession } from '../../../lib/session';
import { move, nextCutoff, sortSuppliers, type Supplier } from '../../../lib/suppliers';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Totals {
  totals: { outstanding: number; pendingPayments: number };
}

/**
 * Decided 2026-12-07 (owner): the store's Suppliers tab (first named Distributors). Every distributor and bakery it buys
 * from, in the order this person sets; a tap opens that supplier's page.
 */
export default function Suppliers() {
  const { org, me, reloadMe } = useSession();
  const orgId = org?.organization.id ?? '';
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const owed = useLoad(async () => {
    const approved = (list.data?.items ?? []).filter((s) => s.status === 'approved');
    const rows = await Promise.all(
      approved.map(async (s) => {
        const r = await get<Totals>(`/finance/summary?provider_id=${s.organization.id}`).catch(
          () => null,
        );
        return [s.organization.id, r?.totals.outstanding ?? 0] as const;
      }),
    );
    return new Map(rows);
  }, [list.data]);
  const [sorting, setSorting] = useState(false);
  const [local, setLocal] = useState<string[] | null>(null);
  const saved = local ?? me?.preferences?.supplierOrder?.[orgId] ?? [];
  const act = useAction();
  const admin = org?.role === 'admin';
  // Decided 2026-12-13 (owner, #53): Auto Stock In per supplier, switched from its row.
  const [auto, setAuto] = useState<Record<string, boolean>>({});
  const autoAct = useAction();

  async function setAutoStockIn(id: string, on: boolean) {
    setAuto((a) => ({ ...a, [id]: on }));
    const r = await autoAct.run(() =>
      put<{ autoStockIn: boolean }>(`/market/stock/suppliers/${id}/auto-stock-in`, { on }),
    );
    setAuto((a) => ({ ...a, [id]: r ? r.autoStockIn : !on }));
  }

  async function shift(items: Supplier[], id: string, by: -1 | 1) {
    const ids = move(
      items.filter((s) => s.status === 'approved').map((s) => s.organization.id),
      id,
      by,
    );
    setLocal(ids);
    const ok = await act.run(() =>
      put('/me/supplier-order', { organizationId: orgId, supplierIds: ids }, { org: null }),
    );
    if (ok !== undefined) void reloadMe();
  }

  return (
    <div className="stack">
      <PageHead
        title={t('Suppliers')}
        actions={
          <>
            <button
              type="button"
              className={sorting ? '' : 'ghost'}
              aria-pressed={sorting}
              onClick={() => setSorting(!sorting)}
            >
              {sorting ? t('Done') : t('Sort')}
            </button>
            <Link className="btn ghost" href="/app/suppliers">
              {t('Find more')}
            </Link>
          </>
        }
      />
      <ErrorNote error={act.error ?? autoAct.error} />
      <Loaded
        state={list}
        isEmpty={(d) => !d.items.length}
        empty={t('No suppliers yet. Tap Find more to ask a distributor or bakery to supply you.')}
      >
        {(d) => {
          const items = sortSuppliers(d.items, saved);
          const approved = items.filter((s) => s.status === 'approved');
          return (
            <div className="list" data-testid="distributors">
              {items.map((s) => {
                const id = s.organization.id;
                const waiting = s.status === 'pending';
                const at = approved.findIndex((x) => x.organization.id === id);
                const due = owed.data?.get(id) ?? 0;
                const sub = waiting
                  ? t('Waiting for them to approve you')
                  : s.organization.type === 'distributor'
                    ? (nextCutoff(s) ?? t('No delivery day open'))
                    : t(s.organization.typeLabel);
                const body = (
                  <>
                    {s.organization.logoUrl ? (
                      <img
                        src={s.organization.logoUrl}
                        alt=""
                        width={40}
                        height={40}
                        className="avatar"
                        data-testid="supplier-logo"
                      />
                    ) : (
                      <span className="ico">
                        <Icon name={s.organization.type === 'distributor' ? 'truck' : 'store'} />
                      </span>
                    )}
                    <span className="grow">
                      <b>{s.organization.name}</b>
                      <span className="muted small">{sub}</span>
                    </span>
                  </>
                );
                if (sorting && !waiting)
                  return (
                    <div key={id} className="list-row" data-testid="distributor">
                      {body}
                      <span className="sort-btns">
                        <button
                          type="button"
                          aria-label={t('Move {name} up', { name: s.organization.name })}
                          disabled={at === 0 || act.busy}
                          onClick={() => void shift(items, id, -1)}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          aria-label={t('Move {name} down', { name: s.organization.name })}
                          disabled={at === approved.length - 1 || act.busy}
                          onClick={() => void shift(items, id, 1)}
                        >
                          ↓
                        </button>
                      </span>
                    </div>
                  );
                if (waiting)
                  return (
                    <div key={id} className="list-row" data-testid="distributor">
                      {body}
                      <span className="pill warn">{t('Waiting')}</span>
                    </div>
                  );
                const link = (
                  <Link
                    key={id}
                    href={`/app/distributors/${id}`}
                    className="list-row"
                    data-testid="distributor"
                  >
                    <span className="ico">
                      <Icon name={s.organization.type === 'distributor' ? 'truck' : 'store'} />
                    </span>
                    <span className="grow">
                      <b>{s.organization.name}</b>
                      <span className="muted small">{sub}</span>
                      {/* Decided 2026-12-08: under the name, so a phone keeps the name on one line. */}
                      {due > 0 ? (
                        <span className="pill warn" style={{ justifySelf: 'start', marginTop: 4 }}>
                          {t('Owe {due}', { due: won(due) })}
                        </span>
                      ) : null}
                    </span>
                    <Icon name="right" size={20} />
                  </Link>
                );
                if (!admin) return link;
                // The switch sits beside the row's link, so turning it never opens the supplier.
                return (
                  <div key={id} className="list-row-with-switch">
                    {link}
                    <QuickAutoStockIn
                      name={s.organization.name}
                      checked={auto[id] ?? s.autoStockIn ?? false}
                      disabled={autoAct.busy}
                      onChange={(on) => void setAutoStockIn(id, on)}
                    />
                  </div>
                );
              })}
            </div>
          );
        }}
      </Loaded>
    </div>
  );
}
