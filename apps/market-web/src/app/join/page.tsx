'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { ErrorNote } from '../../components/ui';
import { post } from '../../lib/api';
import { joinPath, nextQuery } from '../../lib/next-page';
import { useSession } from '../../lib/session';
import { useAction } from '../../lib/use-load';
import { t } from '../../lib/i18n';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Staff join a store or distributor from the link its admin shared; an admin approves them.
 * Decided 2026-12-12 (owner: "invite staff link is not working correctly"): someone without an
 * account goes to sign-up (in its Join mode) or sign-in and comes back here with the link's code
 * kept, instead of landing on "create an organization" with the code lost.
 */
function Join() {
  const params = useSearchParams();
  const { me, ready } = useSession();
  const fromLink = params.get('org') ?? '';
  const linked = UUID.test(fromLink);
  const [code, setCode] = useState(linked ? fromLink : '');
  const [sent, setSent] = useState(false);
  const act = useAction();
  if (!ready) return <div className="empty">{t('Loading…')}</div>;
  const back = linked ? joinPath(fromLink) : null;
  return (
    <div className="auth">
      <div className="card form" data-testid="join-page">
        <h2>{t('Join your workplace')}</h2>
        {!me ? (
          <>
            <p className="muted small">
              {t('Create an account or sign in. You then come back here and ask to join.')}
            </p>
            <Link
              className="btn"
              href={`/signup?mode=join${nextQuery(back, '&')}`}
              data-testid="join-signup"
            >
              {t('Create an account')}
            </Link>
            <p className="muted small">
              {t('Already have an account?')}{' '}
              <Link href={`/login${nextQuery(back)}`} data-testid="join-login">
                {t('Sign in')}
              </Link>
            </p>
          </>
        ) : sent ? (
          <>
            <p>
              {t(
                'Sent. An admin there approves you, and the workplace then shows in your account.',
              )}
            </p>
            <Link className="btn ghost" href="/app">
              {t('Open the app')}
            </Link>
          </>
        ) : (
          <>
            <p className="muted small">
              {t('Signed in as {name}. The workplace’s admins approve your request.', {
                name: me.name,
              })}
            </p>
            {linked ? null : (
              <label>
                {t('Workplace code')}
                <input value={code} onChange={(e) => setCode(e.target.value.trim())} />
              </label>
            )}
            <ErrorNote error={act.error} />
            <button
              disabled={act.busy || !UUID.test(code)}
              data-testid="join-ask"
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
