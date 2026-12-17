'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { AuthButtons, GuestWelcome } from '../../../components/guest';
import { Welcome } from '../../../components/welcome';
import { Directions } from '../../../components/directions';
import { NearMe, type NearItem } from '../../../components/near-me';
import { PlaceCard, PlaceFilter, useHalalPlaces } from '../../../components/place-card';
import { type HalalPlace, withoutHayPayStores } from '../../../lib/halal-places';
import { Icon } from '../../../components/icons';
import { type MapStore, type Near, StoresMap, located } from '../../../components/stores-map';
import { Loaded } from '../../../components/ui';
import { get } from '../../../lib/api';
import { count } from '../../../lib/format';
import { storePath } from '../../../lib/guest';
import { t } from '../../../lib/i18n';
import { useSession } from '../../../lib/session';
import { lastStore } from '../../../lib/store-choice';
import type { StorePage, StoreRow } from '../../../lib/types';
import { useUnread } from '../../../lib/unread';
import { useLoad } from '../../../lib/use-load';

/** MANUAL C3: the stores this client joined, last visited first. */
export default function Stores() {
  return useSession().guest ? <GuestStores /> : <MemberStores />;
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
  const [place, setPlace] = useState<HalalPlace | null>(null);
  const near = useNear();
  const router = useRouter();
  if (!id || (state.error && !state.data)) return <GuestWelcome />;
  const stores = state.data ? [state.data.store] : [];
  return (
    <div className="stack stores-on-map">
      <StoresMap
        stores={stores}
        places={withoutHayPayStores(halal.visible, stores)}
        onPlace={setPlace}
        near={near.near}
        onNear={(nid) => {
          const i = near.find(nid);
          if (i?.store) router.push(`/app/stores/${i.store.id}`);
          else if (i?.place) setPlace(i.place);
        }}
      />
      <section className="map-panel stack" data-testid="map-panel">
        <PlaceFilter {...halal} />
        <NearMe
          stores={stores}
          places={halal.places}
          onShow={near.show}
          onPick={(i) => {
            if (i.store) router.push(`/app/stores/${i.store.id}`);
            else if (i.place) setPlace(i.place);
          }}
        />
        {place ? <PlaceCard place={place} onClose={() => setPlace(null)} /> : null}
        <h1 className="map-panel-label">{t('Your current store')}</h1>
        <Loaded state={state}>
          {(p) =>
            p ? (
              <div className="list" data-testid="store-list">
                <Link
                  href={`/app/stores/${p.store.id}`}
                  className="list-row"
                  data-testid="store-row"
                >
                  <Icon name="store" />
                  <span className="grow">
                    <strong>{p.store.name}</strong>
                    {p.store.address ? (
                      <span className="muted small"> · {p.store.address}</span>
                    ) : null}
                  </span>
                  <Icon name="right" />
                </Link>
              </div>
            ) : null
          }
        </Loaded>
        <span className="muted small">
          {t('Sign in to see every store you joined, your coupons and your transfers.')}
        </span>
        <div className="row map-panel-auth">
          <AuthButtons next="/app/stores" />
        </div>
      </section>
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
  const [picked, setPicked] = useState<AnyStore | null>(null);
  const halal = useHalalPlaces();
  const [place, setPlace] = useState<HalalPlace | null>(null);
  const unread = useUnread();
  const near = useNear();
  const router = useRouter();
  const [listOpen, setListOpen] = useState(false);
  const others = (all.data?.stores ?? []).filter((s) => !s.joined);
  // Decided 2026-12-10 (owner): no store yet → a welcome, not an empty list. Since 2026-12-16 the
  // map shows every store, so the welcome stays only when there is no store on the map either.
  if (state.data && state.data.stores.length === 0 && all.data && others.length === 0)
    return <Welcome />;
  /** Near me's row, or its ring on the map: a joined store opens, others show their card. */
  const pick = (i: NearItem) => {
    if (i.store && i.store.joined !== false) {
      router.push(`/app/stores/${i.store.id}`);
      return;
    }
    if (i.store) {
      setPlace(null);
      setPicked(others.find((o) => o.id === i.store!.id) ?? null);
      return;
    }
    if (i.place) {
      setPicked(null);
      setPlace(i.place);
    }
  };
  const mapStores = [...(state.data?.stores ?? []), ...others];
  // Decided 2026-12-15 (owner): the stores float on a map of where they are.
  return (
    <div className="stack stores-on-map">
      <StoresMap
        stores={mapStores}
        near={near.near}
        onNear={(nid) => {
          const i = near.find(nid);
          if (i) pick(i);
        }}
        onOther={(s) => {
          setPlace(null);
          setPicked(others.find((o) => o.id === s.id) ?? null);
        }}
        places={withoutHayPayStores(halal.visible, all.data?.stores ?? state.data?.stores ?? [])}
        onPlace={(p) => {
          setPicked(null);
          setPlace(p);
        }}
      />
      <section className="map-panel stack" data-testid="map-panel">
        <PlaceFilter {...halal} />
        <NearMe stores={mapStores} places={halal.places} onShow={near.show} onPick={pick} />
        {picked ? <OtherStore store={picked} onClose={() => setPicked(null)} /> : null}
        {place ? <PlaceCard place={place} onClose={() => setPlace(null)} /> : null}
        <Loaded
          state={state}
          isEmpty={(d) => d.stores.length === 0}
          empty={t(
            'You have not joined a store yet. Go to a store on the map that uses HayPay and tap Scan inside: you are connected by yourself.',
          )}
        >
          {({ stores }) => {
            // Decided 2026-12-17 (owner): the store in use first; the rest fold away so the
            // panel stays small with 10 to 15 stores.
            const current = stores.find((s) => s.id === lastStore()) ?? stores[0]!;
            return (
              <>
                <h1 className="map-panel-label">{t('Your current store')}</h1>
                <Link
                  href={`/app/stores/${current.id}`}
                  className="list-row current-store"
                  data-testid="current-store"
                >
                  <StoreLogo store={current} />
                  <span className="grow">
                    <strong>{current.name}</strong>
                    {unread.of(current.id) > 0 ? (
                      <span className="pill ok">
                        {t('{n} new messages', { n: unread.of(current.id) })}
                      </span>
                    ) : null}
                  </span>
                  <Icon name="right" />
                </Link>
                <button
                  type="button"
                  className="connected-toggle"
                  aria-expanded={listOpen}
                  aria-controls="connected-stores"
                  onClick={() => setListOpen((o) => !o)}
                  data-testid="connected-toggle"
                >
                  {t('Your connected stores ({n})', { n: stores.length })}
                  <Icon name={listOpen ? 'down' : 'right'} size={16} />
                </button>
                {listOpen ? (
                  <div
                    className="list connected-list"
                    id="connected-stores"
                    data-testid="store-list"
                  >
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
                          {unread.of(s.id) > 0 ? (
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
                ) : null}
              </>
            );
          }}
        </Loaded>
      </section>
    </div>
  );
}

function StoreLogo({ store }: { store: { logoUrl?: string | null } }) {
  return store.logoUrl ? (
    <img src={store.logoUrl} alt="" width={36} height={36} className="app-bar-store-logo" />
  ) : (
    <Icon name="store" />
  );
}

/** Near me's places on the map, and its rows by id (for a tapped ring). */
function useNear() {
  const [near, setNear] = useState<Near | null>(null);
  const [items, setItems] = useState<NearItem[]>([]);
  return {
    near,
    show: (n: Near | null, list: NearItem[]) => {
      setNear(n);
      setItems(list);
    },
    find: (id: string) => items.find((i) => i.id === id),
  };
}

/**
 * Decided 2026-12-16 (owner): a store the client has not joined, tapped on the map. A HayPay store
 * connects them by itself when they tap Scan inside it; another store does not use HayPay yet.
 */
function OtherStore({ store, onClose }: { store: AnyStore; onClose: () => void }) {
  return (
    <div className="map-other" data-testid="other-store" role="status">
      <div className="map-other-head">
        <span>
          <strong>{store.name}</strong>
          {store.address ? <span className="muted small"> · {store.address}</span> : null}
        </span>
        <button type="button" className="link" onClick={onClose} aria-label={t('Close')}>
          ✕
        </button>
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
