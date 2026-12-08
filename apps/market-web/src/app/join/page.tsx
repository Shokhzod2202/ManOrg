'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNote } from '../../components/ui';
import { post } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';
import { t } from '../../lib/i18n';

/** Staff join a store or distributor from the link its admin shared; an admin approves them. */
function Join() {
  const params = useSearchParams();
  const { me, ready } = useSession();
  const [code, setCode] = useState(params.get('org') ?? '');
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (!ready) return <div className="empty">{t('Loading…')}</div>;
  return (
    <div className="auth">
      <div className="card form">
        <h2>{t('Join your workplace')}</h2>
        {!me ? (
          <p>
            {t('First')} <Link href={`/signup?next=join`}>{t('create an account')}</Link> {t('or')}{' '}
            <Link href="/login">{t('sign in')}</Link>
            {t(', then open this link again.')}
          </p>
        ) : sent ? (
          <p>
            {t('Sent. An admin there approves you, and the workplace then shows in your account.')}
          </p>
        ) : (
          <>
            <label>
              {t('Workplace code')}
              <input value={code} onChange={(e) => setCode(e.target.value.trim())} />
            </label>
            <ErrorNote error={act.error} />
            <button
              disabled={act.busy || !code}
              onClick={async () => {
                const ok = await act.run(() =>
                  post(`/organizations/${code}/applications`, undefined, { org: null }),
                );
                if (ok) setSent(true);
              }}
            >
              {t('Ask to join')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

export default function JoinPage() {
  return (
    <Suspense>
      <Join />
    </Suspense>
  );
}
