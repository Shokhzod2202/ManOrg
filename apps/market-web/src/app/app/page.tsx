'use client';
import Link from 'next/link';
import { Announcements } from '../../components/announcements';
import { ToApprove } from '../../components/approve';
import { CorrectionsWaiting } from '../../components/delivery-changes';
import { ChangesWaiting } from '../../components/order-changes';
import { PunchCard } from '../../components/punch-card';
import { SellerOrders } from '../../components/seller-orders';
import { Icon } from '../../components/icons';
import { SalesCard } from '../../components/sales-report';
import { SellerToday } from '../../components/today-grid';
import { TodayInbox } from '../../components/today-inbox';
import { TelegramPrompt } from '../../components/telegram-prompt';
import { Loaded } from '../../components/ui';
import { get } from '../../lib/api';
import { count, seoulDate, shortDate, won } from '../../lib/format';
import { runsStore, useSession } from '../../lib/session';
import { useLoad } from '../../lib/use-load';
import { intl, t } from '../../lib/i18n';
import { localDate } from '../../lib/dates';

interface Expiring {
  items: {
    lotId: string;
    product: { name: string };
    quantity: number;
    expiresOn: string;
    expired: boolean;
  }[];
}
interface Order {
  id: string;
  provider: { name: string };
  contractor: { name: string };
  deliveryDate: string;
  status: string;
  lines: unknown[];
}
interface Summary {
  totals: { outstanding: number; pendingPayments: number };
}
interface Home {
  tasks: { id: string; title: string; dueDate: string | null }[];
}

function Stat({
  label,
  value,
  href,
  link,
  bad,
}: {
  label: string;
  value: string;
  href: string;
  link: string;
  bad?: boolean;
}) {
  // "3 lots" / "3 ta partiya": the number stays big and the word after it smaller, so it fits.
  const figure = /^(\d[\d,.]*)\s+(\D.*)$/.exec(value);
  return (
    <div className="card">
      <div className="muted small">{label}</div>
      <p className="big stat-value" style={bad ? { color: 'var(--red)' } : undefined}>
        {figure ? (
          <>
            {figure[1]}
            <span className="stat-unit">{figure[2]}</span>
          </>
        ) : (
          value
        )}
      </p>
      <Link href={href}>{link}</Link>
    </div>
  );
}

/** Admins: what needs action today (decided 2026-12-06, store plan). No bakery cards. */
function AdminToday({ seller }: { seller: boolean }) {
  // Decided 2026-12-11 (owner): a distributor's Today is a 2 by 2 grid of tiles.
  if (seller)
    return (
      <>
        {/* Decided 2026-12-07 (owner): what waits for an answer is on Today, as in the Bakery app. */}
        <CorrectionsWaiting />
        <ChangesWaiting seller />
        <SellerToday />
        {/* Decided 2026-12-15 (owner): orders sit on Today, under the four cards; the tab bar's
            second place is the Map. */}
        <SellerOrders embedded />
      </>
    );
  return <StoreToday admin />;
}

/**
 * A store's Today: approvals, its sales, its orders (on Invoices), stock and what it owes. A
 * Manager has their own punch card in place of the money.
 */
function StoreToday({ admin }: { admin: boolean }) {
  const today = seoulDate();
  const orders = useLoad(() => get<{ items: Order[] }>(`/orders?from=${today}&to=${seoulDate(7)}`));
  const expiring = useLoad(() => get<Expiring>('/market/stock/expiring?days=3'));
  // A store's balance is kept per supplier.
  const money = useLoad(async (): Promise<Summary | null> => {
    // Decided 2026-12-26 (owner): sales and what is owed are for admins, not for a Manager.
    if (!admin) return null;
    const sup = await get<{ items: { status: string; organization: { id: string } }[] }>(
      '/market/suppliers',
    );
    const each = await Promise.all(
      sup.items
        .filter((x) => x.status === 'approved')
        .map((x) => get<Summary>(`/finance/summary?provider_id=${x.organization.id}`)),
    );
    return {
      totals: {
        outstanding: each.reduce((n, x) => n + x.totals.outstanding, 0),
        pendingPayments: each.reduce((n, x) => n + x.totals.pendingPayments, 0),
      },
    };
  }, [admin]);
  return (
    <>
      <ToApprove />
      <CorrectionsWaiting />
      <ChangesWaiting seller={false} />
      {/* Decided 2026-12-26 (owner): a Manager works shifts; an admin logs no hours. */}
      {admin ? <SalesCard /> : <PunchCard title={t('My shift')} />}
      <section className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>{t('Your orders this week')}</h2>
          <Link className="btn" href="/app/order">
            {t('New order')}
          </Link>
        </div>
        <Loaded
          state={orders}
          isEmpty={(d) => !d.items.some((o) => o.status === 'placed')}
          empty={t('No orders for the next 7 days yet.')}
        >
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.items
                .filter((o) => o.status === 'placed')
                .slice(0, 6)
                .map((o) => (
                  <Link key={o.id} href="/app/invoices" className="list-row">
                    <span className="grow">
                      <b>{o.provider.name}</b>
                      <span className="muted small">
                        {`${shortDate(o.deliveryDate)} · ${count(o.lines.length, 'item')}`}
                      </span>
                    </span>
                    <Icon name="right" size={20} />
                  </Link>
                ))}
            </div>
          )}
        </Loaded>
      </section>
      <div
        className="grid2"
        style={{ gridTemplateColumns: `repeat(${admin ? 2 : 1}, minmax(0, 1fr))` }}
      >
        <Stat
          label={t('Expiring in 3 days')}
          value={
            expiring.data ? count(expiring.data.items.length, 'lot') : expiring.error ? '—' : '…'
          }
          href="/app/inventory"
          link={t('Stock')}
          bad={Boolean(expiring.data?.items.length)}
        />
        {admin ? (
          <Stat
            label={t('You owe suppliers')}
            value={money.data ? won(money.data.totals.outstanding) : money.error ? '—' : '…'}
            href="/app/invoices"
            link={t('Invoices')}
          />
        ) : null}
      </div>
    </>
  );
}

/** Employees: their shift and tasks. No prices, orders or money (decided 2026-11-29). */
function EmployeeToday() {
  const home = useLoad(() => get<Home>('/dashboard/home'));
  const expiring = useLoad(() => get<Expiring>('/market/stock/expiring?days=3'));
  return (
    <>
      {/* Decided 2026-12-26 (owner): start, pause, resume and end right on Today. */}
      <PunchCard title={t('My shift')} />
      <Loaded state={home}>
        {(h) => (
          <>
            <section className="card stack">
              <h2 style={{ margin: 0 }}>{t('Tasks today')}</h2>
              {h.tasks.length ? (
                <div className="list" style={{ padding: 0 }}>
                  {h.tasks.map((t) => (
                    <div key={t.id} className="list-row">
                      <span className="grow">
                        <b>{t.title}</b>
                        <span className="muted small">
                          {t.dueDate ? shortDate(t.dueDate.slice(0, 10)) : ''}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="empty">{t('No tasks for you today.')}</div>
              )}
            </section>
          </>
        )}
      </Loaded>
      <Stat
        label={t('Expiring in 3 days')}
        value={
          expiring.data ? count(expiring.data.items.length, 'lot') : expiring.error ? '—' : '…'
        }
        href="/app/inventory"
        link={t('See stock')}
        bad={Boolean(expiring.data?.items.length)}
      />
    </>
  );
}

export default function Today() {
  const { org, me } = useSession();
  if (!org) return null;
  const admin = org.role === 'admin';
  const manager = !admin && runsStore(org);
  const date = localDate(new Date(), intl(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Seoul',
  });
  return (
    <div className="stack">
      <div className="page-head today-head">
        <div className="today-title">
          <div>
            <h1>{admin ? t('Today') : t('Hi, {name}', { name: me?.name.split(' ')[0] ?? '' })}</h1>
            <p className="muted" style={{ margin: 0 }}>
              {date}
            </p>
          </div>
          {/* Decided 2026-12-11 (owner): a store's clients, one tap from Today (Handheld
              checkout → Purchases). Distributors have no checkout. */}
          {org.organization.type !== 'distributor' ? (
            <Link
              href="/app/checkout?tab=purchases"
              className="today-clients"
              data-testid="today-clients"
            >
              <Icon name="users" />
              <span>{t('Clients')}</span>
            </Link>
          ) : null}
        </div>
        {/* Decided 2026-12-11 (owner): Actions needed and chats, in every organization. */}
        <TodayInbox />
      </div>
      <Announcements />
      <TelegramPrompt />
      {admin ? (
        <AdminToday seller={org.organization.type === 'distributor'} />
      ) : manager ? (
        <StoreToday admin={false} />
      ) : (
        <EmployeeToday />
      )}
    </div>
  );
}
