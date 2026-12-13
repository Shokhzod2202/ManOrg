'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { session } from '../lib/api';
import { useSession } from '../lib/session';
import { telegramLaunchUsable } from '../lib/telegram-signin';
import { t } from '../lib/i18n';

/**
 * Decided 2026-12-07 (owner: "haydar.store keeps signing out"): the front page and Sign in look
 * for a session first, like the Bakery app. Someone still signed in goes straight to the app
 * instead of being asked for the password again. On a device that was signed in before, a short
 * "Opening…" covers the page while that is checked, so the landing page does not flash.
 */
export function SignedInRedirect({ to = '/app' }: { to?: string }) {
  const { ready, me } = useSession();
  const router = useRouter();
  const [known, setKnown] = useState(false);

  useEffect(() => {
    // Also while the Telegram Mini App signs in by itself (decided 2026-12-13), so the form does
    // not flash first.
    setKnown(Boolean(session.org()) || telegramLaunchUsable());
  }, []);
  useEffect(() => {
    if (ready && me) router.replace(to);
  }, [ready, me, router, to]);

  if ((ready && me) || (!ready && known))
    return (
      <div className="boot-cover" role="status">
        {t('Opening…')}
      </div>
    );
  return null;
}
