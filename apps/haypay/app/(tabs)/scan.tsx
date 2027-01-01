import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking, Pressable, useWindowDimensions, View } from 'react-native';
import {
  api,
  bad,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  H2,
  Icon,
  IconBtn,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Row,
  SavedNote,
  Scanner,
  t,
  TAB,
  Txt,
  useLoad,
  won,
  type ScanMeta,
} from '@manorg/app-native';
import {
  type Basket,
  type Card as Product,
  hasPlus,
  knownCode,
  type Line as BasketLine,
  matchCode,
  MOST_OF_ONE,
  oneMore,
  type StorePage,
  type StoreRow,
} from '../../src/shared';
import {
  type AddBody,
  type AddOutcome,
  type Scan,
  type ScanJob,
  scans,
} from '../../src/lib/basket';
import { useShowDeals } from '../../src/lib/bar-deals';
import { useWaitingScans } from '../../src/lib/basket';
import { useScanCatalog } from '../../src/lib/catalog';
import { type HereResult, type HereState, useHere, useOnce } from '../../src/lib/location';
import { reportUnregistered, unregisteredAnswer } from '../../src/lib/report';
import { scanProblem } from '../../src/lib/scan-problem';
import { useSession } from '../../src/lib/session';
import { barChanged, rememberStore, storePath, useChosenStore } from '../../src/lib/store-choice';
import { AppBar } from '../../src/parts/app-bar';
import { askToSignIn } from '../../src/parts/guest';
import { CancelAll, ProductGrid } from '../../src/parts/pieces';
import { useTabSpace } from '../../src/parts/tab-bar';
import { StoreHelp } from '../../src/parts/store-help';
import { GuestWelcome, Welcome } from '../../src/parts/welcome';

export default function ScanTab() {
  const { guest, me } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar inStore sales />
      {me ? <MemberScan /> : guest ? <GuestScan /> : <NeedsNumber />}
    </View>
  );
}

/** Signed in with a store or bakery account that has not started shopping yet. */
function NeedsNumber() {
  const router = useRouter();
  return (
    <Page>
      <Card>
        <H2>{t('Start shopping with this account')}</H2>
        <Btn label={t('Start shopping')} onPress={() => router.push('/signin')} />
      </Card>
    </Page>
  );
}

function MemberScan() {
  const space = useTabSpace();
  const stores = useLoad<{ stores: StoreRow[] }>('/client/stores');
  const chosen = useChosenStore();
  const reload = stores.reload;
  const onFound = useCallback(
    (r: HereResult) => {
      if (!r.store || !r.usesHayPay) return;
      if (r.newlyJoined) {
        void reload();
        barChanged.fire();
      }
      rememberStore(r.store.id);
    },
    [reload],
  );
  const here = useHere(onFound);
  useOnce(() => void here.check(false));
  useFocusEffect(useCallback(() => void reload(), [reload]));
  const list = stores.data?.stores ?? [];
  const storeId = list.find((s) => s.id === chosen)?.id ?? list[0]?.id ?? null;
  const where = <HereNote state={here.state} onAsk={() => void here.check(true)} />;
  if (storeId) return <InStore key={storeId} storeId={storeId} where={where} />;
  return (
    <Page bottom={space}>
      {where}
      <Loaded state={stores}>{() => <Welcome />}</Loaded>
    </Page>
  );
}

type Note = { kind: 'ok' | 'info' | 'error'; text: string };

function InStore({ storeId, where }: { storeId: string; where: React.ReactNode }) {
  const router = useRouter();
  const space = useTabSpace();
  const { height } = useWindowDimensions();
  const base = `/client/stores/${storeId}`;
  const page = useLoad<StorePage>(base);
  useShowDeals(page.data);
  const basket = useLoad<{ basket: Basket }>(`${base}/basket`);
  const catalog = useScanCatalog(storeId);
  const [note, setNote] = useState<Note | null>(null);
  const [busy, setBusy] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(basket.data);
  latest.current = basket.data;
  const { reload, setData } = basket;
  useFocusEffect(useCallback(() => void reload(), [reload]));

  const say = useCallback((kind: Note['kind'], text: string) => {
    if (kind === 'error') bad();
    setNote({ kind, text });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(null), kind === 'ok' ? 2500 : 6000);
  }, []);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const show = useCallback(
    (b: Basket) => {
      latest.current = { basket: b };
      setData({ basket: b });
      barChanged.fire();
    },
    [setData],
  );

  /** What an answered scan did: the line that changed, or why it was not added. */
  const answered = useCallback(
    (scan: Scan, outcome: AddOutcome, before: Map<string, number>) => {
      const code = 'code' in scan.body ? scan.body.code : undefined;
      if (outcome.kind === 'done') {
        show(outcome.result);
        const changed = outcome.result.lines.find((l) => before.get(l.id) !== l.quantity);
        const name = changed?.name ?? scan.name;
        say('ok', name ? t('Added {name}', { name }) : t('Added'));
      } else if (outcome.kind === 'refused') {
        say('error', scanProblem(outcome.error, scan.name ? { name: scan.name } : null, code));
        if (code && scan.meta && unregisteredAnswer(outcome.error))
          void reportUnregistered(storeId, code, scan.meta, outcome.error);
      } else
        say(
          'info',
          scan.name
            ? t('No connection. {name} waits as Checking and is added once it is back.', {
                name: scan.name,
              })
            : t('No connection. The item waits as Checking and is added once it is back.'),
        );
    },
    [show, say, storeId],
  );
  const lines = () => new Map((latest.current?.basket.lines ?? []).map((l) => [l.id, l.quantity]));
  const waiting = useWaitingScans(storeId, (scan, o) => answered(scan, o, lines()));

  const add = (scan: Scan) => {
    setBusy((n) => n + 1);
    const before = lines();
    void scans
      .add(storeId, scan)
      .then((o) => answered(scan, o, before))
      .finally(() => setBusy((n) => n - 1));
  };
  /** One basket change at a time, in line with the scans. */
  const change = (job: () => Promise<{ basket: Basket } | null>, done: string) => {
    setBusy((n) => n + 1);
    void scans
      .inOrder(storeId, job)
      .then((r) => {
        if (!r) return;
        show(r.basket);
        say('ok', done);
      })
      .catch((e: unknown) => {
        say('error', scanProblem(e));
        void reload();
      })
      .finally(() => setBusy((n) => n - 1));
  };
  const removeOne = (l: BasketLine) =>
    change(
      () =>
        l.scaleLabel || l.quantity <= 1
          ? api.del(`${base}/basket/lines/${l.id}`)
          : api.patch(`${base}/basket/lines/${l.id}`, { quantity: l.quantity - 1 }),
      t('Removed {name}', { name: l.name }),
    );
  /** One more without scanning; quick taps each ask for one more than the newest basket holds. */
  const addOne = (l: BasketLine) =>
    change(
      async () => {
        const quantity = oneMore(latest.current?.basket.lines ?? [], l.id);
        return quantity === null
          ? null
          : api.patch<{ basket: Basket }>(`${base}/basket/lines/${l.id}`, { quantity });
      },
      t('Added {name}', { name: l.name }),
    );
  const cancelAll = () => {
    void scans.drop(storeId);
    change(
      () => api.del(`${base}/basket/lines`),
      t('Your basket is empty. Scan an item to start again.'),
    );
  };

  const onCode = (code: string, meta: ScanMeta) => {
    const hit = matchCode(catalog, code);
    add({
      body: { code },
      name: hit?.name ?? null,
      price: hit && hit.price !== null ? hit.price * hit.unitsPerScan : null,
      meta,
    });
  };
  const onTile = (c: Product) => {
    const body: AddBody = { productId: c.productId, quantity: 1 };
    add({ body, name: c.name, price: c.price });
  };

  const b = basket.data?.basket;
  const any = Boolean(b?.lines.length) || waiting.length > 0;
  return (
    <View style={{ flex: 1 }}>
      <Page bottom={space + (any ? 76 : 0)}>
        {where}
        <Scanner
          onCode={onCode}
          known={(c) => knownCode(catalog, c)}
          height={Math.min(250, Math.round(height * 0.33))}
        />
        <StoreHelp storeId={storeId} store={page.data?.store ?? null} />
        {note ? (
          <Notice kind={note.kind} testID="scan-note">
            {note.text}
          </Notice>
        ) : null}
        <ErrorNote error={basket.error} />
        <SavedNote at={basket.savedAt} />
        {any ? (
          <Scanned
            basket={b ?? null}
            waiting={waiting}
            busy={busy > 0}
            onRemoveOne={removeOne}
            onAddOne={addOne}
            onDrop={(j) => void scans.drop(storeId, j.id)}
            onCancelAll={cancelAll}
          />
        ) : (
          <Muted>
            {t('Scan the barcode of anything you pick up; the price is shown before you pay.')}
          </Muted>
        )}
        {page.error ? <ErrorNote error={page.error} /> : null}
        {page.data?.menu.length ? (
          <>
            <Row between>
              <H2>{t('Menu')}</H2>
              <Muted>{t('No barcode? Tap to add.')}</Muted>
            </Row>
            <ProductGrid items={page.data.menu} onAdd={onTile} testID="menu" />
          </>
        ) : null}
        {page.data?.appSales.length ? (
          <>
            <H2>{t('App-only prices')}</H2>
            <ProductGrid items={page.data.appSales} />
          </>
        ) : null}
      </Page>
      {any ? (
        <PayBar
          items={b?.itemCount ?? 0}
          checking={waiting.length}
          total={b?.total ?? 0}
          bottom={space - 10}
          onPress={() => router.push({ pathname: '/basket', params: { store: storeId } })}
        />
      ) : null}
    </View>
  );
}

function PayBar({
  items,
  checking,
  total,
  bottom,
  onPress,
}: {
  items: number;
  checking: number;
  total: number;
  bottom: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID="go-pay"
      accessibilityRole="button"
      accessibilityLabel={`${t('Review and pay')}, ${count(items, 'item')}, ${won(total)}`}
      onPress={onPress}
      style={({ pressed }) => ({
        position: 'absolute',
        left: 12,
        right: 12,
        bottom,
        minHeight: 60,
        maxWidth: 520,
        alignSelf: 'center',
        borderRadius: TAB.radius,
        backgroundColor: C.main,
        opacity: pressed ? 0.85 : 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        gap: 10,
      })}
    >
      <View>
        <Txt size={12} color="#cfe6db">
          {count(items, 'item')}
          {checking ? ` · ${t('{n} checking', { n: checking })}` : ''}
        </Txt>
        <Txt size={20} w={800} color={C.white} testID="basket-total">
          {won(total)}
        </Txt>
      </View>
      <Row>
        <Txt w={700} color={C.white} numberOfLines={1} adjustsFontSizeToFit>
          {t('Review and pay')}
        </Txt>
        <Icon name="right" color={C.white} />
      </Row>
    </Pressable>
  );
}

/** What was scanned, newest first; − and + change the amount, and waiting ones are on top. */
function Scanned({
  basket,
  waiting,
  busy,
  onRemoveOne,
  onAddOne,
  onDrop,
  onCancelAll,
}: {
  basket: Basket | null;
  waiting: ScanJob[];
  busy: boolean;
  onRemoveOne: (l: BasketLine) => void;
  onAddOne: (l: BasketLine) => void;
  onDrop: (j: ScanJob) => void;
  onCancelAll: () => void;
}) {
  const [all, setAll] = useState(false);
  const lines = [...(basket?.lines ?? [])].reverse();
  const shown = all ? lines : lines.slice(0, 5);
  const row = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    borderTopWidth: 1,
    borderTopColor: C.line,
  } as const;
  return (
    <Card testID="scanned" style={{ gap: 6, paddingBottom: 8 }}>
      <Row between style={{ alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Txt w={800}>{t('Scanned')}</Txt>
          <Muted>
            {count(basket?.itemCount ?? 0, 'item')} · {won(basket?.total ?? 0)}
          </Muted>
        </View>
        <CancelAll
          items={(basket?.itemCount ?? 0) + waiting.length}
          onConfirm={onCancelAll}
          busy={busy}
        />
      </Row>
      {[...waiting].reverse().map((j) => {
        const s = j.body;
        const name = s.name ?? ('code' in s.body ? s.body.code : t('Item'));
        return (
          <View key={j.id} style={row} testID="scanned-waiting">
            <Txt style={{ flex: 1 }} color={C.muted} numberOfLines={2}>
              {name}
            </Txt>
            <Txt size={13} w={700} color={C.goldInk}>
              {t('Checking…')}
            </Txt>
            <Txt w={700} color={C.muted}>
              {s.price !== null ? won(s.price) : ''}
            </Txt>
            <IconBtn
              name="minus"
              size={36}
              back={C.greySoft}
              label={t('Remove {name}', { name })}
              onPress={() => onDrop(j)}
            />
          </View>
        );
      })}
      {shown.map((l) => (
        <View key={l.id} style={row} testID="scanned-row">
          <Txt style={{ flex: 1 }} w={600} numberOfLines={2}>
            {l.name}
          </Txt>
          <Txt w={800}>{won(l.lineTotal)}</Txt>
          <IconBtn
            name="minus"
            size={36}
            back={C.greySoft}
            disabled={busy}
            testID="scanned-remove"
            label={
              l.scaleLabel || l.quantity <= 1
                ? t('Remove {name}', { name: l.name })
                : t('One less {name}', { name: l.name })
            }
            onPress={() => onRemoveOne(l)}
          />
          {/* A weighed pack is never multiplied: the next one is scanned. */}
          <Txt w={700} center style={{ minWidth: hasPlus(l) ? 24 : 68 }} testID="scanned-qty">
            {hasPlus(l) ? l.quantity : t('weighed')}
          </Txt>
          {hasPlus(l) ? (
            <IconBtn
              name="plus"
              size={36}
              back={C.greySoft}
              disabled={l.quantity >= MOST_OF_ONE}
              testID="scanned-add"
              label={t('One more {name}', { name: l.name })}
              onPress={() => onAddOne(l)}
            />
          ) : null}
        </View>
      ))}
      {lines.length > 5 ? (
        <View style={{ alignItems: 'center', paddingVertical: 8 }}>
          <LinkBtn
            label={all ? t('Show less') : t('Show all {n}', { n: lines.length })}
            onPress={() => setAll((v) => !v)}
          />
        </View>
      ) : null}
    </Card>
  );
}

/** A guest sees prices in the store this phone opened last; buying asks to sign in. */
function GuestScan() {
  const storeId = useChosenStore();
  const space = useTabSpace();
  if (!storeId)
    return (
      <Page bottom={space}>
        <GuestWelcome />
      </Page>
    );
  return <GuestInStore key={storeId} storeId={storeId} />;
}

function GuestInStore({ storeId }: { storeId: string }) {
  const space = useTabSpace();
  const base = storePath(storeId, true);
  const page = useLoad<StorePage>(base);
  useShowDeals(page.data);
  const catalog = useScanCatalog(storeId, true);
  const [seen, setSeen] = useState<{ name: string; price: number | null; was: number | null }>();
  const [problem, setProblem] = useState<string | null>(null);
  const onCode = (code: string, meta: ScanMeta) => {
    setProblem(null);
    const hit = matchCode(catalog, code);
    if (hit) {
      setSeen({
        name: hit.name,
        price: hit.price === null ? null : hit.price * hit.unitsPerScan,
        was: null,
      });
      return;
    }
    api
      .get<Product>(`${base}/barcodes/${encodeURIComponent(code.trim().slice(0, 64))}`)
      .then((c) => setSeen({ name: c.name, price: c.price, was: c.was }))
      .catch((e: unknown) => {
        bad();
        setSeen(undefined);
        setProblem(scanProblem(e, null, code));
        if (unregisteredAnswer(e)) void reportUnregistered(storeId, code, meta, e, true);
      });
  };
  return (
    <Page bottom={space} testID="guest-scan">
      <Scanner onCode={onCode} known={(c) => knownCode(catalog, c)} />
      <StoreHelp storeId={storeId} store={page.data?.store ?? null} guest />
      {problem ? <Notice kind="error">{problem}</Notice> : null}
      {seen ? (
        <Card testID="guest-price">
          <Row between>
            <View style={{ flex: 1 }}>
              <Txt w={700}>{seen.name}</Txt>
              <Row>
                <Txt size={20} w={800}>
                  {seen.price === null ? t('No price yet') : won(seen.price)}
                </Txt>
                {seen.was ? (
                  <Muted style={{ textDecorationLine: 'line-through' }}>{won(seen.was)}</Muted>
                ) : null}
              </Row>
            </View>
            <Btn small kind="ghost" label={t('Add')} onPress={() => askToSignIn.fire()} />
          </Row>
        </Card>
      ) : null}
      <Loaded state={page}>
        {(p) => (
          <>
            {p.menu.length ? (
              <>
                <H2>{t('Menu')}</H2>
                <ProductGrid items={p.menu} onAdd={() => askToSignIn.fire()} />
              </>
            ) : null}
            {p.appSales.length ? (
              <>
                <H2>{t('App-only prices')}</H2>
                <ProductGrid items={p.appSales} />
              </>
            ) : null}
          </>
        )}
      </Loaded>
      <Card>
        <Txt>{t('You are looking around as a guest. Scan anything to see its price.')}</Txt>
        <Btn label={t('Create an account or sign in to buy')} onPress={() => askToSignIn.fire()} />
      </Card>
    </Page>
  );
}

/** Which store the client is in, or why HayPay cannot tell. The phone is asked only after a yes. */
function HereNote({ state, onAsk }: { state: HereState; onAsk: () => void }) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'ask')
    return (
      <Card testID="here-ask">
        <Row>
          <Icon name="pin" color={C.main} />
          <Txt w={700} style={{ flex: 1 }}>
            {t('Let HayPay find the store you are in')}
          </Txt>
        </Row>
        <Muted>
          {t(
            'It looks once when you open Scan or Map, never in the background, and keeps nothing.',
          )}
        </Muted>
        <Btn small label={t('Use my location')} onPress={onAsk} testID="here-allow" />
      </Card>
    );
  if (state.kind === 'checking') return <Muted>{t('Checking which store you are in…')}</Muted>;
  const again = <LinkBtn label={t('Check again')} onPress={onAsk} testID="here-again" />;
  if (state.kind === 'denied')
    return (
      <Notice testID="here-denied">
        <Txt size={14} color={C.goldInk}>
          {t(
            'Location is off for HayPay. Stores that let you scan only inside need it: allow location, then check again.',
          )}
        </Txt>
        <Row between>
          <LinkBtn label={t('Open phone settings')} onPress={() => void Linking.openSettings()} />
          {again}
        </Row>
      </Notice>
    );
  if (state.kind === 'unavailable')
    return (
      <Row wrap>
        <Muted>{t('Could not tell which store you are in.')}</Muted>
        {again}
      </Row>
    );
  const { result: r } = state;
  if (!r.store)
    return (
      <Row wrap>
        <Muted>{t('You are not inside a store right now.')}</Muted>
        {again}
      </Row>
    );
  if (!r.usesHayPay)
    return (
      <Notice>
        {t(
          'You are at {name}. This store doesn’t use HayPay yet, so you cannot scan here for now.',
          { name: r.store.name },
        )}
      </Notice>
    );
  return (
    <Notice kind="ok" testID="here-found">
      {r.newlyJoined
        ? t('You are at {name}. You are now connected to it, so you can scan here.', {
            name: r.store.name,
          })
        : t('You are at {name}.', { name: r.store.name })}
    </Notice>
  );
}
