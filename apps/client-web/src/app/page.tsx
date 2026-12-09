'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';

/** The front door: signed in goes to Scan, otherwise to sign in. */
export default function Home() {
  const { me, ready } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (ready) router.replace(me ? '/app/scan' : '/signin');
  }, [ready, me, router]);
  return <div className="empty">{t('Loading…')}</div>;
}
