import { Image } from 'expo-image';
import LOCKUP from '../../assets/lockup.png';
import MARK from '../../assets/mark.png';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { StoreRow } from '../shared';
import { t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { barChanged, rememberStore, storePath, useChosenStore } from '../lib/store-choice';
import type { StorePage } from '../shared';
import { useUnread } from '../lib/unread';
import { useLoad } from '../lib/use-load';
import { Icon } from '../ui/icon';
import { IconBtn, ListRow, Muted, Txt } from '../ui/kit';
import { Sheet } from '../ui/sheet';
import { C } from '../ui/theme';
import { askToSignIn } from './guest';

/**
 * The top bar: inside a store its logo and name (tap to switch when there are several), elsewhere
 * HayPay's own; then messages and the basket with their counts.
 */
export function AppBar({
  storeId,
  back,
  inStore,
}: {
  /** The screen is about this one store. */
  storeId?: string | null;
  back?: boolean;
  /** The Scan tab: the store being shopped, which can be switched. */
  inStore?: boolean;
}) {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const { me, guest } = useSession();
  const chosen = useChosenStore();
  const unread = useUnread();
  const [picking, setPicking] = useState(false);
  const guestStore = useLoad<StorePage>(guest && chosen ? storePath(chosen, true) : null);
  const mine = useLoad<{ stores: StoreRow[] }>(me ? '/client/stores' : null);
  const reload = mine.reload;
  useEffect(() => barChanged.on(() => void reload()), [reload]);
  useFocusEffect(useCallback(() => void reload(), [reload]));

  const list: { id: string; name: string; logoUrl?: string | null; basketCount?: number }[] = guest
    ? guestStore.data
      ? [guestStore.data.store]
      : []
    : (mine.data?.stores ?? []);
  const store =
    list.find((s) => s.id === (storeId ?? chosen)) ?? (storeId ? null : (list[0] ?? null));
  const shown = Boolean(storeId || inStore) && store;
  const canSwitch = Boolean(inStore) && !storeId && list.length > 1;
  const first = (me?.name ?? '').split(' ')[0] ?? '';
  const locked = (go: () => void) => () => (guest ? askToSignIn.fire() : go());

  return (
    <View
      testID="app-bar"
      style={{
        paddingTop: inset.top + 6,
        paddingBottom: 8,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: C.card,
        borderBottomWidth: 1,
        borderBottomColor: C.line,
      }}
    >
      {back ? (
        <IconBtn
          name="back"
          label={t('Back')}
          testID="bar-back"
          back={C.greenSoft}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/scan'))}
        />
      ) : null}
      {shown ? (
        <Image
          key="store"
          source={store.logoUrl ? { uri: store.logoUrl } : MARK}
          style={{ width: 40, height: 40, borderRadius: 20 }}
          contentFit="cover"
          accessibilityLabel={store.name}
        />
      ) : back ? null : (
        <Image
          key="haypay"
          source={LOCKUP}
          style={{ width: 102, height: 34 }}
          contentFit="contain"
          accessibilityLabel="HayPay"
        />
      )}
      <Pressable
        disabled={!canSwitch}
        onPress={() => setPicking(true)}
        accessibilityRole={canSwitch ? 'button' : undefined}
        accessibilityLabel={canSwitch ? `${t('Store')}: ${store?.name ?? ''}` : undefined}
        testID="store-pick"
        style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}
      >
        <Muted size={12} numberOfLines={1}>
          {first ? t('Hello, {name}', { name: first }) : guest ? t('Guest') : ''}
        </Muted>
        {store ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Txt w={700} numberOfLines={1} style={{ flexShrink: 1 }} testID="app-bar-store">
              {store.name}
            </Txt>
            {canSwitch ? <Icon name="down" size={16} /> : null}
          </View>
        ) : null}
      </Pressable>
      <IconBtn
        name="chat"
        label={t('Messages')}
        badge={unread.total}
        testID="bar-chat"
        back={C.greenSoft}
        color={guest ? '#8da39a' : C.green}
        onPress={locked(() =>
          storeId || list.length === 1
            ? router.push(`/store/${storeId ?? store!.id}/chat`)
            : router.push('/chats'),
        )}
      />
      <IconBtn
        name="cart"
        label={t('Basket')}
        badge={store?.basketCount ?? 0}
        testID="cart"
        back={C.greenSoft}
        color={guest ? '#8da39a' : C.green}
        onPress={locked(() =>
          router.push({ pathname: '/basket', params: store ? { store: store.id } : {} }),
        )}
      />
      <Sheet open={picking} onClose={() => setPicking(false)}>
        <Txt w={800} size={18}>
          {t('Store')}
        </Txt>
        <View style={{ backgroundColor: C.card, borderRadius: 18, overflow: 'hidden' }}>
          {list.map((s, i) => (
            <ListRow
              key={s.id}
              first={i === 0}
              onPress={() => {
                rememberStore(s.id);
                setPicking(false);
              }}
            >
              <StoreLogo store={s} />
              <Txt w={700} style={{ flex: 1 }}>
                {s.name}
              </Txt>
              {s.id === store?.id ? <Icon name="check" color={C.green} /> : null}
            </ListRow>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

export function StoreLogo({
  store,
  size = 36,
}: {
  store: { logoUrl?: string | null };
  size?: number;
}) {
  return store.logoUrl ? (
    <Image
      source={{ uri: store.logoUrl }}
      style={{ width: size, height: size, borderRadius: size / 2 }}
      contentFit="cover"
    />
  ) : (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: C.greenSoft,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name="store" size={Math.round(size * 0.55)} color={C.green} />
    </View>
  );
}
