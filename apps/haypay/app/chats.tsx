import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { t } from '../src/lib/i18n';
import { useSession } from '../src/lib/session';
import { useUnread } from '../src/lib/unread';
import { AppBar } from '../src/parts/app-bar';
import { GuestLocked } from '../src/parts/guest';
import { Icon } from '../src/ui/icon';
import { Badge, Empty, H1, List, ListRow, Muted, Page, Spinner, Txt } from '../src/ui/kit';
import { C } from '../src/ui/theme';

/** Every store the client can write to, newest message first. */
export default function Chats() {
  const router = useRouter();
  const { me } = useSession();
  const { rows, loaded } = useUnread();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back />
      <Page>
        <H1>{t('Messages')}</H1>
        {!me ? (
          <GuestLocked next="/chats" />
        ) : !loaded ? (
          <Spinner />
        ) : rows.length === 0 ? (
          <Empty>{t('Join a store to write to it.')}</Empty>
        ) : (
          <List testID="chat-list">
            {rows.map((r, i) => (
              <ListRow
                key={r.storeId}
                first={i === 0}
                testID="chat-row"
                onPress={() => router.push(`/store/${r.storeId}/chat`)}
              >
                <View>
                  <Icon name="store" color={C.green} size={26} />
                  {r.unread ? <Badge n={r.unread} /> : null}
                </View>
                <View style={{ flex: 1, marginLeft: 6 }}>
                  <Txt w={700}>{r.storeName}</Txt>
                  <Muted numberOfLines={1}>
                    {r.last
                      ? `${r.last.mine ? `${t('You')}: ` : ''}${r.last.body}`
                      : t('No messages yet')}
                  </Muted>
                </View>
                <Icon name="right" />
              </ListRow>
            ))}
          </List>
        )}
      </Page>
    </View>
  );
}
