import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { api } from '../../../src/lib/api';
import { t } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { barChanged, forgetJoin, rememberJoin, rememberStore } from '../../../src/lib/store-choice';
import { useAction, useLoad } from '../../../src/lib/use-load';
import { AuthFrame } from '../../../src/parts/auth-frame';
import { Btn, ErrorNote, H1, Loaded, Muted, Txt } from '../../../src/ui/kit';

/**
 * A store's join link or the QR poster at its door. A guest goes straight in, and the link is kept
 * for when they make an account.
 */
export default function Join() {
  const { storeId, token, src } = useLocalSearchParams<{
    storeId: string;
    token: string;
    src?: string;
  }>();
  const fromQr = src === 'qr';
  const router = useRouter();
  const { me, guest, notClient } = useSession();
  const path = `/client/join/${encodeURIComponent(storeId)}/${encodeURIComponent(token)}`;
  const preview = useLoad<{ store: { id: string; name: string; address: string | null } }>(path);
  const act = useAction();
  const store = preview.data?.store;
  useEffect(() => {
    if (!guest || !store) return;
    rememberJoin({ storeId: store.id, token, fromQr });
    rememberStore(store.id);
    router.dismissTo('/scan');
  }, [guest, store, token, fromQr, router]);
  const join = () =>
    act.run(async () => {
      await api.post(path, { source: fromQr ? 'qr' : 'link' });
      rememberStore(storeId);
      forgetJoin(storeId);
      barChanged.fire();
      router.dismissTo('/scan');
    });
  return (
    <AuthFrame>
      <Loaded state={preview}>
        {({ store: s }) => (
          <>
            <H1 testID="join-store">{s.name}</H1>
            {s.address ? <Muted>{s.address}</Muted> : null}
            <Txt>
              {t(
                'Join this store to scan what you buy with your phone, pay by transfer or coupon, and walk out with a pass.',
              )}
            </Txt>
            <ErrorNote error={act.error} />
            {me ? (
              <Btn
                label={t('Join {name}', { name: s.name })}
                busy={act.busy}
                onPress={() => void join()}
                testID="join"
              />
            ) : notClient ? (
              <Btn label={t('Start shopping')} onPress={() => router.push('/signin')} />
            ) : null}
          </>
        )}
      </Loaded>
    </AuthFrame>
  );
}
