'use client';
import Link from 'next/link';
import { Announcements } from '../../components/announcements';
import { PageHead } from '../../components/ui';
import { get } from '../../lib/api';
import { seoulDate, shortDate, won } from '../../lib/format';
import { TYPE_LABEL, useSession } from '../../lib/session';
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
interface Orders {
  items: {
    id: string;
    contractor: { name: string };
    provider: { name: string };
    lines: unknown[];
    status: string;
  }[];
}
interface Subscription {
  plan: { name: string; priceMonthly: number };
  status: string;
}

export default function Home() {
  const { org } = useSession();
  const seller = org?.organization.type === 'distributor';
  const from = seoulDate();
  const to = seoulDate(7);
  const expiring = useLoad(() => get<Expiring>('/market/stock/expiring?days=7'));
  const orders = useLoad(() => get<Orders>(`/orders?from=${from}&to=${to}`));
  const sub = useLoad(() => get<Subscription>('/market/subscription'));

  return (
    <div className="stack">
      <PageHead
        title={org?.organization.name ?? ''}
        sub={`${TYPE_LABEL[org?.organization.type ?? 'contractor']} · ${sub.data ? `${sub.data.plan.name} plan` : ''}`}
        actions={
          seller ? (
            <Link className="btn" href="/app/products">
              Add a product
            </Link>
          ) : (
            <Link className="btn" href="/app/order">
              Place an order
            </Link>
          )
        }
      />
      <Announcements />
      <div className="grid3">
        <div className="card">
          <div className="muted small">Orders in the next 7 days</div>
          <div className="stat">
            {orders.data ? orders.data.items.filter((o) => o.status === 'placed').length : '…'}
          </div>
          <Link href="/app/orders">See orders</Link>
        </div>
        <div className="card">
          <div className="muted small">Lots expiring within 7 days</div>
          <div
            className="stat"
            style={{ color: expiring.data?.items.length ? 'var(--saffron)' : undefined }}
          >
            {expiring.data ? expiring.data.items.length : expiring.error ? '—' : '…'}
          </div>
          <Link href="/app/inventory">Open inventory</Link>
        </div>
        <div className="card">
          <div className="muted small">Plan</div>
          <div className="stat">{sub.data ? won(sub.data.plan.priceMonthly) : '…'}</div>
          <span className="muted small">
            {sub.data ? `${sub.data.plan.name} · ${sub.data.status}` : ''}
          </span>
        </div>
      </div>
      {expiring.data?.items.length ? (
        <div className="card">
          <h3>Expiring soon</h3>
          <table>
            <tbody>
              {expiring.data.items.slice(0, 8).map((l) => (
                <tr key={l.lotId}>
                  <td>{l.product.name}</td>
                  <td className="num">{l.quantity}</td>
                  <td>
                    <span className={`pill ${l.expired ? 'bad' : 'warn'}`}>
                      {l.expired ? 'Expired' : 'Expires'} {shortDate(l.expiresOn)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {orders.data?.items.length ? (
        <div className="card">
          <h3>Coming orders</h3>
          <table>
            <tbody>
              {orders.data.items.slice(0, 8).map((o) => (
                <tr key={o.id}>
                  <td>{seller ? o.contractor.name : o.provider.name}</td>
                  <td className="num">{o.lines.length} items</td>
                  <td>{o.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
