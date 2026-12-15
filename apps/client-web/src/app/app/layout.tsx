'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, Suspense, useEffect } from 'react';
import { AppBar } from '../../components/app-bar';
import { Icon, type IconName } from '../../components/icons';
import { InstallBanner } from '../../components/install';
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

export default function AppLayout({ children }: { children: ReactNode }) {
  const { me, ready } = useSession();
  const router = useRouter();
  const path = usePathname();
  const unread = useUnread(path);

  useEffect(() => {
    if (ready && !me) router.replace(`/signin?next=${encodeURIComponent(path)}`);
  }, [ready, me, path, router]);

  if (!ready || !me) return <div className="empty">{t('Loading…')}</div>;
  const on = (href: string) => tabSelected(path, href);
  const bar = showAppBar(path);
  return (
    <div className="client-shell">
      <main className="client">
        {/* The five tabs, the store chat and the basket share one bar (2026-12-15). */}
        {bar ? (
          <Suspense fallback={null}>
            <AppBar path={path} backHref={barBack(path)} />
          </Suspense>
        ) : null}
        {TABS.some((tab) => tab.href === path) ? <InstallBanner /> : null}
        {children}
      </main>
      <nav className="tabbar client-tabs" aria-label={t('Main')}>
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            className={`tab${on(tab.href) ? ' on' : ''}${tab.icon === 'scan' ? ' scan' : ''}`}
            aria-current={on(tab.href) ? 'page' : undefined}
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
        ))}
      </nav>
    </div>
  );
}
