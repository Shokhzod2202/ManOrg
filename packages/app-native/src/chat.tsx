import { Image } from 'expo-image';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  TextInput,
  View,
} from 'react-native';
import { api } from './api';
import { everyWhileInFront } from './awake';
import { good } from './feedback';
import { when } from './format';
import { t } from './i18n';
import { C } from './theme';
import { Empty, ErrorNote, face, IconBtn, LinkBtn, Loaded, Txt } from './kit';
import { useAction, useLoad } from './use-load';

export interface ChatMessage {
  id: string;
  body: string;
  mine: boolean;
  senderName: string | null;
  imageUrl?: string | null;
  createdAt: string;
}
export interface ChatPage {
  items: ChatMessage[];
  hasOlder: boolean;
  /** When the other side last read, where the server says so. */
  theyReadAt?: string | null;
}
/** A photo already on the server, waiting to be sent with a message. */
export interface ChatPhoto {
  imageKey: string;
  imageUrl: string;
}

/** Everything on screen, oldest first: what was loaded earlier, then the newest page, each once. */
export function allMessages(older: ChatMessage[], newest: ChatMessage[]): ChatMessage[] {
  const have = new Set(newest.map((m) => m.id));
  return [...older.filter((m) => !have.has(m.id)), ...newest];
}

/** The last message sent from this side, when the other side has read it. */
export function seenId(all: ChatMessage[], theyReadAt?: string | null): string | null {
  const mine = [...all].reverse().find((m) => m.mine);
  return mine && theyReadAt && theyReadAt >= mine.createdAt ? mine.id : null;
}

/** True while the keyboard is up: then the phone's own bottom bar is behind it. */
function useKeyboardUp(): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const a = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true));
    const b = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setUp(false),
    );
    return () => {
      a.remove();
      b.remove();
    };
  }, []);
  return up;
}

/**
 * One conversation, drawn the same way in both apps. `url` lists and sends messages, `url/read`
 * marks them read. Opening it reads it, and new messages come by themselves while it is open.
 * It fills the space under the top bar and keeps the writing box just above the keyboard.
 */
export function ChatThread({
  url,
  readUrl = `${url}/read`,
  every = 5000,
  otherName,
  empty,
  bottom,
  head,
  maxLength = 1000,
  pickPhoto,
  onPhoto,
  onRead,
}: {
  url: string;
  /** Marks it read; `url/read` unless the address is another one. */
  readUrl?: string;
  every?: number;
  otherName: string;
  empty: string;
  /** Free space under the writing box, for the phone's own bar. */
  bottom: number;
  head?: ReactNode;
  maxLength?: number;
  /** Takes and uploads a photo; left out where only words are sent. */
  pickPhoto?: () => Promise<ChatPhoto | null>;
  onPhoto?: (url: string) => void;
  onRead?: () => void;
}) {
  const state = useLoad<ChatPage>(url);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [body, setBody] = useState('');
  const [photo, setPhoto] = useState<ChatPhoto | null>(null);
  const send = useAction();
  const upload = useAction();
  const early = useAction();
  const up = useKeyboardUp();
  const live = useRef({ reload: state.reload, onRead });
  live.current = { reload: state.reload, onRead };
  useEffect(() => {
    const read = () =>
      void api
        .post(readUrl)
        .then(() => live.current.onRead?.())
        .catch(() => undefined);
    read();
    return everyWhileInFront(every, () => void live.current.reload().then(read));
  }, [readUrl, every]);

  const d = state.data;
  const all = allMessages(older, d?.items ?? []);
  const seen = seenId(all, d?.theyReadAt);
  const loadOlder = () =>
    early.run(async () => {
      const first = all[0];
      if (!first) return;
      const p = await api.get<ChatPage>(`${url}?before=${encodeURIComponent(first.createdAt)}`);
      setOlder((o) => [...p.items, ...o]);
      setMore(p.hasOlder);
    });
  const addPhoto = () =>
    upload.run(async () => {
      const p = await pickPhoto!();
      if (p) setPhoto(p);
    });
  const submit = () =>
    send.run(async () => {
      const text = body.trim();
      await api.post(
        url,
        pickPhoto ? { body: text, imageKey: photo?.imageKey ?? null } : { body: text },
      );
      // What was typed while it was being sent stays.
      setBody((now) => (now.trim() === text ? '' : now));
      setPhoto(null);
      good();
      await state.reload();
    });
  const error = send.error ?? upload.error ?? early.error;
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: C.paper }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      {/* With the keyboard up, the room is for the messages. */}
      {up ? null : head}
      <FlatList
        testID="chat"
        style={{ flex: 1 }}
        inverted={all.length > 0}
        data={[...all].reverse()}
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 14, gap: 8 }}
        ListEmptyComponent={<Loaded state={state}>{() => <Empty>{empty}</Empty>}</Loaded>}
        ListFooterComponent={
          (more ?? d?.hasOlder) ? (
            <View style={{ alignItems: 'center', padding: 8 }}>
              <LinkBtn
                label={t('Earlier messages')}
                disabled={early.busy}
                onPress={() => void loadOlder()}
              />
            </View>
          ) : undefined
        }
        renderItem={({ item: m }) => {
          const ink = m.mine ? C.onMain : C.ink;
          return (
            <View
              testID="message"
              style={{
                alignSelf: m.mine ? 'flex-end' : 'flex-start',
                maxWidth: '82%',
                borderRadius: 18,
                paddingHorizontal: 14,
                paddingVertical: 9,
                gap: 4,
                backgroundColor: m.mine ? C.main : C.card,
                borderWidth: m.mine ? 0 : 1,
                borderColor: C.line,
              }}
            >
              {m.imageUrl ? (
                <Pressable
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t('Photo')}
                  onPress={() => onPhoto?.(m.imageUrl!)}
                >
                  <Image
                    source={{ uri: m.imageUrl }}
                    style={{ width: 210, height: 210, borderRadius: 12 }}
                    contentFit="cover"
                    recyclingKey={m.id}
                  />
                </Pressable>
              ) : null}
              {m.body ? (
                <Txt color={ink} selectable>
                  {m.body}
                </Txt>
              ) : null}
              <Txt
                size={11}
                color={m.mine ? C.onMain : C.muted}
                style={{ opacity: m.mine ? 0.8 : 1 }}
              >
                {m.mine ? '' : `${m.senderName ?? otherName} · `}
                {when(m.createdAt)}
                {m.id === seen ? ` · ${t('Seen')}` : ''}
              </Txt>
            </View>
          );
        }}
      />
      {error ? (
        <View style={{ paddingHorizontal: 14, paddingBottom: 8 }}>
          <ErrorNote error={error} />
        </View>
      ) : null}
      <View
        style={{
          gap: 8,
          padding: 10,
          paddingBottom: (up ? 0 : bottom) + 10,
          backgroundColor: C.card,
          borderTopWidth: 1,
          borderTopColor: C.line,
        }}
      >
        {photo ? (
          <View testID="chat-photo" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Image
              source={{ uri: photo.imageUrl }}
              style={{ width: 64, height: 64, borderRadius: 12 }}
              contentFit="cover"
            />
            <IconBtn name="close" label={t('Remove photo')} onPress={() => setPhoto(null)} />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
          {pickPhoto ? (
            upload.busy ? (
              <View style={{ width: 46, height: 46, justifyContent: 'center' }}>
                <ActivityIndicator color={C.main} accessibilityLabel={t('Uploading…')} />
              </View>
            ) : (
              <IconBtn
                name="camera"
                size={46}
                label={t('Add a photo')}
                back={C.mainSoft}
                color={C.main}
                onPress={() => void addPhoto()}
                testID="chat-add-photo"
              />
            )
          ) : null}
          <TextInput
            testID="chat-input"
            accessibilityLabel={t('Message')}
            placeholder={t('Write a message')}
            placeholderTextColor={C.muted}
            maxFontSizeMultiplier={1.4}
            value={body}
            onChangeText={setBody}
            maxLength={maxLength}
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
            color={C.onMain}
            back={C.main}
            disabled={send.busy || upload.busy || (!body.trim() && !photo)}
            onPress={() => void submit()}
            testID="chat-send"
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}
