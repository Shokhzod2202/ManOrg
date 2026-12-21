'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { AuthButtons, GuestWelcome } from '../../../components/guest';
import { Welcome } from '../../../components/welcome';
import { Directions } from '../../../components/directions';
import { NearMe, type NearItem } from '../../../components/near-me';
import { BackToList, PlaceCard, useHalalPlaces } from '../../../components/place-card';
import { type HalalPlace, withoutHayPayStores } from '../../../lib/halal-places';
import { Icon } from '../../../components/icons';
import {
  type MapStore,
  type Near,
  type NearPoint,
  StoresMap,
  located,
} from '../../../components/stores-map';
import { Loaded } from '../../../components/ui';
import { get } from '../../../lib/api';
import { count } from '../../../lib/format';
import { storePath } from '../../../lib/guest';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { useHere } from '../../../lib/here';
import { lastStore, rememberStore } from '../../../lib/store-choice';
import type { StorePage, StoreRow } from '../../../lib/types';
import { useUnread } from '../../../lib/unread';
import { useLoad } from '../../../lib/use-load';

/** MANUAL C3: the stores this client joined, last visited first. */
export default function Stores() {
  return useSession().guest ? <GuestStores /> : <MemberStores />;
}

/**
 * Decided 2026-12-19 (owner): what is open in the panel. A store or place chosen in Near me or on
 * the map shows its card (instead of the list) and the map flies to it.
 */
type Chosen = (
  | { kind: 'mine'; point: NearPoint; store: MapStore & { address?: string | null } }
  | { kind: 'other'; point: NearPoint; store: AnyStore }
  | { kind: 'place'; point: NearPoint; place: HalalPlace }
) & {
  /** Chosen from the Near me list or a search, so its card goes Back to it. */
  fromList?: boolean;
};

function pointOf(i: NearItem): NearPoint {
  return { id: i.id, name: i.name, lat: i.lat, lng: i.lng };
}

/**
 * Decided 2026-12-19 (owner): the panel on top of the map: Near me with
 * Stores, Restaurants and Mosques beside it, then the list or the chosen place's card. It folds to
 * the Near me row so the map can be seen.
 */
function MapPanel({
  halal,
  stores,
  near,
  onPick,
  detail,
  detailKey,
  children,
}: {
  halal: ReturnType<typeof useHalalPlaces>;
  stores: MapStore[];
  near: ReturnType<typeof useNear>;
  onPick: (i: NearItem) => void;
  detail: ReactNode;
  /** Which place the card is about; a newly chosen place opens a folded panel. */
  detailKey: string | null;
  children?: ReactNode;
}) {
  const [folded, setFolded] = useState(false);
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (detailKey !== lastKey) {
    setLastKey(detailKey);
    if (detailKey && folded) setFolded(false);
  }
  return (
    <section
      className={`map-panel stack${folded ? ' folded' : ''}`}
      data-testid="map-panel"
      data-folded={folded}
    >
      <NearMe
        stores={stores}
        places={halal.places}
        onShow={near.show}
        onPick={onPick}
        detail={detail}
        collapsed={folded}
        end={
          <button
            type="button"
            className="map-fold"
            aria-expanded={!folded}
            aria-label={folded ? t('Open the panel') : t('Fold the panel')}
            title={folded ? t('Open the panel') : t('Fold the panel')}
            onClick={() => setFolded((f) => !f)}
            data-testid="map-fold"
          >
            <Icon name={folded ? 'down' : 'up'} size={18} />
          </button>
        }
      />
      {folded ? null : children}
    </section>
  );
}

/**
 * Decided 2026-12-19 (owner): the store in use is a small button at the bottom left of the map,
 * with its logo. It opens a small card about the store and the list of connected stores.
 */
function CurrentStoreButton({
  current,
  stores,
  unread,
  children,
}: {
  current: { id: string; name: string; address?: string | null; logoUrl?: string | null };
  stores: StoreRow[];
  unread?: ReturnType<typeof useUnread>;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const news = unread ? stores.reduce((n, s) => n + unread.of(s.id), 0) : 0;
  const basket = stores.find((s) => s.id === current.id)?.basketCount ?? 0;
  return (
    <div className="current-store-float" data-testid="current-store-float">
      {open ? (
        <div className="current-store-card" role="dialog" aria-label={t('Your current store')}>
          <div className="map-other-head">
            <span className="map-panel-label">{t('Your current store')}</span>
            <button
              type="button"
              className="link"
              onClick={() => setOpen(false)}
              aria-label={t('Close')}
            >
              ✕
            </button>
          </div>
          <Link
            href={`/app/stores/${current.id}`}
            className="list-row current-store"
            data-testid="current-store"
          >
            <StoreLogo store={current} />
            <span className="grow">
              <strong>{current.name}</strong>
              {current.address ? <span className="muted small"> · {current.address}</span> : null}
              {unread && unread.of(current.id) > 0 ? (
                <span className="pill ok">
                  {t('{n} new messages', { n: unread.of(current.id) })}
                </span>
              ) : null}
              {basket > 0 ? <span className="pill warn">{count(basket, 'item')}</span> : null}
            </span>
            <Icon name="right" />
          </Link>
          {stores.length > 1 ? (
            <>
              <span className="map-panel-label">
                {t('Your connected stores ({n})', { n: stores.length })}
              </span>
              <div className="list connected-list" data-testid="store-list">
                {stores.map((s) => (
                  <Link
                    key={s.id}
                    href={`/app/stores/${s.id}`}
                    className="list-row"
                    data-testid="store-row"
                  >
                    <StoreLogo store={s} />
                    <span className="grow">
                      <strong>{s.name}</strong>
                      {s.address ? <span className="muted small"> · {s.address}</span> : null}
                      {unread && unread.of(s.id) > 0 ? (
                        <span className="pill ok" data-testid="store-unread">
                          {t('{n} new messages', { n: unread.of(s.id) })}
                        </span>
                      ) : null}
                      {s.basketCount > 0 ? (
                        <span className="pill warn">{count(s.basketCount, 'item')}</span>
                      ) : null}
                    </span>
                    <Icon name="right" />
                  </Link>
                ))}
              </div>
            </>
          ) : null}
          {children}
        </div>
      ) : null}
      <button
        type="button"
        className="current-store-button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-testid="current-store-button"
      >
        <StoreLogo store={current} size={28} />
        <span>{t('Your current store')}</span>
        {news > 0 ? <span className="current-store-news" aria-label={t('New messages')} /> : null}
      </button>
    </div>
  );
}

/**
 * Decided 2026-12-15 (owner, guest mode): a guest has no list of joined stores, so the tab shows
 * the store this phone opened last (from its public page). With none, a welcome on how to open
 * one. There is no public list of stores yet.
 */
function GuestStores() {
  const [id] = useState(() => lastStore());
  const state = useLoad(
    () => (id ? get<StorePage>(storePath(id, true)) : Promise.resolve(null)),
    [id],
  );
  const halal = useHalalPlaces();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const near = useNear(() => setChosen(null));
  if (!id || (state.error && !state.data)) return <GuestWelcome />;
  const stores: MapStore[] = state.data ? [state.data.store] : [];
  const pick = (i: NearItem) => {
    if (i.store) setChosen({ kind: 'mine', point: pointOf(i), store: i.store, fromList: true });
    else if (i.place)
      setChosen({ kind: 'place', point: pointOf(i), place: i.place, fromList: true });
  };
  const close = () => setChosen(null);
  const back = chosen?.fromList ?? false;
  return (
    <div className="stack stores-on-map">
      <StoresMap
        stores={stores}
        places={withoutHayPayStores(halal.places, stores)}
        onPlace={(p) =>
          setChosen({
            kind: 'place',
            point: { id: p.id, name: p.name, lat: p.lat, lng: p.lng },
            place: p,
          })
        }
        near={near.near}
        focus={chosen?.point ?? null}
      />
      <MapPanel
        halal={halal}
        stores={stores}
        near={near}
        onPick={pick}
        detailKey={chosen?.point.id ?? null}
        detail={
          chosen?.kind === 'place' ? (
            <PlaceCard place={chosen.place} onClose={close} back={back} />
          ) : chosen ? (
            <MyStoreCard store={chosen.store} onClose={close} back={back} />
          ) : null
        }
      >
        <Loaded state={state}>{() => null}</Loaded>
      </MapPanel>
      {state.data ? (
        <CurrentStoreButton current={state.data.store} stores={[]}>
          <span className="muted small">
            {t('Sign in to see every store you joined, your coupons and your transfers.')}
          </span>
          <div className="row map-panel-auth">
            <AuthButtons next="/app/stores" />
          </div>
        </CurrentStoreButton>
      ) : null}
    </div>
  );
}

/** Decided 2026-12-16 (owner): every store on the map, joined or not. */
interface AnyStore extends MapStore {
  address: string | null;
  usesHayPay: boolean;
  joined: boolean;
}

function MemberStores() {
  const state = useLoad(() => get<{ stores: StoreRow[] }>('/client/stores'));
  const all = useLoad(() => get<{ stores: AnyStore[] }>('/client/map'));
  const halal = useHalalPlaces();
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const unread = useUnread();
  const near = useNear(() => setChosen(null));
  const joinedHere = useJoinHere(state.reload, all.reload);
  const others = (all.data?.stores ?? []).filter((s) => !s.joined);
  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty list. Since 2026-12-16 the
  // map shows every store, so the welcome stays only when there is no store on the map either.
  if (state.data && state.data.stores.length === 0 && all.data && others.length === 0)
    return <Welcome />;
  const mine = state.data?.stores ?? [];
  /** Near me's row, or its ring on the map: its card shows and the map flies to it. */
  const pick = (i: NearItem) => {
    const point = pointOf(i);
    if (i.store && i.store.joined !== false) {
      const row = mine.find((s) => s.id === i.store!.id);
      setChosen({ kind: 'mine', point, store: row ?? i.store, fromList: true });
      return;
    }
    if (i.store) {
      const other = others.find((o) => o.id === i.store!.id);
      if (other) setChosen({ kind: 'other', point, store: other, fromList: true });
      return;
    }
    if (i.place) setChosen({ kind: 'place', point, place: i.place, fromList: true });
  };
  const close = () => setChosen(null);
  const back = chosen?.fromList ?? false;
  const mapStores = [...mine, ...others];
  const current = mine.find((s) => s.id === lastStore()) ?? mine[0];
  // Decided 2026-12-15 (owner): the stores float on a map of where they are.
  return (
    <div className="stack stores-on-map">
      <StoresMap
        stores={mapStores}
        near={near.near}
        onOther={(s) => {
          const other = others.find((o) => o.id === s.id);
          if (other && located(other))
            setChosen({
              kind: 'other',
              point: { id: other.id, name: other.name, lat: other.latitude, lng: other.longitude },
              store: other,
            });
        }}
        places={withoutHayPayStores(halal.places, all.data?.stores ?? mine)}
        onPlace={(p) =>
          setChosen({
            kind: 'place',
            point: { id: p.id, name: p.name, lat: p.lat, lng: p.lng },
            place: p,
          })
        }
        focus={chosen?.point ?? null}
      />
      <MapPanel
        halal={halal}
        stores={mapStores}
        near={near}
        onPick={pick}
        detailKey={chosen?.point.id ?? null}
        detail={
          chosen?.kind === 'place' ? (
            <PlaceCard place={chosen.place} onClose={close} back={back} />
          ) : chosen?.kind === 'other' ? (
            <OtherStore store={chosen.store} onClose={close} back={back} />
          ) : chosen ? (
            <MyStoreCard store={chosen.store} onClose={close} back={back} />
          ) : null
        }
      >
        {joinedHere ? (
          <div className="notice ok" role="status" data-testid="here-joined">
            {t('You are at {name}. You are now connected to it, so you can scan here.', {
              name: joinedHere,
            })}
          </div>
        ) : null}
        <Loaded
          state={state}
          isEmpty={(d) => d.stores.length === 0}
          empty={t(
            'You have not joined a store yet. Go to a store on the map that uses HayPay and tap Scan inside: you are connected by yourself.',
          )}
        >
          {() => null}
        </Loaded>
      </MapPanel>
      {current ? <CurrentStoreButton current={current} stores={mine} unread={unread} /> : null}
    </div>
  );
}

function StoreLogo({
  store,
  size = 36,
}: {
  store: { logoUrl?: string | null; name?: string };
  size?: number;
}) {
  return store.logoUrl ? (
    <img
      src={store.logoUrl}
      alt=""
      width={size}
      height={size}
      className="app-bar-store-logo"
      style={{ width: size, height: size }}
    />
  ) : (
    <Icon name="store" />
  );
}

/**
 * Decided 2026-12-21 (owner): opening the Map tab also finds the store the client is standing in
 * (within that store's own radius, 40 m unless the store changed it). Inside a HayPay store the
 * client is connected by themselves and it becomes their current store. The location is read once
 * when the tab opens, never in the background. Returns the name of a store just joined.
 */
function useJoinHere(reloadMine: () => Promise<void>, reloadAll: () => Promise<void>) {
  const here = useHere();
  const check = here.check;
  const [joined, setJoined] = useState<string | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void check().then(async (r) => {
      if (!r?.store || !r.usesHayPay) return;
      rememberStore(r.store.id);
      if (!r.newlyJoined) return;
      setJoined(r.store.name);
      await Promise.all([reloadMine(), reloadAll()]);
    });
  }, [check, reloadMine, reloadAll]);
  return joined;
}

/** Near me's places, for the map to fit them. */
function useNear(onClear: () => void) {
  const [near, setNear] = useState<Near | null>(null);
  return {
    near,
    show: (n: Near | null) => {
      setNear(n);
      // A new list, or Near me closed: the card of the place chosen before closes.
      onClear();
    },
  };
}

/**
 * Decided 2026-12-19 (owner): a store the client joined, chosen in Near me: its card, with the way
 * into the store and directions, instead of leaving the map.
 */
function MyStoreCard({
  store,
  onClose,
  back,
}: {
  store: MapStore & { address?: string | null };
  onClose: () => void;
  back: boolean;
}) {
  const address = store.address;
  return (
    <div className="map-other" data-testid="my-store-card" role="status">
      {back ? <BackToList onBack={onClose} /> : null}
      <div className="map-other-head">
        <span className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
          <StoreLogo store={store} size={32} />
          <span>
            <strong>{store.name}</strong>
            {store.address ? <span className="muted small"> · {store.address}</span> : null}
          </span>
        </span>
        {back ? null : (
          <button type="button" className="link" onClick={onClose} aria-label={t('Close')}>
            ✕
          </button>
        )}
      </div>
      <Link href={`/app/stores/${store.id}`} className="btn" data-testid="open-store">
        {t('Open the store')}
      </Link>
      {located(store) ? (
        <Directions
          place={{
            name: store.name,
            latitude: store.latitude,
            longitude: store.longitude,
            address: address ?? null,
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * Decided 2026-12-16 (owner): a store the client has not joined, tapped on the map. A HayPay store
 * connects them by itself when they tap Scan inside it; another store does not use HayPay yet.
 */
function OtherStore({
  store,
  onClose,
  back,
}: {
  store: AnyStore;
  onClose: () => void;
  back: boolean;
}) {
  return (
    <div className="map-other" data-testid="other-store" role="status">
      {back ? <BackToList onBack={onClose} /> : null}
      <div className="map-other-head">
        <span>
          <strong>{store.name}</strong>
          {store.address ? <span className="muted small"> · {store.address}</span> : null}
        </span>
        {back ? null : (
          <button type="button" className="link" onClick={onClose} aria-label={t('Close')}>
            ✕
          </button>
        )}
      </div>
      {store.usesHayPay ? (
        <span className="small">
          <span className="pill ok">{t('Uses HayPay')}</span>{' '}
          {t('Go inside and tap Scan: HayPay connects you to this store by itself.')}
        </span>
      ) : (
        <span className="small">
          <span className="pill">{t('Doesn’t use HayPay yet')}</span>{' '}
          {t('You cannot scan and pay here with HayPay for now.')}
        </span>
      )}
      {located(store) ? (
        <Directions
          place={{
            name: store.name,
            latitude: store.latitude,
            longitude: store.longitude,
            address: store.address,
          }}
        />
      ) : null}
    </div>
  );
}
