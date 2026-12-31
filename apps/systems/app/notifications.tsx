import { Redirect } from 'expo-router';
import { RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  Btn,
  C,
  Icon,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  t,
  Txt,
  useLoad,
  when,
} from '@manorg/app-native';
import { noticePath, noticeText } from '../src/lib/notices';
import { useOpen } from '../src/lib/open';
import { useSession } from '../src/lib/session';
import { refreshUnread } from '../src/lib/unread';
import { AppBar } from '../src/parts/app-bar';
import type { Notice } from '../src/shared';

type Row = Notice & {
  createdAt: string;
  details?: { contractor?: string; item?: string; by?: string } | null;
};

/** Every organization's notifications in one list; a tap opens the page, in its organization. */
export default function Notifications() {
  const { me, orgs } = useSession();
  const inset = useSafeAreaInsets();
  const open = useOpen();
  const list = useLoad<{ items: Row[] }>(me ? '/notifications' : null);
  if (!me) return <Redirect href="/signin" />;
  const unread = (list.data?.items ?? []).some((n) => !n.readAt);
  const readAll = async () => {
    await api.post('/notifications/read-all', undefined, { org: null }).catch(() => undefined);
    void list.reload();
    refreshUnread();
  };
  const go = (n: Row) => {
    if (!n.readAt)
      void api
        .post(`/notifications/${n.id}/read`, undefined, { org: null })
        .then(refreshUnread)
        .catch(() => undefined);
    open(noticePath(n, orgs), n.organizationId);
  };
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar title={t('Notifications')} bell={false} />
      <Page
        bottom={inset.bottom + 24}
        testID="notifications"
        refresh={<RefreshControl refreshing={false} onRefresh={() => void list.reload()} />}
      >
        {unread ? (
          <Btn
            small
            kind="ghost"
            icon="check"
            label={t('Mark all read')}
            onPress={() => void readAll()}
          />
        ) : null}
        <Loaded state={list} isEmpty={(d) => !d.items.length} empty={t('No notifications yet.')}>
          {(d) => (
            <List>
              {d.items.map((n, i) => {
                const name = orgs.find((m) => m.organization.id === n.organizationId)?.organization
                  .name;
                const extra = [n.details?.contractor, n.details?.item, n.details?.by]
                  .filter(Boolean)
                  .join(' · ');
                const chat = n.type === 'chat.message' || n.type === 'checkout.chat_message';
                return (
                  <ListRow key={n.id} first={i === 0} testID="notice-row" onPress={() => go(n)}>
                    <Icon name="bell" color={n.readAt ? C.muted : C.main} />
                    <View style={{ flex: 1 }}>
                      <Txt w={n.readAt ? 500 : 700}>{noticeText(n, orgs)}</Txt>
                      {chat && typeof n.payload.preview === 'string' ? (
                        <Muted numberOfLines={2}>{n.payload.preview}</Muted>
                      ) : null}
                      {extra ? <Muted>{extra}</Muted> : null}
                      <Muted>{[name, when(n.createdAt)].filter(Boolean).join(' · ')}</Muted>
                    </View>
                    {n.readAt ? null : (
                      <View
                        accessibilityLabel={t('Unread')}
                        style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: C.main }}
                      />
                    )}
                  </ListRow>
                );
              })}
            </List>
          )}
        </Loaded>
      </Page>
    </View>
  );
}
