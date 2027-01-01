import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ReactNode, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  ApiError,
  Btn,
  C,
  ErrorNote,
  good,
  IconBtn,
  LinkBtn,
  Loaded,
  Muted,
  Row,
  t,
  Txt,
  TYPED,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import {
  type AskAnswer,
  type AskedProduct,
  type Card as Product,
  type ItemRequest,
  mark,
  readSaid,
  type StorePage,
} from '../../../src/shared';
import { scans } from '../../../src/lib/basket';
import { scanProblem } from '../../../src/lib/scan-problem';
import { useSession } from '../../../src/lib/session';
import { barChanged } from '../../../src/lib/store-choice';
import { AppBar } from '../../../src/parts/app-bar';
import { GuestLocked } from '../../../src/parts/guest';

const STOCK: Record<AskedProduct['availability'], string> = {
  in_stock: mark('In stock'),
  out: mark('Sold out'),
  ask_staff: mark('Ask the staff'),
};
const STATUS: Record<ItemRequest['status'], string> = {
  open: mark('Waiting'),
  arrived: mark('In the store now'),
  declined: mark('Not coming'),
};
type Turn = { mine: string } | { ai: ReactNode | (() => ReactNode) };

/** The AI manager, as on the website: greets, answers from the store's own data, takes feedback. */
export default function AiManager() {
  const { storeId } = useLocalSearchParams<{ storeId: string }>();
  const { me } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={storeId} />
      {me ? (
        <Talk storeId={storeId} firstName={me.name.split(' ')[0] ?? ''} />
      ) : (
        <View style={{ padding: 14 }}>
          <GuestLocked next={`/store/${storeId}/ask`} />
        </View>
      )}
    </View>
  );
}

function Talk({ storeId, firstName }: { storeId: string; firstName: string }) {
  const url = `/client/stores/${storeId}`;
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const page = useLoad<StorePage>(url);
  const mine = useLoad<{ requests: ItemRequest[] }>(`${url}/item-requests`);
  const [log, setLog] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState(false);
  const act = useAction();
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const say = (...turns: Turn[]) => setLog((l) => [...l, ...turns]);
  const tell = (line: string) => say({ ai: <Txt selectable>{line}</Txt> });

  const want = (q: string, productId?: string) =>
    void act.run(async () => {
      await api.post(`${url}/item-requests`, { text: q, ...(productId ? { productId } : {}) });
      await mine.reload();
      tell(t('Done. We will tell you when there is news.'));
    });
  const toStaff = (body: string) =>
    act.run(async () => {
      await api.post(`${url}/messages`, { body });
      good();
      say({
        ai: (
          <>
            <Txt>{t('Thank you! The staff have it and can answer you in Messages.')}</Txt>
            <LinkBtn label={t('Messages')} onPress={() => router.push(`/store/${storeId}/chat`)} />
          </>
        ),
      });
      return true;
    });
  const addCode = (code: string, name: string) =>
    void act.run(async () => {
      const r = await scans.add(storeId, { body: { code }, name, price: null, meta: TYPED });
      barChanged.fire();
      tell(
        r.kind === 'done'
          ? t('Added {name}', { name })
          : r.kind === 'refused'
            ? scanProblem(r.error, { name }, code)
            : t('No connection. {name} waits as Checking and is added once it is back.', { name }),
      );
    });

  const product = (
    p: { productId: string; name: string; imageUrl: string | null; price: number | null },
    right: ReactNode,
    shelf?: string | null,
  ) => (
    <Row key={p.productId} style={{ paddingVertical: 6 }}>
      {p.imageUrl ? (
        <Image
          source={{ uri: p.imageUrl }}
          style={{ width: 44, height: 44, borderRadius: 10 }}
          contentFit="cover"
        />
      ) : null}
      <View style={{ flex: 1 }}>
        <Txt w={700}>{p.name}</Txt>
        <Muted>
          {p.price === null ? t('Price at the counter') : won(p.price)}
          {shelf ? ` · ${t('Shelf {label}', { label: shelf })}` : ''}
        </Muted>
      </View>
      {right}
    </Row>
  );
  const asked = (p: AskedProduct) =>
    product(
      p,
      <Txt size={12} w={700} color={p.availability === 'in_stock' ? C.ok : C.muted}>
        {t(STOCK[p.availability])}
      </Txt>,
      p.shelf,
    );
  const requests = mine.data?.requests ?? [];
  const answer = (q: string, a: AskAnswer) => {
    const out = a.items.find((p) => p.availability === 'out');
    const open = requests.filter((r) => r.status === 'open');
    return (
      <>
        {a.match === 'none' ? (
          <Txt>{t('The store does not list “{text}”.', { text: q })}</Txt>
        ) : a.match === 'close' ? (
          <Txt>{t('Nothing has exactly that name. These are the closest:')}</Txt>
        ) : null}
        {a.items.map(asked)}
        {a.more ? (
          <Muted>{t('{n} more fit. Add a word to narrow it down.', { n: a.more })}</Muted>
        ) : null}
        {a.instead.length ? <Txt w={800}>{t('In stock instead')}</Txt> : null}
        {a.instead.map(asked)}
        {a.together.length ? <Txt w={800}>{t('Often bought with it')}</Txt> : null}
        {a.together.map(asked)}
        {out && !open.some((r) => r.productId === out.productId) ? (
          <Btn
            small
            label={t('Tell me when it is back')}
            disabled={act.busy}
            onPress={() => want(out.name, out.productId)}
            testID="ask-back"
          />
        ) : null}
        {a.match !== 'found' &&
        q.length > 1 &&
        !open.some((r) => r.text.toLowerCase() === q.toLowerCase()) ? (
          <Btn
            small
            label={t('Ask the store to bring it in')}
            disabled={act.busy}
            onPress={() => want(q)}
            testID="ask-want"
          />
        ) : null}
      </>
    );
  };
  const sales = (p: StorePage) => {
    if (p.appSales.length) say({ ai: <>{p.appSales.slice(0, 20).map((c) => product(c, null))}</> });
    else tell(t('Nothing is on sale in the app right now.'));
  };

  const reply = async (q: string, p: StorePage) => {
    const s = readSaid(q);
    if (s.kind === 'hello') return tell(t('Hello! What are you looking for?'));
    if (s.kind === 'sale') return sales(p);
    if (s.kind === 'code')
      try {
        const c = await api.get<Product>(`${url}/barcodes/${s.code}`);
        return say({
          ai: product(
            c,
            <Btn small label={t('Add')} onPress={() => addCode(s.code, c.name)} testID="ai-add" />,
          ),
        });
      } catch (e) {
        if (!(e instanceof ApiError) || e.status === 0) throw e;
        return tell(scanProblem(e, null, s.code));
      }
    if (!p.ask)
      return say({
        ai: (
          <>
            <Txt>{t('I cannot look up products here yet. Shall I ask the staff?')}</Txt>
            <Btn small kind="ghost" label={t('Ask the staff')} onPress={() => void toStaff(q)} />
          </>
        ),
      });
    const a = await api.get<AskAnswer>(`${url}/ask?q=${encodeURIComponent(s.q)}`);
    // Drawn again on each change, so a button goes once the request is in.
    say({ ai: () => latest.current(s.q, a) });
  };
  const latest = useRef(answer);
  latest.current = answer;

  const submit = (p: StorePage) => {
    const q = text.trim();
    if (!q || act.busy) return;
    say({ mine: q });
    setText('');
    if (feedback)
      void toStaff(`${t('Feedback')}: ${q}`).then((ok) => (ok ? setFeedback(false) : setText(q)));
    else void act.run(() => reply(q, p));
  };

  const bubble = (key: number | string, children: ReactNode, own = false) => (
    <View
      key={key}
      testID={own ? 'my-turn' : 'ai-turn'}
      style={{
        alignSelf: own ? 'flex-end' : 'flex-start',
        maxWidth: '92%',
        borderRadius: 18,
        paddingHorizontal: 14,
        paddingVertical: 10,
        gap: 6,
        backgroundColor: own ? C.main : C.card,
        borderWidth: own ? 0 : 1,
        borderColor: C.line,
      }}
    >
      {children}
    </View>
  );
  const chip = (label: string, testID: string, onPress: () => void) => (
    <Btn key={testID} small kind="ghost" label={label} testID={testID} onPress={onPress} />
  );

  return (
    <Loaded state={page}>
      {(p) => (
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <ScrollView
            ref={scroll}
            style={{ flex: 1 }}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ padding: 14, gap: 8 }}
            onContentSizeChange={() =>
              log.length ? scroll.current?.scrollToEnd({ animated: true }) : undefined
            }
          >
            {bubble(
              'hello',
              <>
                <Txt w={800}>
                  {firstName
                    ? t('Hello, {name}! I am the AI manager of {store}.', {
                        name: firstName,
                        store: p.store.name,
                      })
                    : t('Hello! I am the AI manager of {store}.', { store: p.store.name })}
                </Txt>
                <Txt>
                  {p.ask
                    ? t('Ask me about any product: the price, if it is in stock, where it is.')
                    : t('How can I help?')}
                </Txt>
              </>,
            )}
            {requests.length && !log.length
              ? bubble(
                  'asked',
                  <>
                    <Txt w={800}>{t('What you asked for')}</Txt>
                    {requests.map((r) => (
                      <Row key={r.id} between>
                        <Txt style={{ flexShrink: 1 }}>
                          {r.text}
                          {r.note ? ` “${r.note}”` : ''}
                        </Txt>
                        <Muted>{t(STATUS[r.status])}</Muted>
                      </Row>
                    ))}
                  </>,
                )
              : null}
            {log.map((turn, i) =>
              'mine' in turn
                ? bubble(i, <Txt color={C.onMain}>{turn.mine}</Txt>, true)
                : bubble(i, typeof turn.ai === 'function' ? turn.ai() : turn.ai),
            )}
            <ErrorNote error={act.error ?? mine.error} />
          </ScrollView>
          <View
            style={{
              gap: 8,
              padding: 10,
              paddingBottom: inset.bottom + 10,
              backgroundColor: C.card,
              borderTopWidth: 1,
              borderTopColor: C.line,
            }}
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ gap: 8 }}
              style={{ flexGrow: 0 }}
            >
              {feedback
                ? chip(t('Ask a question'), 'ai-back-to-ask', () => setFeedback(false))
                : [
                    chip(t('On sale'), 'ai-sales', () => {
                      say({ mine: t('On sale') });
                      sales(p);
                    }),
                    p.newProducts.length
                      ? chip(t('New products'), 'ai-new', () =>
                          say(
                            { mine: t('New products') },
                            { ai: <>{p.newProducts.map((c) => product(c, null))}</> },
                          ),
                        )
                      : null,
                    chip(t('Give feedback'), 'ai-feedback', () => {
                      setFeedback(true);
                      tell(t('What should the store know? The staff will see your name.'));
                    }),
                  ]}
            </ScrollView>
            <Row>
              <TextInput
                value={text}
                onChangeText={setText}
                maxLength={feedback ? 900 : 120}
                placeholder={feedback ? t('Your feedback') : t('Do you have rice?')}
                placeholderTextColor={C.muted}
                accessibilityLabel={feedback ? t('Your feedback') : t('What are you looking for?')}
                maxFontSizeMultiplier={1.4}
                returnKeyType="send"
                onSubmitEditing={() => submit(p)}
                testID="ask-input"
                style={{
                  flex: 1,
                  minHeight: 46,
                  borderRadius: 23,
                  borderWidth: 1,
                  borderColor: C.fieldLine,
                  backgroundColor: C.paper,
                  color: C.ink,
                  paddingHorizontal: 16,
                  fontSize: 16,
                }}
              />
              <IconBtn
                name="send"
                label={t('Send')}
                color={C.onMain}
                back={C.main}
                disabled={act.busy || !text.trim()}
                onPress={() => submit(p)}
                testID="ask-send"
              />
            </Row>
          </View>
        </KeyboardAvoidingView>
      )}
    </Loaded>
  );
}
