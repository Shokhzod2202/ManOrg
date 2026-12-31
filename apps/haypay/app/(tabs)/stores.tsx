import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import {
  Btn,
  C,
  count,
  ErrorNote,
  Icon,
  ListRow,
  type MapItem,
  type MapStore,
  Muted,
  NearMap,
  Notice,
  Page,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useLoad,
} from '@manorg/app-native';
import type { StorePage, StoreRow } from '../../src/shared';
import { type HereResult, useHere, useOnce } from '../../src/lib/location';
import { useSession } from '../../src/lib/session';
import { barChanged, rememberStore, storePath, useChosenStore } from '../../src/lib/store-choice';
import { useUnread } from '../../src/lib/unread';
import { AppBar, StoreLogo } from '../../src/parts/app-bar';
import { AuthButtons } from '../../src/parts/guest';
import { useTabSpace } from '../../src/parts/tab-bar';
import { GuestWelcome } from '../../src/parts/welcome';

export default function MapTab() {
  const { me } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar />
      {me ? <MemberMap /> : <GuestMap />}
    </View>
  );
}

function GuestMap() {
  const id = useChosenStore();
  const space = useTabSpace();
  const state = useLoad<StorePage>(id ? storePath(id, true) : null);
  const stores = useMemo<MapStore[]>(() => (state.data ? [state.data.store] : []), [state.data]);
  if (!id || (state.error && !state.data))
    return (
      <Page bottom={space}>
        <GuestWelcome />
      </Page>
    );
  return (
    <AroundHayPay
      stores={stores}
      current={stores[0] ?? null}
      mine={[]}
      sheet={(close) => (
        <>
          <Muted>
            {t('Sign in to see every store you joined, your coupons and your transfers.')}
          </Muted>
          <AuthButtons next="/stores" onGo={close} />
        </>
      )}
    />
  );
}

function MemberMap() {
  const state = useLoad<{ stores: StoreRow[] }>('/client/stores');
  const all = useLoad<{ stores: MapStore[] }>('/client/map');
  const chosen = useChosenStore();
  const [joined, setJoined] = useState<string | null>(null);
  const reloadMine = state.reload;
  const reloadAll = all.reload;
  useFocusEffect(useCallback(() => void reloadMine(), [reloadMine]));
  // Opening the map also finds the store the client stands in, once.
  const onFound = useCallback(
    (r: HereResult) => {
      if (!r.store || !r.usesHayPay) return;
      rememberStore(r.store.id);
      if (!r.newlyJoined) return;
      setJoined(r.store.name);
      void reloadMine();
      void reloadAll();
      barChanged.fire();
    },
    [reloadMine, reloadAll],
  );
  const here = useHere(onFound);
  useOnce(() => void here.check(false));

  const mine = useMemo(() => state.data?.stores ?? [], [state.data]);
  const stores = useMemo<MapStore[]>(
    () => [...mine, ...(all.data?.stores ?? []).filter((s) => s.joined === false)],
    [mine, all.data],
  );
  return (
    <AroundHayPay
      stores={stores}
      mine={mine}
      current={mine.find((s) => s.id === chosen) ?? mine[0] ?? null}
      note={
        <>
          <ErrorNote error={state.error} />
          {joined ? (
            <Notice kind="ok" testID="here-joined">
              {t('You are at {name}. You are now connected to it, so you can scan here.', {
                name: joined,
              })}
            </Notice>
          ) : null}
          {state.data && mine.length === 0 ? (
            <Muted>
              {t(
                'You have not joined a store yet. Go to a store on the map that uses HayPay and tap Scan inside: you are connected by yourself.',
              )}
            </Muted>
          ) : null}
        </>
      }
    />
  );
}

/** The map both apps share, with HayPay's own stores and the store in use. */
function AroundHayPay({
  stores,
  mine,
  current,
  note,
  sheet,
}: {
  stores: MapStore[];
  mine: StoreRow[];
  current: MapStore | null;
  note?: ReactNode;
  sheet?: (close: () => void) => ReactNode;
}) {
  return (
    <NearMap
      stores={stores}
      bottom={useTabSpace()}
      note={note}
      corner={current ? <CurrentStore current={current} mine={mine} sheet={sheet} /> : null}
      mark={({ store: s }) =>
        s && (s.usesHayPay || s.joined !== false) ? <Pill kind="ok" label="HayPay" /> : null
      }
      logo={(s) => <StoreLogo store={s} />}
      about={(i) => <OnHayPay item={i} />}
    />
  );
}

/** Whether a chosen store or place takes HayPay, and the way into a joined store. */
function OnHayPay({ item: { store: s, place: p } }: { item: MapItem }) {
  const router = useRouter();
  return (
    <>
      {s && s.joined !== false ? (
        <Btn
          label={t('Open the store')}
          onPress={() => router.push(`/store/${s.id}`)}
          testID="open-store"
        />
      ) : null}
      {s?.joined === false ? (
        <>
          <Row>
            <Pill
              kind={s.usesHayPay ? 'ok' : undefined}
              label={s.usesHayPay ? t('Uses HayPay') : t('Doesn’t use HayPay yet')}
            />
          </Row>
          <Muted>
            {s.usesHayPay
              ? t('Go inside and tap Scan: HayPay connects you to this store by itself.')
              : t('You cannot scan and pay here with HayPay for now.')}
          </Muted>
        </>
      ) : null}
      {p && p.kind !== 'mosque' ? (
        <Row>
          <Pill label={t('Doesn’t use HayPay yet')} />
        </Row>
      ) : null}
    </>
  );
}

/** The store in use, at the bottom of the map; it opens the list of connected stores. */
function CurrentStore({
  current,
  mine,
  sheet,
}: {
  current: MapStore;
  mine: StoreRow[];
  sheet?: (close: () => void) => ReactNode;
}) {
  const router = useRouter();
  const unread = useUnread();
  const [open, setOpen] = useState(false);
  const close = useRef(() => setOpen(false)).current;
  const rows = mine.length
    ? [...mine].sort((a, b) => Number(b.id === current.id) - Number(a.id === current.id))
    : [current];
  return (
    <>
      <Pressable
        testID="current-store-button"
        accessibilityRole="button"
        accessibilityLabel={`${t('Your current store')}: ${current.name}`}
        onPress={() => setOpen(true)}
        style={{
          height: 48,
          maxWidth: '75%',
          borderRadius: 24,
          paddingLeft: 8,
          paddingRight: 16,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          backgroundColor: C.card,
          boxShadow: '0 4px 14px rgba(16,24,40,.16)',
        }}
      >
        <StoreLogo store={current} size={32} />
        <Txt size={14} w={700} numberOfLines={1} style={{ flexShrink: 1 }}>
          {current.name}
        </Txt>
      </Pressable>
      <Sheet open={open} onClose={close}>
        <Txt w={800} size={18}>
          {mine.length > 1
            ? t('Your connected stores ({n})', { n: mine.length })
            : t('Your current store')}
        </Txt>
        <View style={{ backgroundColor: C.card, borderRadius: 18, overflow: 'hidden' }}>
          {rows.map((s, i) => {
            const basket = 'basketCount' in s ? (s as StoreRow).basketCount : 0;
            const news = unread.of(s.id);
            return (
              <ListRow
                key={s.id}
                first={i === 0}
                testID="store-row"
                onPress={() => {
                  close();
                  router.push(`/store/${s.id}`);
                }}
              >
                <StoreLogo store={s} />
                <View style={{ flex: 1, gap: 4 }}>
                  <Txt w={700}>{s.name}</Txt>
                  {s.address ? <Muted numberOfLines={1}>{s.address}</Muted> : null}
                  {news || basket ? (
                    <Row wrap>
                      {news ? <Pill kind="ok" label={t('{n} new messages', { n: news })} /> : null}
                      {basket ? <Pill kind="warn" label={count(basket, 'item')} /> : null}
                    </Row>
                  ) : null}
                </View>
                <Icon name="right" />
              </ListRow>
            );
          })}
        </View>
        {sheet?.(close)}
      </Sheet>
    </>
  );
}
