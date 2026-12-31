import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { FlatList, Linking, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Directions } from './directions';
import {
  distanceLabel,
  firstPhone,
  type HalalPlace,
  NEAR_M,
  type PlaceKind,
  searchPlaces,
  within,
  withoutHayPayStores,
} from './halal-places';
import { t } from './i18n';
import { Icon } from './icon';
import { face, IconBtn, LinkBtn, ListRow, Muted, Row, Txt } from './kit';
import { type At, located, type MapStore, PLACE_COLOURS } from './map-types';
import { whereAmI } from './place';
import { app } from './setup';
import { StoresMap } from './stores-map';
import { C } from './theme';
import { useHalalPlaces } from './use-places';

type NearKind = 'stores' | 'restaurants' | 'mosques';
const KINDS: [NearKind, () => string][] = [
  ['stores', () => t('Stores')],
  ['restaurants', () => t('Restaurants')],
  ['mosques', () => t('Mosques')],
];
const ONE: Record<PlaceKind, () => string> = {
  shop: () => t('Halal shop'),
  restaurant: () => t('Halal restaurant'),
  cis: () => t('Russian/Uzbek shop'),
  mosque: () => t('Mosque'),
};

/** A row of Near me or of a search: a HayPay store or a place from the halal shops map. */
export interface MapItem extends At {
  id: string;
  name: string;
  metres?: number;
  store?: MapStore;
  place?: HalalPlace;
}
const fromStore = (s: MapStore & { latitude: number; longitude: number }): MapItem => ({
  id: `store:${s.id}`,
  name: s.name,
  lat: s.latitude,
  lng: s.longitude,
  store: s,
});
const fromPlace = (p: HalalPlace): MapItem => ({
  id: p.id,
  name: p.name,
  lat: p.lat,
  lng: p.lng,
  place: p,
});

export interface NearMapProps {
  /** HayPay's own stores; without them the map shows every other place. */
  stores?: MapStore[];
  /** What covers the bottom of the screen: the tab bar. */
  bottom: number;
  /** Opens where the person is, when the phone already allows it. */
  startHere?: boolean;
  /** Above the list on the panel. */
  note?: ReactNode;
  /** Bottom left, beside "Find me". */
  corner?: ReactNode;
  /** At the end of a row of the list. */
  mark?: (i: MapItem) => ReactNode;
  /** A chosen store's picture, and what stands above the directions on its card. */
  logo?: (s: MapStore) => ReactNode;
  about?: (i: MapItem) => ReactNode;
}
const NONE: MapStore[] = [];

/**
 * Every halal shop, restaurant and mosque on the map, with Near me and the search on top of it and
 * the chosen place's card. Both phone apps show the same one; HayPay adds its own stores.
 */
export function NearMap({
  stores = NONE,
  bottom,
  startHere,
  note,
  corner,
  mark,
  logo,
  about,
}: NearMapProps) {
  const halal = useHalalPlaces();
  const places = useMemo(() => withoutHayPayStores(halal, stores), [halal, stores]);
  const [me, setMe] = useState<At | null>(null);
  const [kind, setKind] = useState<NearKind | null>(null);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<'locating' | 'denied' | 'failed' | null>(null);
  const [items, setItems] = useState<MapItem[] | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [chosen, setChosen] = useState<MapItem | null>(null);
  const [focus, setFocus] = useState<At | null>(null);
  const [fit, setFit] = useState<At[] | null>(null);
  const [folded, setFolded] = useState(false);
  const [covered, setCovered] = useState(0);

  const pick = (i: MapItem) => {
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
  useEffect(() => {
    if (!startHere) return;
    void whereAmI(false).then((p) => {
      if (!p || p === 'ask' || p === 'denied') return;
      setMe(p);
      setFocus({ lat: p.lat, lng: p.lng });
    });
    // Once, when the map opens.
  }, []);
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
        ? searchPlaces<MapItem>(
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
        covered={{ top: covered, bottom: bottom + 40 }}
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
                      label={label()}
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
              placeholderTextColor={C.muted}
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
            <Chosen
              item={chosen}
              back={Boolean(list?.length)}
              onClose={() => setChosen(null)}
              logo={logo}
              about={about}
            />
          </ScrollView>
        ) : (
          <>
            {note}
            {status === 'locating' ? <Muted>{t('Finding where you are…')}</Muted> : null}
            {status === 'denied' ? (
              <View testID="near-denied" style={{ gap: 6 }}>
                <Muted>
                  {t('Allow location for {app} in your phone settings to see places near you.', {
                    app: app().name,
                  })}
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
                        backgroundColor: i.place ? PLACE_COLOURS[i.place.kind] : C.main,
                      }}
                    />
                    <Txt w={600} style={{ flex: 1 }} numberOfLines={1}>
                      {i.name}
                    </Txt>
                    {mark?.(i)}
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
          bottom: bottom - 8,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
        }}
      >
        {corner ?? <View />}
        <IconBtn
          name="pin"
          label={t('Find me')}
          size={48}
          color={C.main}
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
        backgroundColor: on ? C.main : C.mainSoft,
      }}
    >
      {icon ? <Icon name="pin" size={18} color={on ? C.onMain : C.main} /> : null}
      {label ? (
        <Txt size={14} w={700} color={on ? C.onMain : C.main}>
          {label}
        </Txt>
      ) : null}
    </Pressable>
  );
}

/** The chosen store or place: what it is, the way into it, and directions. */
function Chosen({
  item,
  back,
  onClose,
  logo,
  about,
}: {
  item: MapItem;
  back: boolean;
  onClose: () => void;
} & Pick<NearMapProps, 'logo' | 'about'>) {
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
          {s ? logo?.(s) : null}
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
                  {ONE[p.kind]()}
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
      {about?.(item)}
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
