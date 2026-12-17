'use client';
import { useState } from 'react';
import {
  distanceLabel,
  type HalalPlace,
  loadMosques,
  NEAR_COUNT,
  nearest,
  withoutHayPayStores,
} from '../lib/halal-places';
import { t } from '../lib/i18n';
import { mark } from '../lib/mark';
import { located, type MapStore, type Near, PLACE_COLOURS } from './stores-map';

export type NearKind = 'stores' | 'restaurants' | 'mosques';

/** One row of Near me: a HayPay store or a place from the halal shops map (or a mosque). */
export interface NearItem {
  id: string;
  name: string;
  lat: number;
  lng: number;
  metres: number;
  store?: MapStore;
  place?: HalalPlace;
}

const KINDS: [NearKind, string][] = [
  ['stores', mark('Stores')],
  ['restaurants', mark('Restaurants')],
  ['mosques', mark('Mosques')],
];

type Status = 'idle' | 'locating' | 'denied' | 'failed';

/** The phone's place, asked for only when the person taps a Near me choice. */
function locate(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('none'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      (e) => reject(e),
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  });
}

/**
 * Decided 2026-12-17 (owner): Near me. One tap opens Stores, Restaurants and Mosques; each shows
 * the closest ones (20 stores, 20 restaurants, 25 mosques), closest first, on the map and as a
 * list. Stores are the HayPay stores and the halal and Russian/Uzbek shops. The phone's place is
 * asked for only now, and never leaves the phone.
 */
export function NearMe({
  stores,
  places,
  onShow,
  onPick,
}: {
  stores: MapStore[];
  places: HalalPlace[];
  /** The places to ring on the map, or null to clear them. */
  onShow: (near: Near | null, items: NearItem[]) => void;
  onPick: (item: NearItem) => void;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<NearKind | null>(null);
  const [status, setStatus] = useState<Status>('idle');
  const [items, setItems] = useState<NearItem[] | null>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);

  function close() {
    setOpen(false);
    setKind(null);
    setItems(null);
    setStatus('idle');
    onShow(null, []);
  }

  async function show(k: NearKind) {
    setKind(k);
    setItems(null);
    let here = me;
    if (!here) {
      setStatus('locating');
      try {
        here = await locate();
        setMe(here);
      } catch (e) {
        const denied = (e as GeolocationPositionError | undefined)?.code === 1;
        setStatus(denied ? 'denied' : 'failed');
        onShow(null, []);
        return;
      }
    }
    setStatus('idle');
    let found: NearItem[];
    if (k === 'mosques') {
      found = nearest(here, await loadMosques(), NEAR_COUNT.mosques).map((p) => ({
        id: p.id,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        metres: p.metres,
        place: p,
      }));
    } else if (k === 'restaurants') {
      found = nearest(
        here,
        places.filter((p) => p.kind === 'restaurant'),
        NEAR_COUNT.restaurants,
      ).map((p) => ({
        id: p.id,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        metres: p.metres,
        place: p,
      }));
    } else {
      const own = stores.filter(located).map((s) => ({
        id: `store:${s.id}`,
        name: s.name,
        lat: s.latitude,
        lng: s.longitude,
        store: s as MapStore,
      }));
      const shops = withoutHayPayStores(
        places.filter((p) => p.kind === 'shop' || p.kind === 'cis'),
        stores,
      ).map((p) => ({ id: p.id, name: p.name, lat: p.lat, lng: p.lng, place: p }));
      found = nearest(here, [...own, ...shops], NEAR_COUNT.stores);
    }
    setItems(found);
    onShow(
      { me: here, points: found.map(({ id, name, lat, lng }) => ({ id, name, lat, lng })) },
      found,
    );
  }

  return (
    <div className="near-me" data-testid="near-me">
      <button
        type="button"
        className={`near-me-toggle${open ? ' on' : ''}`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        data-testid="near-me-toggle"
      >
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path
            d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21zM12 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
        {t('Near me')}
      </button>
      {open ? (
        <div className="near-me-kinds" role="group" aria-label={t('Near me')}>
          {KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`place-chip${kind === k ? ' on' : ''}`}
              aria-pressed={kind === k}
              onClick={() => void show(k)}
              data-testid={`near-${k}`}
            >
              {t(label)}
            </button>
          ))}
        </div>
      ) : null}
      {status === 'locating' ? (
        <span className="muted small" role="status">
          {t('Finding where you are…')}
        </span>
      ) : null}
      {status === 'denied' ? (
        <span className="small" role="status" data-testid="near-denied">
          {t('Allow location for HayPay in your phone settings to see places near you.')}
        </span>
      ) : null}
      {status === 'failed' ? (
        <span className="small" role="status">
          {t('Could not find where you are. Try again outside or with Wi-Fi on.')}
        </span>
      ) : null}
      {items && kind ? (
        items.length === 0 ? (
          <span className="muted small" role="status" data-testid="near-empty">
            {kind === 'mosques'
              ? t('The mosque list is coming soon.')
              : t('Nothing found near you yet.')}
          </span>
        ) : (
          <>
            <span className="muted small" data-testid="near-count">
              {t(
                kind === 'stores'
                  ? '{n} closest stores'
                  : kind === 'restaurants'
                    ? '{n} closest restaurants'
                    : '{n} closest mosques',
                { n: items.length },
              )}
            </span>
            <div className="near-list" data-testid="near-list">
              {items.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  className="near-row"
                  onClick={() => onPick(i)}
                  data-testid="near-row"
                >
                  {i.store?.logoUrl ? (
                    <img src={i.store.logoUrl} alt="" width={24} height={24} />
                  ) : (
                    <span
                      className="place-dot"
                      style={{
                        background: i.place ? PLACE_COLOURS[i.place.kind] : 'var(--green)',
                      }}
                      aria-hidden="true"
                    />
                  )}
                  <span className="grow">{i.name}</span>
                  <span className="muted small">{distanceLabel(i.metres)}</span>
                </button>
              ))}
            </div>
          </>
        )
      ) : null}
    </div>
  );
}
