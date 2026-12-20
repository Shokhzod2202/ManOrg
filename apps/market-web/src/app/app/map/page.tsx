'use client';
import { type ReactNode, useState } from 'react';
import { Icon } from '../../../components/icons';
import { NearMe, type NearItem } from '../../../components/haypay-map/near-me';
import { PlaceCard, useHalalPlaces } from '../../../components/haypay-map/place-card';
import { type Near, type NearPoint, StoresMap } from '../../../components/haypay-map/stores-map';
import type { HalalPlace } from '../../../lib/halal-places';
import { t } from '../../../lib/i18n';
import '../../../components/haypay-map/haypay-map.css';

/**
 * Decided 2026-12-20 (owner): the distributor's Map tab is HayPay's map (client app → Map), the
 * same in every way: every halal shop, Russian/Uzbek shop, restaurant and mosque on the map, the
 * mosques glowing, Near me with Stores, Restaurants and Mosques within 5 km, search by name, a
 * place's card with directions in KakaoMap or Naver Map, the find-me button and the compass. It
 * opens on the person's location from about 50 m up. It replaces the embedded halal shops map
 * page (decided 2026-12-15). HayPay's own stores are not on it: their list is for HayPay clients
 * only (GET /client/map), the same as HayPay's map for a guest.
 */
export default function MapPage() {
  const halal = useHalalPlaces();
  const [chosen, setChosen] = useState<{
    point: NearPoint;
    place: HalalPlace;
    fromList?: boolean;
  } | null>(null);
  const [near, setNear] = useState<Near | null>(null);
  const close = () => setChosen(null);
  const pick = (i: NearItem) => {
    if (i.place)
      setChosen({
        point: { id: i.id, name: i.name, lat: i.lat, lng: i.lng },
        place: i.place,
        fromList: true,
      });
  };
  return (
    <div className="map-page stores-on-map" data-testid="map-page">
      <h1 className="sr-only">{t('Map')}</h1>
      <StoresMap
        stores={[]}
        places={halal.places}
        onPlace={(p) =>
          setChosen({ point: { id: p.id, name: p.name, lat: p.lat, lng: p.lng }, place: p })
        }
        near={near}
        focus={chosen?.point ?? null}
      />
      <MapPanel
        places={halal.places}
        onShow={(n) => {
          setNear(n);
          // A new list, or Near me closed: the card of the place chosen before closes.
          close();
        }}
        onPick={pick}
        detailKey={chosen?.point.id ?? null}
        detail={
          chosen ? (
            <PlaceCard place={chosen.place} onClose={close} back={chosen.fromList ?? false} />
          ) : null
        }
      />
    </div>
  );
}

/**
 * The panel on top of the map, as in HayPay: Near me with Stores, Restaurants and Mosques beside
 * it, then the list or the chosen place's card. It folds to the Near me row so the map can be seen.
 */
function MapPanel({
  places,
  onShow,
  onPick,
  detail,
  detailKey,
}: {
  places: HalalPlace[];
  onShow: (near: Near | null) => void;
  onPick: (i: NearItem) => void;
  detail: ReactNode;
  /** Which place the card is about; a newly chosen place opens a folded panel. */
  detailKey: string | null;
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
        stores={[]}
        places={places}
        onShow={onShow}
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
    </section>
  );
}
