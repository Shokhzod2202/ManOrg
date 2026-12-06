'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Icon } from '../../components/icons';
import { allowedPaths, isUnder, navFor } from '../../lib/nav';
import { BAKERY_APP_URL, TYPE_LABEL, useSession } from '../../lib/session';

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready, org, orgs, chooseOrg, signOut } = useSession();
  const path = usePathname();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);
  const type = org?.organization.type;
  const role = org?.role;
  const nav = useMemo(() => (type && role ? navFor(type, role) : null), [type, role]);

  useEffect(() => {
    if (ready && !me) router.replace('/login');
  }, [ready, me, router]);

  // A page this role cannot use (for example after being made an employee) goes back to Today.
  useEffect(() => {
    if (!nav) return;
    if (!allowedPaths(nav).some((h) => isUnder(path, h))) router.replace('/app');
  }, [nav, path, router]);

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

  function switchTo(id: string) {
    setSwitching(false);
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
          <Link href="/app" className="logo" aria-label="Today">
            H
          </Link>
          <div className="who">
            <span className="eyebrow">HAYDAR SYSTEMS</span>
            <b>{org.organization.name}</b>
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Switch organization"
            aria-expanded={switching}
            onClick={() => setSwitching(!switching)}
          >
            <Icon name="down" />
          </button>
        </header>
        {switching ? (
          <div className="sheet-wrap" onClick={() => setSwitching(false)}>
            <div
              className="sheet"
              role="dialog"
              aria-label="Your organizations"
              onClick={(e) => e.stopPropagation()}
            >
              <h2>Your organizations</h2>
              {orgs.map((m) => (
                <button
                  key={m.organization.id}
                  type="button"
                  className="sheet-row"
                  onClick={() => switchTo(m.organization.id)}
                >
                  <span className="ico">
                    <Icon
                      name={
                        m.organization.type === 'distributor'
                          ? 'truck'
                          : m.organization.type === 'provider'
                            ? 'orders'
                            : 'store'
                      }
                    />
                  </span>
                  <span className="grow">
                    <b>{m.organization.name}</b>
                    <span className="muted small">
                      {TYPE_LABEL[m.organization.type]} ·{' '}
                      {m.role === 'admin' ? 'Admin' : 'Employee'}
                      {m.organization.type === 'provider' ? ' · opens the Bakery app' : ''}
                    </span>
                  </span>
                  {m.organization.id === org.organization.id ? <Icon name="check" /> : null}
                </button>
              ))}
              <Link className="btn ghost" href="/signup" onClick={() => setSwitching(false)}>
                <Icon name="plus" /> Add a store or distributor
              </Link>
            </div>
          </div>
        ) : null}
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
