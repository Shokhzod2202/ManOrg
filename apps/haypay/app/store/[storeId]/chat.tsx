import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api } from '../../../src/lib/api';
import { everyWhileInFront } from '../../../src/lib/awake';
import { when } from '../../../src/lib/format';
import { t } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { refreshUnread } from '../../../src/lib/unread';
import { useAction, useLoad } from '../../../src/lib/use-load';
import { AppBar } from '../../../src/parts/app-bar';
import { GuestLocked } from '../../../src/parts/guest';
import { Empty, ErrorNote, face, IconBtn, LinkBtn, Loaded, Txt } from '../../../src/ui/kit';
import { C } from '../../../src/ui/theme';

interface Message {
  id: string;
  body: string;
  mine: boolean;
  senderName: string | null;
  createdAt: string;
}
interface Messages {
  store: { id: string; name: string };
  items: Message[];
  hasOlder: boolean;
  theyReadAt: string | null;
}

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
  const url = `/client/stores/${storeId}/messages`;
  const state = useLoad<Messages>(url);
  const [older, setOlder] = useState<Message[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [body, setBody] = useState('');
  const send = useAction();
  const reload = useRef(state.reload);
  reload.current = state.reload;
  useEffect(() => {
    const read = () =>
      void api
        .post(`${url}/read`)
        .then(refreshUnread)
        .catch(() => undefined);
    read();
    return everyWhileInFront(5000, () => void reload.current().then(read));
  }, [url]);

  const d = state.data;
  const all = [...older, ...(d?.items ?? [])];
  const lastMine = [...all].reverse().find((m) => m.mine);
  const seen = Boolean(lastMine && d?.theyReadAt && d.theyReadAt >= lastMine.createdAt);
  const loadOlder = async () => {
    const first = all[0];
    if (!first) return;
    const p = await api
      .get<Messages>(`${url}?before=${encodeURIComponent(first.createdAt)}`)
      .catch(() => null);
    if (!p) return;
    setOlder((o) => [...p.items, ...o]);
    setMore(p.hasOlder);
  };
  const submit = () => {
    const text = body.trim();
    if (!text) return;
    void send.run(async () => {
      await api.post(url, { body: text });
      setBody('');
      await state.reload();
    });
  };
  const name = d?.store.name ?? '';
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? inset.top + 58 : 0}
    >
      <FlatList
        testID="chat"
        inverted={all.length > 0}
        data={[...all].reverse()}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 14, gap: 8 }}
        ListEmptyComponent={
          <Loaded state={state}>
            {() => (
              <Empty>
                {t('Ask {name} anything: a product, opening hours, your order.', {
                  name: name || t('the store'),
                })}
              </Empty>
            )}
          </Loaded>
        }
        ListFooterComponent={
          (more ?? d?.hasOlder) ? (
            <View style={{ alignItems: 'center', padding: 8 }}>
              <LinkBtn label={t('Earlier messages')} onPress={() => void loadOlder()} />
            </View>
          ) : undefined
        }
        renderItem={({ item: m }) => (
          <View
            testID="message"
            style={{
              alignSelf: m.mine ? 'flex-end' : 'flex-start',
              maxWidth: '82%',
              borderRadius: 18,
              paddingHorizontal: 14,
              paddingVertical: 9,
              backgroundColor: m.mine ? C.green : C.card,
              borderWidth: m.mine ? 0 : 1,
              borderColor: C.line,
            }}
          >
            <Txt color={m.mine ? C.white : C.ink} selectable>
              {m.body}
            </Txt>
            <Txt size={11} color={m.mine ? '#cfe6db' : C.muted}>
              {m.mine ? '' : `${m.senderName ?? name} · `}
              {when(m.createdAt)}
              {m.id === lastMine?.id && seen ? ` · ${t('Seen')}` : ''}
            </Txt>
          </View>
        )}
      />
      {send.error ? (
        <View style={{ paddingHorizontal: 14 }}>
          <ErrorNote error={send.error} />
        </View>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          gap: 8,
          padding: 10,
          paddingBottom: inset.bottom + 10,
          backgroundColor: C.card,
          borderTopWidth: 1,
          borderTopColor: C.line,
        }}
      >
        <TextInput
          testID="chat-input"
          accessibilityLabel={t('Message')}
          placeholder={t('Write a message')}
          placeholderTextColor="#7c8f87"
          value={body}
          onChangeText={setBody}
          maxLength={1000}
          multiline
          style={{
            flex: 1,
            minHeight: 46,
            maxHeight: 130,
            borderRadius: 23,
            paddingHorizontal: 16,
            paddingVertical: 11,
            backgroundColor: C.paper,
            ...face(500),
            fontSize: 16,
            color: C.ink,
          }}
        />
        <IconBtn
          name="send"
          size={46}
          label={t('Send')}
          color={C.white}
          back={C.green}
          disabled={send.busy || !body.trim()}
          onPress={submit}
          testID="chat-send"
        />
      </View>
    </KeyboardAvoidingView>
  );
}
