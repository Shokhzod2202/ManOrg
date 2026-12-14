'use client';
import { t } from '../../../lib/i18n';

/**
 * Decided 2026-12-15 (owner): the distributor's Map tab shows the Haydar halal shops map
 * (github.com/Shokhzod2202/halal-shops-map, published on GitHub Pages). It opens with
 * ?locate=1: at the person's own location, seen from about 50 m above the ground. The browser asks
 * once for location; without it the map opens on all of Korea.
 */
const HALAL_MAP_URL = 'https://shokhzod2202.github.io/halal-shops-map/?locate=1';

export default function MapPage() {
  return (
    <div className="map-page" data-testid="map-page">
      <h1 className="sr-only">{t('Map')}</h1>
      <iframe
        className="map-frame"
        src={HALAL_MAP_URL}
        title={t('Halal shops map')}
        allow="geolocation; fullscreen"
        referrerPolicy="no-referrer"
      />
    </div>
  );
}
