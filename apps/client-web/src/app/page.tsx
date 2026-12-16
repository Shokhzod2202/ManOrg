'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { lastStore } from '../lib/store-choice';

/**
 * The front door: signed in goes to Scan. Decided 2026-12-15 (owner, guest mode): a guest goes to
 * Scan too when this phone has opened a store, else to the Stores tab's welcome; an account that
 * is not a client account goes to sign in, which says so.
 */
export default function Home() {
  const { me, ready, notClient } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    router.replace(
      me ? '/app/scan' : notClient ? '/signin' : lastStore() ? '/app/scan' : '/app/stores',
    );
  }, [ready, me, notClient, router]);
  return <div className="empty">{t('Loading…')}</div>;
}
