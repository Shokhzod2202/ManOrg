'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '../../../../../components/confirm-dialog';
import { Icon } from '../../../../../components/icons';
import { SupplierReminders } from '../../../../../components/supplier-reminders';
import { SupplierHead } from '../../../../../components/supplier-page';
import { ErrorNote, Loaded } from '../../../../../components/ui';
import { get, post } from '../../../../../lib/api';
import { mark, t } from '../../../../../lib/i18n';
import { runsStore, useSession } from '../../../../../lib/session';
import { type Supplier } from '../../../../../lib/suppliers';
import { useAction, useLoad } from '../../../../../lib/use-load';

type Row = [href: string, label: string, icon: Parameters<typeof Icon>[0]['name']];

/**
 * Decided 2026-12-29 (owner, issue 167): a connected supplier's settings, opened by the gear on its
 * page. The page itself is for ordering; what is changed rarely is here. Its products and prices
 * are the supplier's own, so there is nothing to edit about them.
 */
export default function DistributorSettings() {
  const { id } = useParams<{ id: string }>();
  const { org } = useSession();
  const list = useLoad(() => get<{ items: Supplier[] }>('/market/suppliers'));
  const s = list.data?.items.find((x) => x.organization.id === id && x.status === 'approved');
  const page = `/app/distributors/${id}`;
  const rows: Row[] = [
    [page, mark('Order'), 'tag'],
    [`${page}?tab=invoices`, mark('Invoices'), 'receipt'],
    // Decided 2026-12-26 (owner): money with a supplier is for admins, not for a store's Manager.
    ...(org?.role === 'admin'
      ? [[`${page}?tab=finance`, mark('Finance'), 'wallet'] satisfies Row]
      : []),
    [`${page}?tab=documents`, mark('Documents'), 'doc'],
    ...(s?.organization.type === 'distributor'
      ? [['/app/order/standing', mark('Standing orders'), 'cal'] satisfies Row]
      : []),
  ];
  return (
    <div className="stack">
      <Loaded state={list}>
        {() =>
          !s || !runsStore(org) ? (
            <div className="empty">
              {t('This supplier is not in your list, or has not approved you yet.')}{' '}
              <Link href="/app/distributors">{t('Back to Suppliers')}</Link>
            </div>
          ) : (
            <>
              <SupplierHead
                org={s.organization}
                name={s.organization.name}
                sub={t('Supplier settings')}
              />
              <div className="list">
                {rows.map(([href, label, icon]) => (
                  <Link key={href} href={href} className="list-row">
                    <Icon name={icon} size={20} />
                    <b className="grow">{t(label)}</b>
                    <Icon name="right" size={20} />
                  </Link>
                ))}
              </div>
              {org?.role === 'admin' ? (
                <SupplierReminders kind="connected" supplierId={id} />
              ) : null}
              <Disconnect s={s} />
            </>
          )
        }
      </Loaded>
    </div>
  );
}

/**
 * Decided 2026-12-22 (owner): a store admin disconnects a supplier. It leaves the Suppliers tab
 * and nothing new can be ordered; its invoices and payments stay under Find suppliers →
 * Disconnected. The server refuses while an order for today or later is still open.
 */
function Disconnect({ s }: { s: Supplier }) {
  const [asking, setAsking] = useState(false);
  const [converting, setConverting] = useState(false);
  const act = useAction();
  const router = useRouter();
  return (
    <section className="stack sup-disconnect">
      <ErrorNote error={act.error} />
      {/* Decided 2026-12-22 (owner): keep ordering from them as a Manual supplier. */}
      <button
        type="button"
        className="ghost"
        data-testid="supplier-to-manual"
        onClick={() => setConverting(true)}
      >
        {t('Manage this supplier myself')}
      </button>
      {converting ? (
        <ConfirmDialog
          title={t('Make {name} a Manual supplier?', { name: s.organization.name })}
          line={t(
            'Your matched items come along with their prices now, and you edit them yourself. Then this supplier is disconnected.',
          )}
          detail={t(
            'Use this when they stop using Haydar. Old invoices and payments stay under Find suppliers → Disconnected.',
          )}
          confirmLabel={t('Make Manual supplier')}
          busy={act.busy}
          onCancel={() => setConverting(false)}
          onConfirm={() =>
            void act
              .run(() =>
                post<{ customSupplierId: string; items: number }>(
                  `/market/suppliers/${s.organization.id}/to-manual`,
                  {},
                ),
              )
              .then((r) => {
                setConverting(false);
                if (r) router.push(`/app/suppliers/own/${r.customSupplierId}?copied=${r.items}`);
              })
          }
        />
      ) : null}
      <button
        type="button"
        className="ghost danger-text"
        data-testid="disconnect-supplier"
        onClick={() => setAsking(true)}
      >
        {t('Disconnect this supplier')}
      </button>
      {asking ? (
        <ConfirmDialog
          title={t('Disconnect {name}?', { name: s.organization.name })}
          line={t('It leaves your Suppliers tab and you cannot order from it.')}
          detail={t(
            'Old invoices and payments stay under Find suppliers → Disconnected. You can ask to connect again later.',
          )}
          confirmLabel={t('Disconnect')}
          busy={act.busy}
          onCancel={() => setAsking(false)}
          onConfirm={() =>
            void act
              .run(() => post(`/market/suppliers/${s.organization.id}/disconnect`, {}))
              .then((r) => {
                setAsking(false);
                if (r) router.push('/app/suppliers?disconnected=1');
              })
          }
        />
      ) : null}
    </section>
  );
}
