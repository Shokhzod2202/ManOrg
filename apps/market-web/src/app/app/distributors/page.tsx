'use client';
import Link from 'next/link';
import { useState } from 'react';
import { QuickAutoStockIn } from '../../../components/auto-stock-in';
import { ownBalances } from '../../../components/own-supplier-money';
import { SupplierLogo } from '../../../components/supplier-logo';
import { Icon } from '../../../components/icons';
import { ErrorNote, Loaded, PageHead } from '../../../components/ui';
import { get, patch, put } from '../../../lib/api';
import { won } from '../../../lib/format';
import { runsStore, useSession } from '../../../lib/session';
import { move, nextCutoff, sortSuppliers, type Supplier } from '../../../lib/suppliers';
import { useAction, useLoad } from '../../../lib/use-load';
import { t } from '../../../lib/i18n';

interface Totals {
  totals: { outstanding: number; pendingPayments: number };
}

/** Decided 2026-12-14 (owner): a Manual supplier (no Haydar account), listed with the others. */
interface ManualSupplier {
  id: string;
  name: string;
  logoUrl: string | null;
  phone: string | null;
  archived: boolean;
  mergedInto: { id: string } | null;
  autoStockIn: boolean;
  itemCount: number;
  version: number;
}

/**
 * Decided 2026-12-07 (owner): the store's Suppliers tab (first named Distributors). Every distributor and bakery it buys
 * from, in the order this person sets; a tap opens that supplier's page.
 * Decided 2026-12-14 (owner): store admins also see their Manual suppliers here, after the
 * connected ones, and a tap opens the Manual supplier's page to order from its catalog. A small
 * green Connected label marks connected suppliers and a red Manual label marks Manual ones.
 */
export default function Suppliers() {
  const { org, me, reloadMe } = useSession();
  const orgId = org?.organization.id ?? '';
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const admin = runsStore(org);
  // Manual suppliers are the store admins' own (market.customSuppliers.manage).
  const manual = useLoad(
    async () =>
      admin
        ? (await get<{ items: ManualSupplier[] }>('/market/custom-suppliers')).items.filter(
            (m) => !m.archived && !m.mergedInto,
          )
        : [],
    [admin],
  );
  const suppliers =
    (list.data?.items ?? []).filter((s) => s.status === 'approved').length +
    (manual.data ?? []).length;
  const seesMoney = org?.role === 'admin';
  const owed = useLoad(async () => {
    // What is owed is for admins (decided 2026-12-26, owner).
    const approved = (seesMoney ? (list.data?.items ?? []) : []).filter(
      (s) => s.status === 'approved',
    );
    const rows = await Promise.all(
      approved.map(async (s) => {
        const r = await get<Totals>(`/finance/summary?provider_id=${s.organization.id}`).catch(
          () => null,
        );
        return [s.organization.id, r?.totals.outstanding ?? 0] as const;
      }),
    );
    return new Map(rows);
  }, [list.data, seesMoney]);
  // Decided 2026-12-29 (owner, issue 167): Manual suppliers show what is owed too, once it is kept.
  const ownOwed = useLoad(
    async () =>
      new Map(
        (seesMoney ? await ownBalances().catch(() => []) : []).map((b) => [b.supplierId, b.owed]),
      ),
    [seesMoney],
  );
  const [sorting, setSorting] = useState(false);
  const [local, setLocal] = useState<string[] | null>(null);
  const saved = local ?? me?.preferences?.supplierOrder?.[orgId] ?? [];
  const act = useAction();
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

  async function setManualAutoStockIn(m: ManualSupplier, on: boolean) {
    const r = await autoAct.run(() =>
      patch<ManualSupplier>(
        `/market/custom-suppliers/${m.id}`,
        { autoStockIn: on },
        { ifMatch: m.version },
      ),
    );
    if (r)
      manual.setData(
        (manual.data ?? []).map((x) =>
          x.id === m.id ? { ...x, autoStockIn: r.autoStockIn, version: r.version } : x,
        ),
      );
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
      <ErrorNote error={act.error ?? autoAct.error ?? manual.error} />
      <Loaded
        state={list}
        isEmpty={(d) => !d.items.length && !manual.data?.length}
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
                    <SupplierLogo org={s.organization} />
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
                    <SupplierLogo org={s.organization} />
                    <span className="grow">
                      <b>{s.organization.name}</b>
                      <span className="muted small">{sub}</span>
                      {/* Decided 2026-12-08: under the name, so a phone keeps the name on one line. */}
                      <span className="row" style={{ gap: 4, marginTop: 4, justifySelf: 'start' }}>
                        {due > 0 ? (
                          <span className="pill warn">{t('Owe {due}', { due: won(due) })}</span>
                        ) : null}
                        <span className="pill" data-testid="supplier-connected">
                          {t('Connected')}
                        </span>
                      </span>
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
              {(manual.data ?? []).map((m) => {
                const row = (
                  <Link
                    key={m.id}
                    href={`/app/suppliers/own/${m.id}/order`}
                    className="list-row"
                    data-testid="manual-supplier"
                  >
                    <SupplierLogo org={{ type: 'store', logoUrl: m.logoUrl }} />
                    <span className="grow">
                      <b>{m.name}</b>
                      <span className="muted small">
                        {[m.phone, t('{n} items', { n: m.itemCount })].filter(Boolean).join(' · ')}
                      </span>
                      <span className="row" style={{ gap: 4, marginTop: 4, justifySelf: 'start' }}>
                        {(ownOwed.data?.get(m.id) ?? 0) > 0 ? (
                          <span className="pill warn" data-testid="manual-owed">
                            {t('Owe {due}', { due: won(ownOwed.data?.get(m.id)) })}
                          </span>
                        ) : null}
                        <span className="pill bad" data-testid="supplier-manual">
                          {t('Manual')}
                        </span>
                      </span>
                    </span>
                    <Icon name="right" size={20} />
                  </Link>
                );
                if (sorting) return row;
                return (
                  <div key={m.id} className="list-row-with-switch">
                    {row}
                    <QuickAutoStockIn
                      name={m.name}
                      checked={m.autoStockIn}
                      disabled={autoAct.busy}
                      onChange={(on) => void setManualAutoStockIn(m, on)}
                    />
                  </div>
                );
              })}
            </div>
          );
        }}
      </Loaded>
      {/* Decided 2027-01-01 (owner): only with two suppliers or more is there anything to compare. */}
      {admin && !sorting && suppliers > 1 ? (
        <Link className="card row between" href="/app/distributors/prices" data-testid="compare">
          <strong>{t('Compare prices')}</strong>
          <Icon name="right" size={20} />
        </Link>
      ) : null}
    </div>
  );
}
