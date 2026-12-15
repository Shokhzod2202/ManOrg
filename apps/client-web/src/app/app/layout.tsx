'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, Suspense, useEffect } from 'react';
import { AppBar } from '../../components/app-bar';
import { Icon, type IconName } from '../../components/icons';
import { GuestLocked, SignInSheet } from '../../components/guest';
import { InstallBanner } from '../../components/install';
import { askToSignIn, lockedForGuest } from '../../lib/guest';
import { t, tabLabel } from '../../lib/i18n';
import { mark } from '../../lib/mark';
import { useSession } from '../../lib/session';
import { barBack, showAppBar, tabSelected } from '../../lib/tabs';
import { useUnread } from '../../lib/unread';

/** MANUAL C3: the bottom tabs. Scan sits in the middle, big, as in the store app. */
const TABS: { href: string; label: string; icon: IconName }[] = [
  { href: '/app/stores', label: mark('Stores'), icon: 'store' },
  { href: '/app/coupons', label: mark('Coupons'), icon: 'tag' },
  { href: '/app/scan', label: mark('Scan'), icon: 'scan' },
  { href: '/app/purchases', label: mark('Transfers'), icon: 'receipt' },
  { href: '/app/settings', label: mark('Settings'), icon: 'gear' },
];

/**
 * Decided 2026-12-15 (owner, guest mode): signed out, the app still opens. Tabs that need an
 * account are greyed out and ask to sign in; an account that is not a client account (a store or
 * bakery account) still goes to the sign-in page, which says so.
 */

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready, guest, notClient } = useSession();
  const router = useRouter();
  const path = usePathname();
  const unread = useUnread(path);

  useEffect(() => {
    if (ready && notClient) router.replace(`/signin?next=${encodeURIComponent(path)}`);
  }, [ready, notClient, path, router]);

  if (!ready || (!me && !guest)) return <div className="empty">{t('Loading…')}</div>;
  const on = (href: string) => tabSelected(path, href);
  const bar = showAppBar(path);
  return (
    <div className="client-shell">
      <main className="client">
        {/* The five tabs, a store, its chat, the basket and a receipt share one bar (2026-12-15). */}
        {bar ? (
          <Suspense fallback={null}>
            <AppBar path={path} backHref={barBack(path)} />
          </Suspense>
        ) : null}
        {TABS.some((tab) => tab.href === path) ? <InstallBanner /> : null}
        {guest && lockedForGuest(path) ? <GuestLocked /> : children}
      </main>
      {guest ? <SignInSheet /> : null}
      <nav className="tabbar client-tabs" aria-label={t('Main')}>
        {TABS.map((tab) => {
          const locked = guest && lockedForGuest(tab.href);
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`tab${on(tab.href) ? ' on' : ''}${tab.icon === 'scan' ? ' scan' : ''}${locked ? ' locked' : ''}`}
              aria-current={on(tab.href) ? 'page' : undefined}
              aria-haspopup={locked ? 'dialog' : undefined}
              onClick={
                locked
                  ? (e) => {
                      e.preventDefault();
                      askToSignIn();
                    }
                  : undefined
              }
              data-testid={`tab-${tab.href.split('/').pop()}`}
            >
              {tab.icon === 'scan' ? (
                <span className="fab">
                  <Icon name="scan" size={24} />
                </span>
              ) : (
                <span className="tab-icon">
                  <Icon name={tab.icon} size={24} />
                  {tab.href === '/app/stores' && unread.total > 0 ? (
                    <span className="tab-dot" data-testid="tab-unread">
                      {unread.total}
                    </span>
                  ) : null}
                </span>
              )}
              <span className="tab-label">{tabLabel(tab.label)}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
