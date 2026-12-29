'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { DeleteAccount } from '../../../components/delete-account';
import { PageHead } from '../../../components/ui';
import {
  Account,
  ArrivalReminder,
  Language,
  Organizations,
  Telegram,
} from '../../../components/settings-parts';
import { ThemePicker } from '../../../components/theme-picker';
import { useSession } from '../../../lib/session';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md SET-2, SET-3): Settings is
 * about the signed-in person only: account (with Sign out), the organizations they belong to,
 * language, look, Telegram and their arrival reminder. Everything about the organization is in
 * More → Organization management.
 */
export default function SettingsPage() {
  const s = useSession();
  const router = useRouter();
  return (
    <div className="page">
      <PageHead title={t('Settings')} />
      {s.admin ? (
        <p className="card muted" data-testid="org-moved">
          {t('Looking for the logo, name or address? They are in')}{' '}
          <Link href="/app/organization">{t('Organization management')}</Link>.
        </p>
      ) : null}
      <Account />
      <Organizations />
      <Language />
      <ThemePicker />
      <Telegram />
      {s.actor === 'employee' ? <ArrivalReminder /> : null}
      <DeleteAccount
        onDeleted={() => {
          s.signOut();
          router.replace('/');
        }}
      />
    </div>
  );
}
