'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo } from 'react';
import { Icon } from '../../components/icons';
import { BackButton, BellButton, Brand, OrgSwitch, useBackTracker } from '../../components/top-bar';
import { allowedPaths, isUnder, navFor } from '../../lib/nav';
import { BAKERY_APP_URL, bakeryAppLink, rememberLastOrg, useSession } from '../../lib/session';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready, org, orgs, signOut } = useSession();
  const path = usePathname();
  const router = useRouter();
  const type = org?.organization.type;
  const role = org?.role;
  const nav = useMemo(() => (type && role ? navFor(type, role) : null), [type, role]);
  useBackTracker();

  useEffect(() => {
    if (ready && !me) router.replace('/login');
  }, [ready, me, router]);

  // A page this role cannot use (for example after being made an employee) goes back to Today.
  useEffect(() => {
    if (!nav) return;
    // Notifications are open to everyone (the bell).
    const allowed = [...allowedPaths(nav), '/app/notifications'];
    if (!allowed.some((h) => isUnder(path, h))) router.replace('/app');
  }, [nav, path, router]);

  // Decided 2026-12-06 (owner): a bakery opens in the Bakery app at that bakery. It is saved as
  // the last organization first, so the Bakery app opens it even if the address loses ?org=.
  const toBakery = org?.organization.type === 'provider' ? org.organization.id : null;
  useEffect(() => {
    if (!toBakery) return;
    void rememberLastOrg(toBakery).finally(() => window.location.replace(bakeryAppLink(toBakery)));
  }, [toBakery]);

  if (!ready || !me || toBakery) return <div className="empty">Loading…</div>;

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

  const n = nav ?? navFor(org.organization.type, org.role);
  // The longest matching item is the one shown as open.
  const best = [...n.tabs, ...n.groups.flatMap((g) => g.items)]
    .map((i) => i.href)
    .filter((h) => isUnder(path, h))
    .sort((a, b) => b.length - a.length)[0];
  const inMore = !n.tabs.some((t) => t.href === best && t.href !== '/app/more');

  return (
    <div className="shell">
      <aside className="side" aria-label="Main">
        <div className="brand-row side-brand">
          <Brand sub={org.organization.name} />
          <OrgSwitch />
        </div>
        <nav className="nav">
          {n.tabs
            .filter((t) => t.href !== '/app/more')
            .map((t) => (
              <Link key={t.href} href={t.href} className={best === t.href ? 'on' : ''}>
                <Icon name={t.icon} />
                {t.label}
              </Link>
            ))}
          {n.groups.map((g) => (
            <div key={g.name} className="nav-group">
              <div className="group">{g.name}</div>
              {g.items.map((i) =>
                i.later ? (
                  <span key={i.href} className="later">
                    <Icon name={i.icon} />
                    {i.label}
                    <span className="pill grey">Later</span>
                  </span>
                ) : (
                  <Link key={i.href} href={i.href} className={best === i.href ? 'on' : ''}>
                    <Icon name={i.icon} />
                    {i.label}
                  </Link>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="foot">
          <BellButton side />
          <span className="muted">{me.name}</span>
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
      <div className="main-col">
        <header className="top">
          <BackButton />
          <div className="brand-row">
            <Brand sub={org.organization.name} className="brand-top" />
            <OrgSwitch />
          </div>
          <BellButton />
        </header>
        <main className="content" key={org.organization.id}>
          {children}
        </main>
      </div>
      <nav className="tabbar" aria-label="Main">
        {n.tabs.map((t) => {
          const on = t.href === '/app/more' ? inMore && best !== undefined : best === t.href;
          return (
            <Link
              key={t.href}
              href={t.href}
              className={`tab${on ? ' on' : ''}${t.icon === 'scan' ? ' scan' : ''}`}
              aria-current={on ? 'page' : undefined}
            >
              {t.icon === 'scan' ? (
                <span className="fab">
                  <Icon name="scan" size={26} />
                </span>
              ) : (
                <Icon name={t.icon} size={24} />
              )}
              {t.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
