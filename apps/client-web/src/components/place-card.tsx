'use client';
import { useEffect, useState } from 'react';
import {
  type HalalPlace,
  type PlaceKind,
  PLACE_KINDS,
  firstPhone,
  loadHalalPlaces,
} from '../lib/halal-places';
import { t } from '../lib/i18n';
import { mark } from '../lib/mark';
import { Directions } from './directions';
import { PLACE_COLOURS } from './stores-map';

const KIND_ONE: Record<PlaceKind, string> = {
  shop: mark('Halal shop'),
  restaurant: mark('Halal restaurant'),
  cis: mark('Russian/Uzbek shop'),
  mosque: mark('Mosque'),
};
const KIND_MANY: Record<PlaceKind, string> = {
  shop: mark('Halal shops'),
  restaurant: mark('Restaurants'),
  cis: mark('Russian/Uzbek shops'),
  mosque: mark('Mosques'),
};

/** Decided 2026-12-16 (owner): the halal shops map's places, loaded once, with show/hide. */
export function useHalalPlaces() {
  const [places, setPlaces] = useState<HalalPlace[]>([]);
  const [shown, setShown] = useState<Set<PlaceKind>>(() => new Set(PLACE_KINDS));
  useEffect(() => {
    let gone = false;
    void loadHalalPlaces().then((d) => {
      if (!gone) setPlaces(d.places);
    });
    return () => {
      gone = true;
    };
  }, []);
  const toggle = (k: PlaceKind) =>
    setShown((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  return { places, shown, toggle, visible: places.filter((p) => shown.has(p.kind)) };
}

/** The dot colours, as chips that show or hide each kind of place. */
export function PlaceFilter({
  places,
  shown,
  toggle,
}: {
  places: HalalPlace[];
  shown: Set<PlaceKind>;
  toggle: (k: PlaceKind) => void;
}) {
  if (!places.length) return null;
  return (
    <div className="place-filter" data-testid="place-filter">
      {PLACE_KINDS.map((k) => (
        <button
          key={k}
          type="button"
          className={`place-chip${shown.has(k) ? ' on' : ''}`}
          aria-pressed={shown.has(k)}
          onClick={() => toggle(k)}
          data-testid={`place-filter-${k}`}
        >
          <span className="place-dot" style={{ background: PLACE_COLOURS[k] }} aria-hidden="true" />
          {t(KIND_MANY[k])}
        </button>
      ))}
    </div>
  );
}

/** A place from the halal shops map, tapped on the map. It does not use HayPay (yet). */
export function PlaceCard({
  place,
  onClose,
  back = false,
}: {
  place: HalalPlace;
  onClose: () => void;
  /** Decided 2026-12-19 (owner): opened from the Near me list, so it closes with Back to it. */
  back?: boolean;
}) {
  const phone = firstPhone(place.phone);
  // Decided 2026-12-18 (owner): no bank or donation details on place cards for now.
  const links: [string, string | undefined][] = [
    [t('Website'), place.website],
    ['Instagram', place.instagram],
    ['Telegram', place.telegram],
    [t('Menu'), place.menu],
  ];
  return (
    <div className="map-other" data-testid="place-card" role="status">
      {back ? <BackToList onBack={onClose} /> : null}
      <div className="map-other-head">
        <span>
          <strong>{place.name}</strong>
          <span className="place-kind small">
            <span
              className="place-dot"
              style={{ background: PLACE_COLOURS[place.kind] }}
              aria-hidden="true"
            />
            {t(KIND_ONE[place.kind])}
            {place.about ? ` · ${place.about}` : ''}
          </span>
        </span>
        {back ? null : (
          <button type="button" className="link" onClick={onClose} aria-label={t('Close')}>
            ✕
          </button>
        )}
      </div>
      {place.address ? <span className="muted small">{place.address}</span> : null}
      {place.hours ? <span className="muted small">{place.hours}</span> : null}
      <div className="place-links small">
        {phone ? (
          <a href={`tel:${phone}`} data-testid="place-call">
            {t('Call')} {place.phone?.split(',')[0]?.trim()}
          </a>
        ) : null}
        {links.map(([label, url]) =>
          url ? (
            <a key={label} href={url} target="_blank" rel="noreferrer">
              {label}
            </a>
          ) : null,
        )}
      </div>
      <Directions
        place={{
          name: place.name,
          latitude: place.lat,
          longitude: place.lng,
          address: place.address,
          naverPage: place.naver,
        }}
      />
      {place.kind === 'mosque' ? null : (
        <span className="small">
          <span className="pill">{t('Doesn’t use HayPay yet')}</span>
        </span>
      )}
    </div>
  );
}

/** Decided 2026-12-19 (owner): back from a place's card to the Near me list. */
export function BackToList({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="map-back" onClick={onBack} data-testid="near-back">
      <span aria-hidden="true">‹</span> {t('Back to the list')}
    </button>
  );
}
