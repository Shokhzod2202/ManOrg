import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { type Purchase, STATUS } from '../../src/shared';
import { dayMonth, won } from '../../src/lib/format';
import { t } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { useLoad } from '../../src/lib/use-load';
import { AppBar } from '../../src/parts/app-bar';
import { GuestLocked } from '../../src/parts/guest';
import { useTabSpace } from '../../src/parts/tab-bar';
import { Icon } from '../../src/ui/icon';
import { Empty, H1, ListRow, Loaded, Muted, Pill, Row, Txt } from '../../src/ui/kit';
import { C } from '../../src/ui/theme';

/** Every purchase, newest first; one that still needs something is on top. */
export default function Purchases() {
  const { me } = useSession();
  const router = useRouter();
  const space = useTabSpace();
  const state = useLoad<{ purchases: Purchase[] }>(me ? '/client/purchases' : null);
  const [pulling, setPulling] = useState(false);
  const reload = state.reload;
  useFocusEffect(useCallback(() => void reload(), [reload]));
  const all = state.data?.purchases ?? [];
  const open = (p: Purchase) => p.status === 'pending_payment' || p.status === 'paid';
  const list = [...all.filter(open), ...all.filter((p) => !open(p))];
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar />
      <FlatList
        testID="purchase-list"
        data={state.error ? [] : list}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{
          padding: 14,
          paddingBottom: space,
          width: '100%',
          maxWidth: 640,
          alignSelf: 'center',
        }}
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            tintColor={C.green}
            onRefresh={() => {
              setPulling(true);
              void reload().finally(() => setPulling(false));
            }}
          />
        }
        ListHeaderComponent={
          <View style={{ gap: 12, paddingBottom: 12 }}>
            <H1>{t('Transfers')}</H1>
            {me ? <Loaded state={state}>{() => null}</Loaded> : <GuestLocked next="/purchases" />}
          </View>
        }
        ListEmptyComponent={
          state.data ? (
            <Empty>
              {t('No purchases yet. What you pay for in the app shows here, with its receipt.')}
            </Empty>
          ) : undefined
        }
        renderItem={({ item: p, index }) => (
          <View
            style={{
              backgroundColor: C.card,
              overflow: 'hidden',
              borderTopLeftRadius: index ? 0 : 22,
              borderTopRightRadius: index ? 0 : 22,
              borderBottomLeftRadius: index === list.length - 1 ? 22 : 0,
              borderBottomRightRadius: index === list.length - 1 ? 22 : 0,
            }}
          >
            <ListRow
              first={index === 0}
              testID="purchase-row"
              onPress={() => router.push(`/purchase/${p.id}`)}
            >
              <Icon name="receipt" color={C.green} />
              <View style={{ flex: 1, gap: 4 }}>
                <Txt w={700} numberOfLines={1}>
                  {p.store.name}
                </Txt>
                <Row wrap>
                  <Pill kind={STATUS[p.status].pill} label={t(STATUS[p.status].label)} />
                  <Muted>{dayMonth(p.orderedAt)}</Muted>
                </Row>
              </View>
              <Txt w={800}>{won(p.total)}</Txt>
            </ListRow>
          </View>
        )}
      />
    </View>
  );
}
