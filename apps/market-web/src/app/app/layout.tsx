'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect } from 'react';
import { BAKERY_APP_URL, TYPE_LABEL, useSession } from '../../lib/session';

const STORE_NAV: [string, string][] = [
  ['/app', 'Home'],
  ['/app/suppliers', 'Suppliers'],
  ['/app/order', 'Place an order'],
  ['/app/orders', 'Orders'],
  ['/app/inventory', 'Inventory'],
  ['/app/products', 'My products'],
];
const DIST_NAV: [string, string][] = [
  ['/app', 'Home'],
  ['/app/products', 'Products'],
  ['/app/tiers', 'Price tiers'],
  ['/app/customers', 'Stores'],
  ['/app/orders', 'Orders'],
  ['/app/inventory', 'Warehouse stock'],
];
const SHARED_NAV: [string, string][] = [
  ['/app/manuals', 'Operation manuals'],
  ['/app/expenses', 'Expenses'],
  ['/app/staff', 'Staff'],
  ['/app/ai-keys', 'AI assistant keys'],
  ['/app/settings', 'Settings'],
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready, org, orgs, chooseOrg, signOut } = useSession();
  const path = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (ready && !me) router.replace('/login');
  }, [ready, me, router]);

  if (!ready || !me) return <div className="empty">Loading…</div>;

  if (!org)
    return (
      <div className="auth">
        <div className="card stack">
          <h2>No store or distributor yet</h2>
          <p className="muted">
            Your account has no store or distributor. Create one, or open your bakery in the Bakery
            app.
          </p>
          <div className="row">
            <Link className="btn" href="/signup">
              Create one
            </Link>
            {orgs.some((m) => m.organization.type === 'provider') ? (
              <a className="btn ghost" href={BAKERY_APP_URL}>
                Open the Bakery app
              </a>
            ) : null}
          </div>
        </div>
      </div>
    );

  const nav = [...(org.organization.type === 'distributor' ? DIST_NAV : STORE_NAV), ...SHARED_NAV];

  function switchTo(id: string) {
    const m = orgs.find((x) => x.organization.id === id);
    if (!m) return;
    // Decided 2026-12-04: bakeries open in the Bakery app until the two apps merge.
    if (m.organization.type === 'provider') {
      window.location.href = BAKERY_APP_URL;
      return;
    }
    chooseOrg(id);
    router.push('/app');
  }

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/app" className="brand">
          Haydar <span>Store</span>
        </Link>
        <label style={{ color: '#dfe9e3' }}>
          <span className="small" style={{ opacity: 0.7 }}>
            Working in
          </span>
          <select value={org.organization.id} onChange={(e) => switchTo(e.target.value)}>
            {orgs.map((m) => (
              <option key={m.organization.id} value={m.organization.id}>
                {m.organization.name} · {TYPE_LABEL[m.organization.type]}
                {m.organization.type === 'provider' ? ' (Bakery app)' : ''}
              </option>
            ))}
          </select>
        </label>
        <nav className="nav">
          {nav.map(([href, label], i) => (
            <span key={href} style={{ display: 'contents' }}>
              {i === nav.length - SHARED_NAV.length ? <div className="group">Workplace</div> : null}
              <Link href={href} className={path === href ? 'on' : ''}>
                {label}
              </Link>
            </span>
          ))}
        </nav>
        <div className="foot">
          <span>{me.name}</span>
          <Link href="/signup">+ Add a store or distributor</Link>
          <button
            className="link"
            onClick={async () => {
              await signOut();
              router.replace('/');
            }}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="content" key={org.organization.id}>
        {children}
      </main>
    </div>
  );
}
