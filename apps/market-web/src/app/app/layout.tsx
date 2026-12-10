'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo } from 'react';
import { Icon } from '../../components/icons';
import { NoticeBanner } from '../../components/notice-banner';
import {
  BackButton,
  BellButton,
  Brand,
  OrgSwitch,
  TruckButton,
  useBackTracker,
} from '../../components/top-bar';
import { allowedPaths, isUnder, navFor } from '../../lib/nav';
import { BAKERY_APP_URL, bakeryAppLink, rememberLastOrg, useSession } from '../../lib/session';
import { tabLabel, t } from '../../lib/i18n';

const TYPED = /^(text|number|search|email|tel|password|url|date|time)$/;

/**
 * Decided 2026-12-08 (owner): while the phone keyboard is open, the tab bar and the order pill
 * hide (`html[data-typing]`), so they do not ride up over the products as the page scrolls.
 */
function useTypingFlag() {
  useEffect(() => {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    const root = document.documentElement;
    const typing = (el: EventTarget | null) =>
      el instanceof HTMLTextAreaElement ||
      el instanceof HTMLSelectElement ||
      (el instanceof HTMLInputElement && TYPED.test(el.type));
    const on = (e: FocusEvent) => {
      if (typing(e.target)) root.dataset.typing = '1';
    };
    const off = (e: FocusEvent) => {
      if (!typing(e.relatedTarget)) delete root.dataset.typing;
    };
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
      delete root.dataset.typing;
    };
  }, []);
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready, org, orgs } = useSession();
  const path = usePathname();
  const router = useRouter();
  const type = org?.organization.type;
  const role = org?.role;
  const nav = useMemo(() => (type && role ? navFor(type, role) : null), [type, role]);
  useBackTracker();
  useTypingFlag();

  useEffect(() => {
    if (ready && !me) router.replace('/login');
  }, [ready, me, router]);

  // A page this role cannot use (for example after being made an employee) goes back to Today.
  useEffect(() => {
    if (!nav) return;
    // Notifications are open to everyone (the bell).
    const allowed = [...allowedPaths(nav), '/app/notifications'];
    if (allowed.some((h) => isUnder(path, h))) return;
    // Decided 2026-12-08 (owner): a store's Orders became Invoices; old links and bookmarks
    // open Invoices instead of Today.
    if (isUnder(path, '/app/orders') && allowed.includes('/app/invoices'))
      router.replace('/app/invoices');
    else router.replace('/app');
  }, [nav, path, router]);

  // Decided 2026-12-06 (owner): a bakery opens in the Bakery app at that bakery. It is saved as
  // the last organization first, so the Bakery app opens it even if the address loses ?org=.
  const toBakery = org?.organization.type === 'provider' ? org.organization.id : null;
  useEffect(() => {
    if (!toBakery) return;
    void rememberLastOrg(toBakery).finally(() => window.location.replace(bakeryAppLink(toBakery)));
  }, [toBakery]);

  if (!ready || !me || toBakery) return <div className="empty">{t('Loading…')}</div>;

  if (!org)
    return (
      <div className="auth">
        <div className="card stack">
          <h2>{t('No store or distributor yet')}</h2>
          <p className="muted">
            {t(
              'Your account has no store or distributor. Create one, or open your bakery in the Bakery app.',
            )}
          </p>
          <div className="row">
            <Link className="btn" href="/signup">
              {t('Create one')}
            </Link>
            {orgs.some((m) => m.organization.type === 'provider') ? (
              <a className="btn ghost" href={BAKERY_APP_URL}>
                {t('Open the Bakery app')}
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
      {/* Decided 2026-12-11 (owner): fresh notices drop down from the top. */}
      <NoticeBanner />
      <aside className="side" aria-label={t('Main')}>
        <div className="brand-row side-brand">
          <Brand sub={org.organization.name} />
          <OrgSwitch />
        </div>
        <nav className="nav">
          {n.tabs
            .filter((tab) => tab.href !== '/app/more')
            .map((tab) => (
              <Link key={tab.href} href={tab.href} className={best === tab.href ? 'on' : ''}>
                <Icon name={tab.icon} />
                {t(tab.label)}
              </Link>
            ))}
          {n.groups.map((g) => (
            <div key={g.name} className="nav-group">
              <div className="group">{t(g.name)}</div>
              {g.items.map((i) =>
                i.later ? (
                  <span key={i.href} className="later">
                    <Icon name={i.icon} />
                    {t(i.label)}
                    <span className="pill grey">{t('Later')}</span>
                  </span>
                ) : (
                  <Link key={i.href} href={i.href} className={best === i.href ? 'on' : ''}>
                    <Icon name={i.icon} />
                    {t(i.label)}
                  </Link>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="foot">
          <BellButton side />
          {/* Decided 2026-12-10 (owner, SET-1, SET-4): Settings here; Sign out is inside it. */}
          <Link
            href="/app/settings"
            className={`side-settings${best === undefined && isUnder(path, '/app/settings') ? ' on' : ''}`}
            data-testid="side-settings"
          >
            <Icon name="gear" />
            <span className="grow">{me.name}</span>
          </Link>
        </div>
      </aside>
      <div className="main-col">
        <header className="top">
          <BackButton />
          <div className="brand-row">
            <Brand sub={org.organization.name} className="brand-top" />
            <OrgSwitch />
          </div>
          {allowedPaths(n).includes('/app/truck') ? <TruckButton /> : null}
          <BellButton />
        </header>
        <main className="content" key={org.organization.id}>
          {children}
        </main>
      </div>
      <nav className="tabbar" aria-label={t('Main')}>
        {n.tabs.map((tab) => {
          const on = tab.href === '/app/more' ? inMore && best !== undefined : best === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`tab${on ? ' on' : ''}${tab.icon === 'scan' ? ' scan' : ''}`}
              aria-current={on ? 'page' : undefined}
            >
              {tab.icon === 'scan' ? (
                <span className="fab">
                  <Icon name="scan" size={24} />
                </span>
              ) : (
                <Icon name={tab.icon} size={24} />
              )}
              <span className="tab-label">{tabLabel(tab.label)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
