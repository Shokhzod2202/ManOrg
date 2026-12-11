'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { OrgSearch, PendingRequests, type MyOrg } from '../../components/join-org';
import { get } from '../../lib/api';
import { useLoad } from '../../lib/use-load';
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

  // Decided 2026-12-11 (owner): without an organization, Settings and More still open, and the
  // home page shows the requests waiting for approval, with Join and Create.
  if (!org) return <NoOrg path={path}>{children}</NoOrg>;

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

/**
 * Decided 2026-12-11 (owner): a person whose join request waits sees it here, can cancel it,
 * join another or create one, and set up their account. The session is checked every 20
 * seconds, so the organization opens by itself once an admin approves.
 */
function NoOrg({ path, children }: { path: string; children: ReactNode }) {
  const { me, orgs, reloadMe, signOut } = useSession();
  const [tick, setTick] = useState(0);
  const mine = useLoad(() => get<{ items: MyOrg[] }>('/me/organizations', { org: null }), [tick]);
  useEffect(() => {
    const id = setInterval(() => {
      void reloadMe();
      setTick((n) => n + 1);
    }, 20_000);
    return () => clearInterval(id);
  }, [reloadMe]);
  const pending = (mine.data?.items ?? []).filter((m) => m.status === 'pending');
  const deleted = (mine.data?.items ?? []).filter(
    (m) => m.status === 'active' && m.organization.deletedAt,
  );
  const settings = isUnder(path, '/app/settings');
  const more = isUnder(path, '/app/more');
  const links: [string, string, boolean][] = [
    ['/app', t('Home'), !settings && !more],
    ['/app/more', t('More'), more],
    ['/app/settings', t('Settings'), settings],
  ];
  let body: ReactNode;
  if (settings) body = children;
  else if (more)
    body = (
      <div className="stack">
        <h1>{t('More')}</h1>
        <div className="list">
          <Link className="list-row" href="/app/settings">
            <span className="ico">
              <Icon name="gear" />
            </span>
            <span className="grow">
              <b>{t('Settings')}</b>
            </span>
          </Link>
          <Link className="list-row" href="/app">
            <span className="ico">
              <Icon name="search" />
            </span>
            <span className="grow">
              <b>{t('Join an organization')}</b>
            </span>
          </Link>
          <Link className="list-row" href="/signup">
            <span className="ico">
              <Icon name="plus" />
            </span>
            <span className="grow">
              <b>{t('Create an organization')}</b>
            </span>
          </Link>
          <button className="list-row ghost" onClick={() => void signOut()}>
            <span className="grow">
              <b>{t('Sign out')}</b>
            </span>
          </button>
        </div>
      </div>
    );
  else
    body = (
      <div className="stack" data-testid="no-org">
        <h1>{t('Hello, {name}', { name: me?.name ?? '' })}</h1>
        {pending.length ? (
          <section className="card stack">
            <h2>{t('Waiting for approval')}</h2>
            <p className="muted small">
              {t(
                'You can use the app as soon as an admin approves. Meanwhile you can set up your account in Settings.',
              )}
            </p>
            <PendingRequests
              items={pending}
              onChange={() => {
                setTick((n) => n + 1);
                void reloadMe();
              }}
            />
          </section>
        ) : (
          <p className="muted">
            {t('Your account has no store or distributor yet. Join one, or create your own.')}
          </p>
        )}
        {deleted.length ? (
          <p className="notice">
            {t(
              '{name} was deleted. Restore it in Organization management after you open another organization, or ask Haydar.Store support.',
              {
                name: deleted.map((d) => d.organization.name).join(', '),
              },
            )}
          </p>
        ) : null}
        <section className="card stack">
          <h2>{t('Join an organization')}</h2>
          <OrgSearch
            onSent={() => {
              setTick((n) => n + 1);
            }}
          />
        </section>
        <div className="row">
          <Link className="btn ghost" href="/signup">
            {t('Create an organization')}
          </Link>
          {orgs.some((m) => m.organization.type === 'provider') ? (
            <a className="btn ghost" href={BAKERY_APP_URL}>
              {t('Open the Bakery app')}
            </a>
          ) : null}
        </div>
      </div>
    );
  return (
    <div className="noorg">
      <header className="noorg-top">
        <Brand />
        <nav className="noorg-links" aria-label={t('Main')}>
          {links.map(([href, label, on]) => (
            <Link key={href} href={href} className={on ? 'on' : ''}>
              {label}
            </Link>
          ))}
        </nav>
      </header>
      {body}
    </div>
  );
}
