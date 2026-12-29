import { useFocusEffect, useRouter } from 'expo-router';
import { type ReactNode, useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, ScrollView, TextInput, View } from 'react-native';
import {
  distanceLabel,
  firstPhone,
  type HalalPlace,
  mark,
  NEAR_M,
  type PlaceKind,
  searchPlaces,
  type StorePage,
  type StoreRow,
  within,
  withoutHayPayStores,
} from '../../src/shared';
import { count, t } from '../../src/lib/i18n';
import { type HereResult, useHere, useOnce, whereAmI } from '../../src/lib/location';
import { useHalalPlaces } from '../../src/lib/places';
import { useSession } from '../../src/lib/session';
import { barChanged, rememberStore, storePath, useChosenStore } from '../../src/lib/store-choice';
import { useUnread } from '../../src/lib/unread';
import { useLoad } from '../../src/lib/use-load';
import { AppBar, StoreLogo } from '../../src/parts/app-bar';
import { AuthButtons } from '../../src/parts/guest';
import { type At, located, type MapStore, PLACE_COLOURS } from '../../src/parts/map-types';
import { Directions } from '../../src/parts/pieces';
import { StoresMap } from '../../src/parts/stores-map';
import { useTabSpace } from '../../src/parts/tab-bar';
import { GuestWelcome } from '../../src/parts/welcome';
import { Icon } from '../../src/ui/icon';
import {
  Btn,
  ErrorNote,
  face,
  IconBtn,
  LinkBtn,
  ListRow,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Txt,
} from '../../src/ui/kit';
import { Sheet } from '../../src/ui/sheet';
import { C } from '../../src/ui/theme';

type NearKind = 'stores' | 'restaurants' | 'mosques';
const KINDS: [NearKind, string][] = [
  ['stores', mark('Stores')],
  ['restaurants', mark('Restaurants')],
  ['mosques', mark('Mosques')],
];
const ONE: Record<PlaceKind, string> = {
  shop: mark('Halal shop'),
  restaurant: mark('Halal restaurant'),
  cis: mark('Russian/Uzbek shop'),
  mosque: mark('Mosque'),
};

/** A row of Near me or of a search: a HayPay store or a place from the halal shops map. */
interface Item extends At {
  id: string;
  name: string;
  metres?: number;
  store?: MapStore;
  place?: HalalPlace;
}
const fromStore = (s: MapStore & { latitude: number; longitude: number }): Item => ({
  id: `store:${s.id}`,
  name: s.name,
  lat: s.latitude,
  lng: s.longitude,
  store: s,
});
const fromPlace = (p: HalalPlace): Item => ({
  id: p.id,
  name: p.name,
  lat: p.lat,
  lng: p.lng,
  place: p,
});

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
    <Around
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
    <Around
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

/** The map with Near me on top of it, the chosen place's card, and the store in use below. */
function Around({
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
  const space = useTabSpace();
  const halal = useHalalPlaces();
  const places = useMemo(() => withoutHayPayStores(halal, stores), [halal, stores]);
  const [me, setMe] = useState<At | null>(null);
  const [kind, setKind] = useState<NearKind | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'locating' | 'denied' | 'failed' | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Item | null>(null);
  const [focus, setFocus] = useState<At | null>(null);
  const [fit, setFit] = useState<At[] | null>(null);
  const [folded, setFolded] = useState(false);
  const [covered, setCovered] = useState(0);

  const pick = (i: Item) => {
    setChosen(i);
    setFolded(false);
    setFocus({ lat: i.lat, lng: i.lng });
  };
  const find = async (): Promise<At | null> => {
    if (me) return me;
    setStatus('locating');
    const p = await whereAmI(true);
    if (!p || p === 'ask' || p === 'denied') {
      setStatus(p === 'denied' ? 'denied' : 'failed');
      return null;
    }
    setStatus(null);
    setMe(p);
    return p;
  };
  const show = async (k: NearKind) => {
    setKind(k);
    setItems(null);
    setChosen(null);
    setQuery(null);
    setFolded(false);
    const at = await find();
    if (!at) return;
    const pool =
      k === 'mosques'
        ? places.filter((p) => p.kind === 'mosque').map(fromPlace)
        : k === 'restaurants'
          ? places.filter((p) => p.kind === 'restaurant').map(fromPlace)
          : [
              ...stores.filter(located).map(fromStore),
              ...places.filter((p) => p.kind === 'shop' || p.kind === 'cis').map(fromPlace),
            ];
    const found = within(at, pool, NEAR_M);
    setItems(found);
    setFit(found.length ? found : null);
    if (!found.length) setFocus({ ...at });
  };
  const closeNear = () => {
    setOpen(false);
    setKind(null);
    setItems(null);
    setStatus(null);
    setChosen(null);
  };
  const found = useMemo(
    () =>
      query?.trim()
        ? searchPlaces<Item>(
            query,
            [...stores.filter(located).map(fromStore), ...places.map(fromPlace)],
            me,
          )
        : [],
    [query, stores, places, me],
  );
  const list = query !== null ? found : items;
  const counted =
    kind === 'stores'
      ? t('{n} stores within 5 km', { n: items?.length })
      : kind === 'restaurants'
        ? t('{n} restaurants within 5 km', { n: items?.length })
        : t('{n} mosques within 5 km', { n: items?.length });
  const none =
    kind === 'stores'
      ? t('No stores within 5 km.')
      : kind === 'restaurants'
        ? t('No restaurants within 5 km.')
        : t('No mosques within 5 km.');

  return (
    <View style={{ flex: 1 }}>
      <StoresMap
        stores={stores}
        places={places}
        me={me}
        focus={focus}
        fit={fit}
        covered={{ top: covered, bottom: space + 40 }}
        onStore={(s) => (located(s) ? pick(fromStore(s)) : undefined)}
        onPlace={(p) => pick(fromPlace(p))}
      />
      <View
        testID="map-panel"
        onLayout={(e) => setCovered(e.nativeEvent.layout.height + 10)}
        style={{
          position: 'absolute',
          top: 10,
          left: 10,
          right: 10,
          maxWidth: 520,
          maxHeight: '62%',
          backgroundColor: C.card,
          borderRadius: 22,
          padding: 8,
          gap: 6,
          boxShadow: '0 4px 18px rgba(16,24,40,.16)',
        }}
      >
        {query === null ? (
          <Row gap={4}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flex: 1 }}
              contentContainerStyle={{ gap: 6, alignItems: 'center' }}
              keyboardShouldPersistTaps="handled"
            >
              <Chip
                on={open}
                label={open ? '' : t('Near me')}
                a11y={t('Near me')}
                icon
                onPress={() => (open ? closeNear() : setOpen(true))}
                testID="near-me-toggle"
              />
              {open
                ? KINDS.map(([k, label]) => (
                    <Chip
                      key={k}
                      on={kind === k}
                      label={t(label)}
                      onPress={() => void show(k)}
                      testID={`near-${k}`}
                    />
                  ))
                : null}
            </ScrollView>
            <IconBtn
              name="search"
              label={t('Search by name')}
              onPress={() => {
                setChosen(null);
                setFolded(false);
                setQuery('');
              }}
              testID="map-search-open"
            />
            {chosen || list ? (
              <IconBtn
                name={folded ? 'down' : 'up'}
                label={folded ? t('Open the panel') : t('Fold the panel')}
                onPress={() => setFolded((f) => !f)}
                testID="map-fold"
              />
            ) : null}
          </Row>
        ) : (
          <Row gap={4}>
            <TextInput
              autoFocus
              value={query}
              onChangeText={(v) => {
                setChosen(null);
                setQuery(v);
              }}
              placeholder={t('Search by name')}
              placeholderTextColor="#7c8f87"
              accessibilityLabel={t('Search by name')}
              returnKeyType="search"
              testID="map-search-input"
              style={{
                flex: 1,
                height: 44,
                borderRadius: 22,
                paddingHorizontal: 16,
                backgroundColor: C.greySoft,
                ...face(500),
                fontSize: 16,
                color: C.ink,
              }}
            />
            <IconBtn
              name="close"
              label={t('Close search')}
              onPress={() => {
                setQuery(null);
                setChosen(null);
              }}
              testID="map-search-close"
            />
          </Row>
        )}
        {folded ? null : chosen ? (
          <ScrollView style={{ flexGrow: 0 }}>
            <Chosen item={chosen} back={Boolean(list?.length)} onClose={() => setChosen(null)} />
          </ScrollView>
        ) : (
          <>
            {note}
            {status === 'locating' ? <Muted>{t('Finding where you are…')}</Muted> : null}
            {status === 'denied' ? (
              <View testID="near-denied" style={{ gap: 6 }}>
                <Muted>
                  {t('Allow location for HayPay in your phone settings to see places near you.')}
                </Muted>
                <LinkBtn
                  label={t('Open phone settings')}
                  onPress={() => void Linking.openSettings()}
                />
              </View>
            ) : null}
            {status === 'failed' ? (
              <Muted>
                {t('Could not find where you are. Try again outside or with Wi-Fi on.')}
              </Muted>
            ) : null}
            {query === null && items ? (
              <Muted testID="near-count">{items.length ? counted : none}</Muted>
            ) : null}
            {query?.trim() && !found.length ? (
              <Muted testID="map-search-empty">{t('No place with that name.')}</Muted>
            ) : null}
            {list?.length ? (
              <FlatList
                testID={query === null ? 'near-list' : 'map-search-list'}
                data={list}
                keyExtractor={(i) => i.id}
                keyboardShouldPersistTaps="handled"
                style={{ flexGrow: 0 }}
                renderItem={({ item: i, index }) => (
                  <ListRow first={index === 0} onPress={() => pick(i)} testID="near-row">
                    <View
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor: i.place ? PLACE_COLOURS[i.place.kind] : C.green,
                      }}
                    />
                    <Txt w={600} style={{ flex: 1 }} numberOfLines={1}>
                      {i.name}
                    </Txt>
                    {i.store?.usesHayPay || i.store?.joined !== false ? (
                      i.store ? (
                        <Pill kind="ok" label="HayPay" />
                      ) : null
                    ) : null}
                    {i.metres !== undefined ? <Muted>{distanceLabel(i.metres)}</Muted> : null}
                  </ListRow>
                )}
              />
            ) : null}
          </>
        )}
      </View>
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: 12,
          right: 12,
          bottom: space - 8,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
        }}
      >
        {current ? <CurrentStore current={current} mine={mine} sheet={sheet} /> : <View />}
        <IconBtn
          name="pin"
          label={t('Find me')}
          size={48}
          color={C.green}
          back={C.card}
          testID="find-me"
          onPress={() => void find().then((p) => p && setFocus({ ...p }))}
        />
      </View>
    </View>
  );
}

function Chip({
  on,
  label,
  a11y,
  icon,
  onPress,
  testID,
}: {
  on: boolean;
  label: string;
  a11y?: string;
  icon?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      testID={testID}
      style={{
        height: 44,
        minWidth: 44,
        paddingHorizontal: 13,
        borderRadius: 22,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: on ? C.green : C.greenSoft,
      }}
    >
      {icon ? <Icon name="pin" size={18} color={on ? C.white : C.green} /> : null}
      {label ? (
        <Txt size={14} w={700} color={on ? C.white : C.green}>
          {label}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** The chosen store or place: what it is, the way into it, and directions. */
function Chosen({ item, back, onClose }: { item: Item; back: boolean; onClose: () => void }) {
  const router = useRouter();
  const { store: s, place: p } = item;
  const phone = firstPhone(p?.phone);
  const address = s ? (s.address ?? null) : p?.address;
  const links: [string, string | undefined][] = [
    [t('Website'), p?.website],
    ['Instagram', p?.instagram],
    ['Telegram', p?.telegram],
    [t('Menu'), p?.menu],
  ];
  const go = (url: string) => void Linking.openURL(url).catch(() => undefined);
  return (
    <View
      testID={p ? 'place-card' : s?.joined === false ? 'other-store' : 'my-store-card'}
      style={{ gap: 8, paddingHorizontal: 6, paddingBottom: 4 }}
    >
      <Row between style={{ alignItems: 'flex-start' }}>
        <Row style={{ flex: 1 }}>
          {s ? <StoreLogo store={s} /> : null}
          <View style={{ flex: 1 }}>
            <Txt w={800} size={17}>
              {item.name}
            </Txt>
            {p ? (
              <Row gap={6}>
                <View
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 5,
                    backgroundColor: PLACE_COLOURS[p.kind],
                  }}
                />
                <Muted style={{ flex: 1 }}>
                  {t(ONE[p.kind])}
                  {p.about ? ` · ${p.about}` : ''}
                </Muted>
              </Row>
            ) : null}
            {address ? <Muted selectable>{address}</Muted> : null}
            {p?.hours ? <Muted>{p.hours}</Muted> : null}
          </View>
        </Row>
        <IconBtn
          name={back ? 'back' : 'close'}
          label={back ? t('Back to the list') : t('Close')}
          onPress={onClose}
          testID="near-back"
        />
      </Row>
      {p ? (
        <Row wrap gap={16}>
          {phone ? (
            <LinkBtn
              label={`${t('Call')} ${p.phone?.split(',')[0]?.trim() ?? ''}`}
              onPress={() => go(`tel:${phone}`)}
            />
          ) : null}
          {links.map(([label, url]) =>
            url && /^https?:\/\//.test(url) ? (
              <LinkBtn key={label} label={label} onPress={() => go(url)} />
            ) : null,
          )}
        </Row>
      ) : null}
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
      <Directions
        place={{
          name: item.name,
          latitude: item.lat,
          longitude: item.lng,
          address,
          naverPage: p?.naver,
        }}
      />
    </View>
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
