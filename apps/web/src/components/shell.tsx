'use client';

import { BackButton, useBackTracker, useGoBack } from './back-button';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  type Actor,
  opensInStoreApp,
  orgTypeLabel,
  storeAppLink,
  useSession,
} from '../lib/session';
import { withBase } from '../lib/base-path';
import { Avatar, Icon, Loading } from './ui';
import { tabLabel, t } from '../lib/i18n';
import { useApi } from '../lib/use-api';
import { Toaster } from './toaster';

/** Decided 2026-11-29: unread notices, across organizations, counted on the bell. */
function Bell({ size }: { size?: number }) {
  const { data } = useApi<{ items: unknown[] }>('/notifications?unread=true', 60_000);
  const n = data?.items.length ?? 0;
  return (
    <span className="bell-wrap">
      <Icon name="bell" size={size} />
      {n ? (
        <span className="bell-count" data-testid="bell-count">
          {n > 99 ? '99+' : n}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Decided 2026-12-04: the bell opens Notifications; tapped again there, it closes them and goes
 * back to the page before.
 */
function BellButton({ open, side = false }: { open: boolean; side?: boolean }) {
  const goBack = useGoBack();
  const label = open ? t('Close notifications') : t('Notifications');
  return (
    <Link
      href="/app/notifications"
      prefetch={false}
      aria-label={side ? undefined : label}
      title={label}
      aria-current={open ? 'page' : undefined}
      className={side ? (open ? 'on' : '') : open ? 'btn ghost bell-btn on' : 'btn ghost bell-btn'}
      data-testid="bell"
      onClick={(e) => {
        if (!open) return;
        e.preventDefault();
        goBack();
      }}
    >
      <Bell />
      {side ? t('Notifications') : null}
    </Link>
  );
}

interface Item {
  href: string;
  label: string;
  icon: string;
}

/** Menus follow what each role may use (spec section 2); the server still checks every call. */
export function navFor(actor: Actor | null, provider = true): Item[] {
  if (actor === 'org_admin')
    return [
      // Decided 2026-11-30: Today first for every admin; the app opens on it.
      { href: '/app', label: 'Today', icon: 'home' },
      { href: '/app/orders', label: 'Orders', icon: 'orders' },
      { href: '/app/deliveries', label: 'Deliveries', icon: 'deliveries' },
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      // Decided 2026-12-03: ingredient orders have their own page, first in More on phones.
      { href: '/app/ingredient-orders', label: 'Ingredient orders', icon: 'ingredients' },
      // Decided 2026-11-30: worked hours and advances; first in More on phones.
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      { href: '/app/output', label: 'Output', icon: 'output' },
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      { href: '/app/products', label: 'Products', icon: 'products' },
      // Decided 2026-11-30: recipes for products, and cooking from them.
      { href: '/app/recipes', label: 'Recipes', icon: 'recipe' },
      { href: '/app/ingredients', label: 'Ingredients', icon: 'ingredients' },
      { href: '/app/people', label: 'People and teams', icon: 'people' },
      { href: '/app/finance', label: 'Finance', icon: 'money' },
      { href: '/app/bot', label: 'Bot', icon: 'bot' },
      // Decided 2026-12-10 (owner, ORG-1, SET-1): Settings is the gear on More and the sidebar.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
      { href: '/wall', label: 'Wall screen', icon: 'wall' },
    ];
  if (actor === 'employee')
    return [
      { href: '/app', label: 'Home', icon: 'home' },
      // A contractor's employees see no orders (decided 2026-11-29).
      ...(provider ? [{ href: '/app/orders', label: 'Orders', icon: 'orders' }] : []),
      // Decided 2026-12-06: a store's employees get no bakery production (output, recipes,
      // ingredients); the server refuses those too.
      ...(provider ? [{ href: '/app/output', label: 'Output', icon: 'output' }] : []),
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      // Decided 2026-11-28: their own output, day by day.
      ...(provider ? [{ href: '/app/output-history', label: 'Output history', icon: 'list' }] : []),
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      // Decided 2026-12-03: the ingredients they asked for, apart from tasks.
      ...(provider
        ? [
            { href: '/app/ingredient-orders', label: 'Ingredient orders', icon: 'ingredients' },
            { href: '/app/recipes', label: 'Recipes', icon: 'recipe' },
            { href: '/app/ingredients', label: 'Ingredients', icon: 'ingredients' },
          ]
        : []),
      // Decided 2026-12-10 (owner, SET-1): Settings is the gear on More and the sidebar.
      // Decided 2026-12-11 (owner): employees open Organization management to join or leave.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
    ];
  if (actor === 'contractor_admin')
    return [
      // Decided 2026-11-30: Today first, as for a bakery admin; the app opens on it.
      { href: '/app', label: 'Today', icon: 'home' },
      { href: '/app/orders', label: 'Orders', icon: 'orders' },
      { href: '/app/orders/new', label: 'New order', icon: 'products' },
      { href: '/app/deliveries', label: 'Deliveries', icon: 'deliveries' },
      // Decided 2026-11-29: contractors run their own staff. Decided 2026-12-06: a store gets no
      // bakery production (ingredient orders, output, products, recipes, ingredients); its stock,
      // distributors and expenses are in the store app (store.haydar.store).
      { href: '/app/shifts', label: 'Shifts', icon: 'shifts' },
      { href: '/app/hours', label: 'Work hours', icon: 'clock' },
      { href: '/app/tasks', label: 'Tasks', icon: 'tasks' },
      { href: '/app/people', label: 'People and teams', icon: 'people' },
      { href: '/app/finance', label: 'Finance', icon: 'money' },
      // Decided 2026-12-10 (owner, ORG-1, SET-1): Settings is the gear on More and the sidebar.
      { href: '/app/organization', label: 'Organization management', icon: 'settings' },
    ];
  return [];
}

/** The logo, "HAYDAR SYSTEMS" and the organization's name; a click goes home from anywhere. */
export function Brand({ sub, className = 'brand' }: { sub?: string; className?: string }) {
  return (
    <Link href="/app" className={className} aria-label={t('Home')}>
      <img src={withBase('/logo.png')} alt="" />
      <span className="brand-text">
        <span className="brand-system">HAYDAR SYSTEMS</span>
        {sub ? <span className="brand-org">{sub}</span> : null}
      </span>
    </Link>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const s = useSession();
  const router = useRouter();
  const path = usePathname();
  useBackTracker();

  useEffect(() => {
    if (!s.ready) return;
    if (!s.me) router.replace('/');
    else if (!s.membership) router.replace('/start');
  }, [s.ready, s.me, s.membership, router]);

  // Decided 2026-11-29: a link with ?org= (a Telegram notice) opens in that organization.
  const { ready, me, chooseOrg } = s;
  const currentOrg = s.membership?.organization.id;
  useEffect(() => {
    if (!ready || !me) return;
    const url = new URL(window.location.href);
    const wanted = url.searchParams.get('org');
    if (!wanted) return;
    const member = me.memberships.some(
      (m) =>
        m.status === 'active' &&
        m.organization.id === wanted &&
        !opensInStoreApp(m.organization.type, me.memberships),
    );
    if (member && wanted !== currentOrg) chooseOrg(wanted);
    url.searchParams.delete('org');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  }, [ready, me, currentOrg, chooseOrg]);

  // A page this role cannot use (for example after being made an employee) goes back home.
  useEffect(() => {
    if (!s.ready || !s.membership) return;
    if (new URLSearchParams(window.location.search).get('org')) return;
    const allowed = [
      ...navFor(s.actor, s.provider).map((i) => i.href),
      '/app/notifications',
      '/app/more',
      '/app/settings',
    ];
    const ok = allowed.some((h) => (h === '/app' ? path === '/app' : path.startsWith(h)));
    if (!ok) router.replace('/app');
  }, [s.ready, s.membership, s.actor, path, router]);

  if (!s.ready || !s.me || !s.membership) return <Loading />;
  const items = navFor(s.actor, s.provider);
  // The longest matching item is the one shown as open (New order, not also Orders).
  const best = items
    .map((i) => i.href)
    .filter((h) => (h === '/app' ? path === '/app' : path === h || path.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const isOn = (href: string) => href === best;
  const tabs = [...items.slice(0, 4), { href: '/app/more', label: 'More', icon: 'more' }];
  const orgName = s.membership.organization.name;

  return (
    <div className="shell">
      <nav className="side" aria-label={t('Main')}>
        <div className="brand-row side-brand">
          <Brand sub={orgName} />
          <OrgSwitch />
        </div>
        {items.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            prefetch={false}
            className={isOn(i.href) ? 'on' : ''}
            aria-current={isOn(i.href) ? 'page' : undefined}
          >
            <Icon name={i.icon} />
            {t(i.label)}
          </Link>
        ))}
        <span className="grow" />
        <Link
          href="/app/settings"
          prefetch={false}
          className={path === '/app/settings' ? 'on' : ''}
        >
          <Avatar name={s.me.name} url={s.me.avatarUrl} size={28} />
          {/* The name this organization gave you, else your account name (2026-11-29). */}
          {s.membership.displayName || s.me.name}
        </Link>
        <BellButton open={path === '/app/notifications'} side />
        {/* Decided 2026-12-10 (owner, SET-4): Sign out is in Settings → Account (the name above). */}
      </nav>
      <header className="topbar">
        <BackButton className="back-top" />
        <div className="brand-row">
          <Brand sub={orgName} className="brand-top" />
          <OrgSwitch />
        </div>
        <BellButton open={path === '/app/notifications'} />
      </header>
      {/* Decided 2026-12-07: each organization gets a fresh page, so nothing typed, opened or
          loaded in the old one stays on screen after a switch. */}
      <main className="main" key={s.orgId ?? ''}>
        {!s.me.email || !s.me.hasPassword ? (
          <p className="alert" style={{ marginBottom: 16 }}>
            {t('Add an email and password in Settings → Account so you can sign in again later.')}{' '}
            <Link href="/app/settings">{t('Account')}</Link>
          </p>
        ) : null}
        {children}
      </main>
      <Toaster />
      <nav className="tabbar" aria-label={t('Main')}>
        {tabs.map((i) => (
          <Link
            key={i.href}
            href={i.href}
            prefetch={false}
            className={isOn(i.href) ? 'on' : ''}
            aria-current={isOn(i.href) ? 'page' : undefined}
          >
            <Icon name={i.icon} size={22} />
            <span className="tab-label">{tabLabel(i.label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}

/**
 * Decided 2026-11-29: a small ▾ beside the organization's name on every page; it lists the
 * organizations the person belongs to and switches with one tap. Hidden with only one.
 */
function OrgSwitch() {
  const s = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (
        e instanceof KeyboardEvent ? e.key === 'Escape' : !box.current?.contains(e.target as Node)
      )
        setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const active = s.me?.memberships.filter((m) => m.status === 'active') ?? [];
  if (active.length < 2) return null;
  return (
    <span className="org-pick" ref={box}>
      <button
        type="button"
        className={open ? 'org-pick-btn on' : 'org-pick-btn'}
        aria-label={t('Switch organization')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Icon name="chevron" size={18} />
      </button>
      {open ? (
        <span className="org-pick-list" role="menu" aria-label={t('Switch organization')}>
          {active.map((m) => {
            const here = m.organization.id === s.orgId;
            return (
              <button
                key={m.organization.id}
                type="button"
                role="menuitemradio"
                aria-checked={here}
                className={here ? 'here' : ''}
                onClick={() => {
                  setOpen(false);
                  if (here) return;
                  if (opensInStoreApp(m.organization.type, s.me?.memberships)) {
                    window.location.href = storeAppLink(m.organization.id);
                    return;
                  }
                  s.chooseOrg(m.organization.id);
                  router.push('/app');
                }}
              >
                <span className="org-pick-name">
                  <b>{m.organization.name}</b>
                  <span className="muted small">
                    {t(m.role === 'admin' ? 'Admin' : 'Employee')} ·{' '}
                    {t(orgTypeLabel(m.organization.type))}
                  </span>
                </span>
                {here ? <Icon name="check" size={18} /> : null}
              </button>
            );
          })}
        </span>
      ) : null}
    </span>
  );
}
