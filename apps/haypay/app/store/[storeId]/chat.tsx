import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, ChatThread, t, useLoad } from '@manorg/app-native';
import { useSession } from '../../../src/lib/session';
import { refreshUnread } from '../../../src/lib/unread';
import type { StoreRow } from '../../../src/shared';
import { AppBar } from '../../../src/parts/app-bar';
import { GuestLocked } from '../../../src/parts/guest';

/** Text messages between the client and a store. New ones come every few seconds while open. */
export default function StoreChat() {
  const { storeId } = useLocalSearchParams<{ storeId: string }>();
  const { me } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={storeId} />
      {me ? (
        <Chat storeId={storeId} />
      ) : (
        <View style={{ padding: 14 }}>
          <GuestLocked next={`/store/${storeId}/chat`} />
        </View>
      )}
    </View>
  );
}

function Chat({ storeId }: { storeId: string }) {
  const inset = useSafeAreaInsets();
  const stores = useLoad<{ stores: StoreRow[] }>('/client/stores').data?.stores;
  const name = stores?.find((s) => s.id === storeId)?.name ?? t('the store');
  return (
    <ChatThread
      url={`/client/stores/${storeId}/messages`}
      otherName={name}
      empty={t('Ask {name} anything: a product, opening hours, your order.', { name })}
      bottom={inset.bottom}
      onRead={refreshUnread}
    />
  );
}
