'use client';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { AuthHead } from '../../../../components/auth-head';
import { ErrorNote, Loaded } from '../../../../components/ui';
import { get, post } from '../../../../lib/api';
import { t } from '../../../../lib/i18n';
import { forgetJoin, rememberJoin } from '../../../../lib/guest';
import { nextQuery } from '../../../../lib/next-page';
import { useSession } from '../../../../lib/session';
import { rememberStore } from '../../../../lib/store-choice';
import { useAction, useLoad } from '../../../../lib/use-load';

/**
 * MANUAL C1 (CL-2): a store's join link or the QR poster at its door. Anyone sees which store it
 * is; joining needs a client account. `?src=qr` marks a join from the poster.
 * Decided 2026-12-15 (owner, guest mode): someone signed out goes straight into that store as a
 * guest (no sign-up first); the link is kept on the phone for when they make an account.
 */
function Join() {
  const { storeId, token } = useParams<{ storeId: string; token: string }>();
  const fromQr = useSearchParams().get('src') === 'qr';
  const router = useRouter();
  const { me, ready, guest } = useSession();
  const preview = useLoad(
    () =>
      get<{ store: { id: string; name: string; address: string | null } }>(
        `/client/join/${encodeURIComponent(storeId)}/${encodeURIComponent(token)}`,
      ),
    [storeId, token],
  );
  const act = useAction();
  const here = `/join/${storeId}/${token}${fromQr ? '?src=qr' : ''}`;
  const store = preview.data?.store;
  useEffect(() => {
    if (!guest || !store) return;
    rememberJoin({ storeId: store.id, token, fromQr });
    rememberStore(store.id);
    router.replace('/app/scan');
  }, [guest, store, token, fromQr, router]);

  const join = () =>
    act.run(async () => {
      await post(`/client/join/${encodeURIComponent(storeId)}/${encodeURIComponent(token)}`, {
        source: fromQr ? 'qr' : 'link',
      });
      rememberStore(storeId);
      forgetJoin(storeId);
      router.push('/app/scan?telegram=1');
    });

  return (
    <div className="auth">
      <div className="card form">
        <AuthHead />
        <Loaded state={preview}>
          {({ store }) => (
            <>
              <h2 data-testid="join-store">{store.name}</h2>
              {store.address ? <p className="muted small">{store.address}</p> : null}
              <p>
                {t(
                  'Join this store to scan what you buy with your phone, pay by transfer or coupon, and walk out with a pass.',
                )}
              </p>
              {!ready ? null : me ? (
                <>
                  <ErrorNote error={act.error} />
                  <button onClick={() => void join()} disabled={act.busy} data-testid="join">
                    {act.busy ? t('Joining…') : t('Join {name}', { name: store.name })}
                  </button>
                </>
              ) : (
                <>
                  <Link
                    className="btn"
                    href={`/signup${nextQuery(here)}`}
                    data-testid="join-sign-up"
                  >
                    {t('Create an account')}
                  </Link>
                  <p className="muted small">
                    {t('Already have an account?')}{' '}
                    <Link href={`/signin${nextQuery(here)}`}>{t('Sign in')}</Link>
                  </p>
                </>
              )}
            </>
          )}
        </Loaded>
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
