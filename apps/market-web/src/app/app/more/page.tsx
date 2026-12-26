'use client';
import Link from 'next/link';
import { Icon } from '../../../components/icons';
import { navFor } from '../../../lib/nav';
import { isManager, useSession } from '../../../lib/session';
import { t } from '../../../lib/i18n';

/**
 * Everything that is not a tab, grouped by job (decided 2026-12-06, store plan). Decided
 * 2026-12-10 (owner, SET-4): Sign out is in Settings → Account, not here.
 */
export default function More() {
  const { org } = useSession();
  if (!org) return null;
  const nav = navFor(org.organization.type, org.role, isManager(org));
  return (
    <div className="stack">
      <h1 className="sr-only">{t('More')}</h1>
      {/* Decided 2026-12-10 (owner, SET-1): Settings is the gear at the top, under the bell. */}
      <div className="more-top">
        <Link href="/app/settings" className="gear-btn" data-testid="settings-gear">
          <Icon name="gear" />
          <span>{t('Settings')}</span>
        </Link>
      </div>
      {nav.groups.map((g) => (
        <section key={g.name} className="stack" style={{ gap: 10 }}>
          <h2 className="group-name">{t(g.name)}</h2>
          <div className="list">
            {g.items.map((i) =>
              i.later ? (
                <div key={i.href} className="list-row later" aria-disabled="true">
                  <span className="ico">
                    <Icon name={i.icon} />
                  </span>
                  <span className="grow">
                    <b>{t(i.label)}</b>
                  </span>
                  <span className="pill grey">{t('Later')}</span>
                </div>
              ) : (
                <Link key={i.href} href={i.href} className="list-row">
                  <span className="ico">
                    <Icon name={i.icon} />
                  </span>
                  <span className="grow">
                    <b>{t(i.label)}</b>
                  </span>
                  <Icon name="right" size={20} />
                </Link>
              ),
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
