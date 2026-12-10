'use client';
import Link from 'next/link';
import { AccountSection, TelegramSection } from '../../../components/settings-sections';
import { LookSection } from '../../../components/look';
import { SmartDefaultsSection } from '../../../components/smart-defaults';
import { PageHead } from '../../../components/ui';
import { useSession } from '../../../lib/session';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md SET-2, SET-3): Settings is
 * about the signed-in person only: account, look, smart defaults and Telegram. Everything about
 * the organization is under More → Organization management.
 */
export default function Settings() {
  const { org } = useSession();
  return (
    <div className="stack">
      <PageHead title={t('Settings')} />
      {org?.role === 'admin' ? (
        <p className="notice" data-testid="org-moved">
          {t('Looking for the logo, name or address? They are in')}{' '}
          <Link href="/app/organization">{t('Organization management')}</Link>.
        </p>
      ) : null}
      <AccountSection />
      <LookSection />
      <SmartDefaultsSection />
      <TelegramSection />
    </div>
  );
}
