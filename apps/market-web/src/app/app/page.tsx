'use client';
import Link from 'next/link';
import { Announcements } from '../../components/announcements';
import { ToApprove } from '../../components/approve';
import { CorrectionsWaiting } from '../../components/delivery-changes';
import { ChangesWaiting } from '../../components/order-changes';
import { Icon } from '../../components/icons';
import { Loaded } from '../../components/ui';
import { get } from '../../lib/api';
import { seoulDate, shortDate, won } from '../../lib/format';
import { useSession } from '../../lib/session';
import { useLoad } from '../../lib/use-load';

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
  not_started: ['Not delivered yet', 'grey'],
  draft: ['Being delivered', 'warn'],
  completed: ['To approve', 'warn'],
  confirmed: ['Confirmed', 'ok'],
  change_requested: ['Change asked', 'bad'],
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
  return (
    <div className="card">
      <div className="muted small">{label}</div>
      <p className="big" style={bad ? { color: 'var(--red)' } : undefined}>
        {value}
      </p>
      <Link href={href}>{link}</Link>
    </div>
  );
}

/** Admins: what needs action today (decided 2026-12-06, store plan). No bakery cards. */
function AdminToday({ seller }: { seller: boolean }) {
  const today = seoulDate();
  const deliveries = useLoad(() =>
    get<{ items: Delivery[] }>(`/deliveries?from=${today}&to=${today}`),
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
      <section className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>{seller ? 'Going out today' : 'Arriving today'}</h2>
          <Icon name="truck" />
        </div>
        <Loaded state={deliveries} isEmpty={(d) => !d.items.length} empty="No deliveries today.">
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.items.map((x) => {
                const [label, tone] = STATUS[x.status] ?? [x.status, 'grey'];
                return (
                  <Link
                    key={`${x.provider.id}${x.contractor.id}`}
                    href="/app/orders"
                    className="list-row"
                  >
                    <span className="grow">
                      <b>{other(x)}</b>
                      <span className="muted small">{x.lines.length} items</span>
                    </span>
                    <span className={`pill ${tone}`}>{label}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </Loaded>
      </section>
      <section className="card stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>{seller ? 'Orders this week' : 'Your orders this week'}</h2>
          {seller ? null : (
            <Link className="btn" href="/app/order">
              New order
            </Link>
          )}
        </div>
        <Loaded
          state={orders}
          isEmpty={(d) => !d.items.some((o) => o.status === 'placed')}
          empty={seller ? 'No orders for the next 7 days.' : 'No orders for the next 7 days yet.'}
        >
          {(d) => (
            <div className="list" style={{ padding: 0 }}>
              {d.items
                .filter((o) => o.status === 'placed')
                .slice(0, 6)
                .map((o) => (
                  <Link key={o.id} href="/app/orders" className="list-row">
                    <span className="grow">
                      <b>{other(o)}</b>
                      <span className="muted small">
                        {shortDate(o.deliveryDate)} · {o.lines.length} items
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
          label="Expiring in 3 days"
          value={expiring.data ? `${expiring.data.items.length} lots` : expiring.error ? '—' : '…'}
          href="/app/inventory"
          link={seller ? 'Warehouse' : 'Stock'}
          bad={Boolean(expiring.data?.items.length)}
        />
        <Stat
          label={seller ? 'Stores owe you' : 'You owe suppliers'}
          value={money.data ? won(money.data.totals.outstanding) : money.error ? '—' : '…'}
          href="/app/orders"
          link="Orders and money"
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
                Your shift
              </div>
              <p className="big" style={{ color: 'var(--on-primary)' }}>
                {h.punchCard.current ? 'On shift' : 'Not on shift'}
              </p>
            </section>
            <section className="card stack">
              <h2 style={{ margin: 0 }}>Tasks today</h2>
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
                <div className="empty">No tasks for you today.</div>
              )}
            </section>
          </>
        )}
      </Loaded>
      <Stat
        label="Expiring in 3 days"
        value={expiring.data ? `${expiring.data.items.length} lots` : expiring.error ? '—' : '…'}
        href="/app/inventory"
        link="See stock"
        bad={Boolean(expiring.data?.items.length)}
      />
    </>
  );
}

export default function Today() {
  const { org, me } = useSession();
  if (!org) return null;
  const admin = org.role === 'admin';
  const date = new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Seoul',
  }).format(new Date());
  return (
    <div className="stack">
      <div className="page-head">
        <div>
          <h1>{admin ? 'Today' : `Hi, ${me?.name.split(' ')[0] ?? ''}`}</h1>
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
