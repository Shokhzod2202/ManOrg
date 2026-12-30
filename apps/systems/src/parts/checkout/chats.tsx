import { useEffect } from 'react';
import { View } from 'react-native';
import {
  Badge,
  everyWhileInFront,
  List,
  ListRow,
  Loaded,
  Muted,
  t,
  Txt,
  useLoad,
  when,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { useOpen } from '../../lib/open';
import { Avatar, type ClientChat } from './clients';

/** What clients wrote, newest first. New ones come by themselves while the list is open. */
export function ClientChats({ onChange }: { onChange: () => void }) {
  const go = useOpen();
  const state = useLoad<{ items: ClientChat[] }>('/checkout/chats');
  const reload = state.reload;
  useAgain(async () => {
    onChange();
    await reload();
  });
  useEffect(() => everyWhileInFront(15_000, () => void reload()), [reload]);
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length}
      empty={t('No messages from clients yet. Clients write from the store page in their app.')}
    >
      {(d) => (
        <List testID="chat-list">
          {d.items.map((c, i) => (
            <ListRow
              key={c.userId}
              first={i === 0}
              testID="chat-row"
              onPress={() => go(`/app/checkout?tab=clients&sub=messages&client=${c.userId}`)}
            >
              <Avatar name={c.clientName} />
              <View style={{ flex: 1 }}>
                <Txt w={700} numberOfLines={1}>
                  {c.clientName}
                </Txt>
                <Txt
                  size={13}
                  w={c.unread ? 700 : 500}
                  numberOfLines={1}
                >{`${c.last.mine ? `${t('You')}: ` : ''}${c.last.body}`}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                <Muted>{when(c.last.createdAt)}</Muted>
                {c.unread ? (
                  <View style={{ height: 20, minWidth: 24 }}>
                    <Badge n={c.unread} />
                  </View>
                ) : null}
              </View>
            </ListRow>
          ))}
        </List>
      )}
    </Loaded>
  );
}
