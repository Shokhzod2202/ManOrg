'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { AccountSection, TelegramSection } from '../../../components/settings-sections';
import { DeleteAccount } from '../../../components/delete-account';
import { LookSection } from '../../../components/look';
import { SmartDefaultsSection } from '../../../components/smart-defaults';
import { PageHead } from '../../../components/ui';
import { useSession } from '../../../lib/session';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-10 (owner, docs/store/CATALOG-AND-ORGANIZATION.md SET-2, SET-3): Settings is
 * about the signed-in person only: account, look, smart defaults and Telegram. Everything about
 * the organization is under More → Organization management, except bank-transfer auto-confirm
 * (decided 2026-12-11), which a store admin sets up here because the phone link is a secret.
 */
/** Decided 2026-12-11 (owner): a new account that asked to join sets itself up here meanwhile. */
function Waiting() {
  const name = useSearchParams().get('waiting');
  if (!name) return null;
  return (
    <p className="notice" data-testid="waiting-note">
      {t(
        'Your request to join {name} was sent. While its admins look at it, check your account details below.',
        { name },
      )}
    </p>
  );
}

export default function Settings() {
  const { org, signOut } = useSession();
  return (
    <div className="stack">
      <PageHead title={t('Settings')} />
      <Suspense>
        <Waiting />
      </Suspense>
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
      {org?.role === 'admin' && org.organization.type === 'contractor' ? (
        <section className="card stack" data-testid="bank-sms-moved">
          <h2>{t('Bank transfer auto-confirm')}</h2>
          <p className="muted small">
            {t('This moved to Handheld checkout → Setup, beside your bank account.')}
          </p>
          <Link href="/app/checkout?tab=setup&sub=account">{t('Open auto-confirm')}</Link>
        </section>
      ) : null}
      <DeleteAccount onDeleted={() => void signOut()} />
    </div>
  );
}
