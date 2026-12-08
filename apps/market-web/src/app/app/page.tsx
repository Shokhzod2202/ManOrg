'use client';
import Link from 'next/link';
import { Announcements } from '../../components/announcements';
import { ToApprove } from '../../components/approve';
import { CorrectionsWaiting } from '../../components/delivery-changes';
import { ChangesWaiting } from '../../components/order-changes';
import { Icon } from '../../components/icons';
import { SalesCard } from '../../components/sales-report';
import { Loaded } from '../../components/ui';
import { get } from '../../lib/api';
import { count, seoulDate, shortDate, won } from '../../lib/format';
import { useSession } from '../../lib/session';
import { useLoad } from '../../lib/use-load';
import { intl, mark, t } from '../../lib/i18n';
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
interface Delivery {
  id: string | null;
  provider: { id: string; name: string };
  contractor: { id: string; name: string };
  deliveryDate: string;
  status: string;
  lines: unknown[];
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
  punchCard: { status: string; current: { startedAt?: string } | null };
  tasks: { id: string; title: string; dueDate: string | null }[];
}

const STATUS: Record<string, [string, string]> = {
  not_started: [mark('Not delivered yet'), 'grey'],
  draft: [mark('Being delivered'), 'warn'],
  completed: [mark('To approve'), 'warn'],
  confirmed: [mark('Confirmed'), 'ok'],
  change_requested: [mark('Change asked'), 'bad'],
};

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
  const today = seoulDate();
  // Decided 2026-12-08 (owner): a store's orders are on Invoices.
  const ordersPage = seller ? '/app/orders' : '/app/invoices';
  // Decided 2026-12-09 (owner): a store sees its sales here instead of "Arriving today".
  const deliveries = useLoad(
    async () =>
      seller
        ? get<{ items: Delivery[] }>(`/deliveries?from=${today}&to=${today}`)
        : { items: [] as Delivery[] },
    [seller],
  );
  const orders = useLoad(() => get<{ items: Order[] }>(`/orders?from=${today}&to=${seoulDate(7)}`));
  const expiring = useLoad(() => get<Expiring>('/market/stock/expiring?days=3'));
  // A store's balance is kept per supplier; a seller's summary covers every store at once.
  const money = useLoad(async (): Promise<Summary> => {
    if (seller) return get<Summary>('/finance/summary');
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
  });
  const other = (x: { provider: { name: string }; contractor: { name: string } }) =>
    seller ? x.contractor.name : x.provider.name;
  return (
    <>
      {seller ? null : <ToApprove />}
      {/* Decided 2026-12-07 (owner): what waits for an answer is on Today, as in the Bakery app. */}
      <CorrectionsWaiting />
      <ChangesWaiting seller={seller} />
      {seller ? null : <SalesCard />}
      {seller ? (
        <section className="card stack">
          <div className="row between">
            <h2 style={{ margin: 0 }}>{t('Going out today')}</h2>
            <Icon name="truck" />
          </div>
          <Loaded
            state={deliveries}
            isEmpty={(d) => !d.items.length}
            empty={t('No deliveries today.')}
          >
            {(d) => (
              <div className="list" style={{ padding: 0 }}>
                {d.items.map((x) => {
                  const [label, tone] = STATUS[x.status] ?? [x.status, 'grey'];
                  return (
                    <Link
                      key={`${x.provider.id}${x.contractor.id}`}
                      href={ordersPage}
                      className="list-row"
                    >
                      <span className="grow">
                        <b>{other(x)}</b>
                        <span className="muted small">{count(x.lines.length, 'item')}</span>
                      </span>
                      <span className={`pill ${tone}`}>{t(label)}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </Loaded>
        </section>
      ) : null}
      <section className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>
            {seller ? t('Orders this week') : t('Your orders this week')}
          </h2>
          {seller ? null : (
            <Link className="btn" href="/app/order">
              {t('New order')}
            </Link>
          )}
        </div>
        <Loaded
          state={orders}
          isEmpty={(d) => !d.items.some((o) => o.status === 'placed')}
          empty={
            seller ? t('No orders for the next 7 days.') : t('No orders for the next 7 days yet.')
          }
        >
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.items
                .filter((o) => o.status === 'placed')
                .slice(0, 6)
                .map((o) => (
                  <Link key={o.id} href={ordersPage} className="list-row">
                    <span className="grow">
                      <b>{other(o)}</b>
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
      <div className="grid2" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
        <Stat
          label={t('Expiring in 3 days')}
          value={
            expiring.data ? count(expiring.data.items.length, 'lot') : expiring.error ? '—' : '…'
          }
          href="/app/inventory"
          link={seller ? t('Warehouse') : t('Stock')}
          bad={Boolean(expiring.data?.items.length)}
        />
        <Stat
          label={seller ? t('Stores owe you') : t('You owe suppliers')}
          value={money.data ? won(money.data.totals.outstanding) : money.error ? '—' : '…'}
          href={seller ? '/app/orders' : '/app/invoices'}
          link={seller ? t('Orders and money') : t('Invoices')}
        />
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
      <Loaded state={home}>
        {(h) => (
          <>
            <section
              className="card"
              style={{ background: 'var(--green)', color: 'var(--on-primary)' }}
            >
              <div className="small" style={{ opacity: 0.85 }}>
                {t('Your shift')}
              </div>
              <p className="big" style={{ color: 'var(--on-primary)' }}>
                {h.punchCard.current ? t('On shift') : t('Not on shift')}
              </p>
            </section>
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
  const date = localDate(new Date(), intl(), {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Seoul',
  });
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{admin ? t('Today') : t('Hi, {name}', { name: me?.name.split(' ')[0] ?? '' })}</h1>
          <p className="muted" style={{ margin: 0 }}>
            {date}
          </p>
        </div>
      </div>
      <Announcements />
      {admin ? <AdminToday seller={org.organization.type === 'distributor'} /> : <EmployeeToday />}
    </div>
  );
}
