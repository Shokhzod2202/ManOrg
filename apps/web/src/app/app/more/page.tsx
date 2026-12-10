'use client';

import Link from 'next/link';
import { navFor } from '../../../components/shell';
import { Icon, PageHead } from '../../../components/ui';
import { useSession } from '../../../lib/session';
import { t } from '../../../lib/i18n';

/**
 * The phone tab bar shows four places; everything else is here. Decided 2026-12-10 (owner,
 * SET-4): Sign out is in Settings → Account.
 */
export default function MorePage() {
  const s = useSession();
  const items = navFor(s.actor, s.provider).slice(4);
  return (
    <div className="page">
      <PageHead title={t('More')} />
      {/* Decided 2026-12-10 (owner, SET-1): Settings is the gear at the top, under the bell. */}
      <div className="more-top">
        <Link href="/app/settings" className="btn ghost gear-btn" data-testid="settings-gear">
          <Icon name="settings" />
          {t('Settings')}
        </Link>
      </div>
      <div className="card" style={{ padding: 6 }}>
        {[...items, { href: '/app/notifications', label: 'Notifications', icon: 'bell' }].map(
          (i) => (
            <Link
              key={i.href}
              href={i.href}
              className="row"
              style={{
                minHeight: 52,
                padding: '0 12px',
                textDecoration: 'none',
                color: 'var(--ink)',
                borderBottom: '1px solid var(--surface-2)',
              }}
            >
              <Icon name={i.icon} />
              {t(i.label)}
            </Link>
          ),
        )}
      </div>
    </div>
  );
}
