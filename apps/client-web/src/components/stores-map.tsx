'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as MapLibre } from 'maplibre-gl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import type { HalalPlace } from '../lib/halal-places';
import { t } from '../lib/i18n';

/** A store with the place it saved in the store app (Settings → Workplace location), if any. */
export interface MapStore {
  id: string;
  name: string;
  latitude?: number | null;
  longitude?: number | null;
  logoUrl?: string | null;
  /**
   * Decided 2026-12-16 (owner): the map shows every store. False for a store the client has not
   * joined (a lighter pin that opens a short card instead of the store); left out means joined.
   */
  joined?: boolean;
  /** False for a store that does not use HayPay yet. */
  usesHayPay?: boolean;
}

/**
 * Decided 2026-12-15 (owner): the free OpenFreeMap "positron" style, the same tiles the Haydar halal
 * shops map uses. No key, no account.
 */
const STYLE = 'https://tiles.openfreemap.org/styles/positron';
/** All of South Korea, when no store has saved its place yet. */
const KOREA: [number, number] = [127.8, 36.3];

export function located(s: MapStore): s is MapStore & { latitude: number; longitude: number } {
  return (
    typeof s.latitude === 'number' &&
    typeof s.longitude === 'number' &&
    Number.isFinite(s.latitude) &&
    Number.isFinite(s.longitude)
  );
}

/**
 * Decided 2026-12-15 (owner): HayPay's Stores tab is a map, with the stores and the bottom bar
 * floating on top of it. Each store that saved its place gets a pin with its logo; tapping a pin
 * opens the store. The map asks for the phone's location only when the person taps the locate
 * button. If the map cannot load (no WebGL, offline), the plain background stays and the store list
 * still works.
 */
export function StoresMap({
  stores,
  onOther,
  places = [],
  onPlace,
  near,
  onNear,
}: {
  stores: MapStore[];
  /** A store the client has not joined was tapped. */
  onOther?: (s: MapStore) => void;
  /** Decided 2026-12-16 (owner): the halal shops map's places, as small dots under the stores. */
  places?: HalalPlace[];
  onPlace?: (p: HalalPlace) => void;
  /**
   * Decided 2026-12-17 (owner): Near me. The person's place and the closest places, ringed and
   * named; the map fits them. Tapping one calls `onNear` with its id.
   */
  near?: Near | null;
  onNear?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const router = useRouter();
  const pins = stores.filter(located);
  const key = pins
    .map(
      (s) => `${s.id}:${s.latitude}:${s.longitude}:${s.logoUrl ?? ''}:${s.joined}:${s.usesHayPay}`,
    )
    .join('|');
  const other = useRef(onOther);
  other.current = onOther;
  const placeTap = useRef(onPlace);
  placeTap.current = onPlace;
  const placeList = useRef(places);
  placeList.current = places;
  const placeKey = places.map((p) => p.id).join('|');
  const nearTap = useRef(onNear);
  nearTap.current = onNear;
  const nearKey = near
    ? `${near.me.lat}:${near.me.lng}:${near.points.map((p) => p.id).join('|')}`
    : '';

  useEffect(() => {
    let gone = false;
    const markers: { remove(): void }[] = [];
    void (async () => {
      try {
        const ml = await import('maplibre-gl');
        if (gone || !box.current) return;
        const m =
          map.current ??
          new ml.Map({
            container: box.current,
            style: STYLE,
            center: KOREA,
            zoom: 6,
            attributionControl: { compact: true },
            // Decided 2026-12-17 (owner): the map turns with two fingers; the compass turns it back
            // to north. It never tilts.
            pitchWithRotate: false,
            touchPitch: false,
          });
        if (!map.current) {
          m.addControl(
            new ml.NavigationControl({ showCompass: true, visualizePitch: false }),
            'bottom-right',
          );
          m.addControl(
            new ml.GeolocateControl({
              positionOptions: { enableHighAccuracy: true },
              trackUserLocation: false,
            }),
            'bottom-right',
          );
          map.current = m;
          drawPlaces(m, placeList.current, (id) => {
            const p = placeList.current.find((x) => x.id === id);
            if (p) placeTap.current?.(p);
          });
        }
        for (const s of pins) {
          const el = document.createElement('button');
          el.type = 'button';
          const mine = s.joined !== false;
          // Decided 2026-12-17 (owner): a store the client has not joined is a small dot with its
          // name, like the other places; only the client's own stores carry their logo.
          el.className = mine
            ? 'store-pin'
            : `store-dot${s.usesHayPay === false ? ' no-haypay' : ''}`;
          el.setAttribute(
            'aria-label',
            mine ? t('Open {name}', { name: s.name }) : t('About {name}', { name: s.name }),
          );
          el.dataset.testid = mine ? 'store-pin' : 'other-store-pin';
          if (!mine) {
            const dot = document.createElement('span');
            dot.className = 'store-dot-mark';
            const name = document.createElement('span');
            name.className = 'store-dot-name';
            name.textContent = s.name;
            el.append(dot, name);
          } else if (s.logoUrl) {
            const img = document.createElement('img');
            img.src = s.logoUrl;
            img.alt = '';
            el.append(img);
          } else {
            el.textContent = s.name.slice(0, 1).toUpperCase();
          }
          el.addEventListener('click', (e) => {
            e.stopPropagation();
            if (mine) router.push(`/app/stores/${s.id}`);
            else other.current?.(s);
          });
          markers.push(
            new ml.Marker({
              element: el,
              anchor: mine ? 'bottom' : 'left',
              offset: mine ? [0, 0] : [-6, 0],
            })
              .setLngLat([s.longitude, s.latitude])
              .addTo(m),
          );
        }
        // The view opens on the client's own stores; with none, on every store.
        const own = pins.filter((s) => s.joined !== false);
        const view = own.length ? own : pins;
        const [only] = view;
        if (view.length === 1 && only) {
          m.jumpTo({ center: [only.longitude, only.latitude], zoom: 15 });
        } else if (view.length > 1) {
          const b = new ml.LngLatBounds();
          for (const s of view) b.extend([s.longitude, s.latitude]);
          // Room for the floating store list on top and the bottom bar below.
          m.fitBounds(b, { padding: { top: 200, bottom: 140, left: 48, right: 48 }, maxZoom: 15 });
        }
      } catch {
        // The plain background stays; the store list above still works.
      }
    })();
    return () => {
      gone = true;
      for (const mk of markers) mk.remove();
    };
    // `key` stands for the pins; `pins` is a new array on every render.
  }, [key, router]);

  // Near me: ring and name the closest places and fit the map to them and the person.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    drawNear(m, near ?? null, (id) => nearTap.current?.(id));
    if (!near?.points.length) return;
    void import('maplibre-gl').then((ml) => {
      const b = new ml.LngLatBounds();
      b.extend([near.me.lng, near.me.lat]);
      for (const p of near.points) b.extend([p.lng, p.lat]);
      // The places fit in the map below the floating panel and above the bottom bar.
      const panel = document.querySelector('[data-testid=map-panel]')?.getBoundingClientRect();
      const top = Math.min((panel?.bottom ?? 240) + 24, window.innerHeight * 0.6);
      m.fitBounds(b, {
        padding: { top, bottom: 150, left: 40, right: 72 },
        maxZoom: 16,
        bearing: m.getBearing(),
      });
    });
    // `nearKey` stands for `near`.
  }, [nearKey]);

  // The places change (filters, loading) without the map being made again.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    drawPlaces(m, placeList.current, (id) => {
      const p = placeList.current.find((x) => x.id === id);
      if (p) placeTap.current?.(p);
    });
  }, [placeKey]);

  useEffect(
    () => () => {
      map.current?.remove();
      map.current = null;
    },
    [],
  );

  return (
    <div
      ref={box}
      className="stores-map"
      role="region"
      aria-label={t('Map of your stores')}
      data-testid="stores-map"
    />
  );
}

/** The colours of the place dots (HayPay's own; the stores keep their logo pins). */
export const PLACE_COLOURS: Record<HalalPlace['kind'], string> = {
  shop: '#1f8a70',
  restaurant: '#d9622b',
  cis: '#3b5bdb',
  mosque: '#7a5c00',
};

const SOURCE = 'halal-places';

export interface NearPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}
export interface Near {
  me: { lat: number; lng: number };
  points: NearPoint[];
}

function asGeoJson(places: HalalPlace[]) {
  return {
    type: 'FeatureCollection' as const,
    features: places.map((p) => ({
      type: 'Feature' as const,
      properties: { id: p.id, kind: p.kind, name: p.name },
      geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
    })),
  };
}

/**
 * Decided 2026-12-16 (owner): the places as dots, grouped into numbered circles when zoomed out.
 * A circle zooms in on its places; a dot opens the place's card.
 */
function drawPlaces(m: MapLibre, places: HalalPlace[], onTap: (id: string) => void): void {
  const draw = () => {
    const data = asGeoJson(places);
    const existing = m.getSource(SOURCE) as { setData(d: unknown): void } | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }
    m.addSource(SOURCE, {
      type: 'geojson',
      data,
      cluster: true,
      clusterRadius: 44,
      clusterMaxZoom: 13,
    });
    m.addLayer({
      id: 'place-groups',
      type: 'circle',
      source: SOURCE,
      filter: ['has', 'point_count'],
      paint: {
        'circle-color': '#ffffff',
        'circle-stroke-color': '#5b6b66',
        'circle-stroke-width': 2,
        'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 50, 22],
      },
    });
    m.addLayer({
      id: 'place-group-count',
      type: 'symbol',
      source: SOURCE,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['get', 'point_count_abbreviated'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-allow-overlap': true,
      },
      paint: { 'text-color': '#1d2925' },
    });
    m.addLayer({
      id: 'place-dots',
      type: 'circle',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': [
          'match',
          ['get', 'kind'],
          'shop',
          PLACE_COLOURS.shop,
          'restaurant',
          PLACE_COLOURS.restaurant,
          'cis',
          PLACE_COLOURS.cis,
          PLACE_COLOURS.mosque,
        ],
        'circle-radius': 5,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
    // Decided 2026-12-17 (owner): each place's name beside its dot once the map is close enough
    // to read them; names that would overlap are left out until zoomed in further.
    m.addLayer({
      id: 'place-names',
      type: 'symbol',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      minzoom: 12.5,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 11,
        'text-anchor': 'left',
        'text-offset': [0.7, 0],
        'text-max-width': 9,
        'text-optional': true,
      },
      paint: { 'text-color': '#2d3a36', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 },
    });
    m.on('click', 'place-groups', (e) => {
      const f = e.features?.[0];
      if (!f || f.geometry.type !== 'Point') return;
      const id = f.properties?.cluster_id as number;
      const center = f.geometry.coordinates as [number, number];
      const src = m.getSource(SOURCE) as unknown as {
        getClusterExpansionZoom(id: number): Promise<number>;
      };
      void src.getClusterExpansionZoom(id).then((zoom) => m.easeTo({ center, zoom }));
    });
    m.on('click', 'place-dots', (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) onTap(id);
    });
    for (const layer of ['place-groups', 'place-dots']) {
      m.on('mouseenter', layer, () => (m.getCanvas().style.cursor = 'pointer'));
      m.on('mouseleave', layer, () => (m.getCanvas().style.cursor = ''));
    }
  };
  if (m.isStyleLoaded()) draw();
  else m.once('load', draw);
}

const NEAR = 'near-me';

/** Decided 2026-12-17 (owner): Near me's places, ringed and named, and the person's own place. */
function drawNear(m: MapLibre, near: Near | null, onTap: (id: string) => void): void {
  const draw = () => {
    const data = {
      type: 'FeatureCollection' as const,
      features: near
        ? [
            ...near.points.map((p) => ({
              type: 'Feature' as const,
              properties: { id: p.id, name: p.name, me: false },
              geometry: { type: 'Point' as const, coordinates: [p.lng, p.lat] },
            })),
            {
              type: 'Feature' as const,
              properties: { id: 'me', name: '', me: true },
              geometry: { type: 'Point' as const, coordinates: [near.me.lng, near.me.lat] },
            },
          ]
        : [],
    };
    const existing = m.getSource(NEAR) as { setData(d: unknown): void } | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }
    m.addSource(NEAR, { type: 'geojson', data });
    m.addLayer({
      id: 'near-rings',
      type: 'circle',
      source: NEAR,
      filter: ['!', ['get', 'me']],
      paint: {
        'circle-radius': 9,
        'circle-color': 'rgba(255,255,255,0.01)',
        'circle-stroke-color': '#c9a227',
        'circle-stroke-width': 3,
      },
    });
    m.addLayer({
      id: 'near-names',
      type: 'symbol',
      source: NEAR,
      filter: ['!', ['get', 'me']],
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 12,
        'text-anchor': 'left',
        'text-offset': [0.9, 0],
        'text-max-width': 10,
        'text-optional': true,
      },
      paint: { 'text-color': '#1d2925', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
    });
    m.addLayer({
      id: 'near-you',
      type: 'circle',
      source: NEAR,
      filter: ['get', 'me'],
      paint: {
        'circle-radius': 8,
        'circle-color': '#2f6fed',
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 3,
      },
    });
    m.on('click', 'near-rings', (e) => {
      const id = e.features?.[0]?.properties?.id as string | undefined;
      if (id) onTap(id);
    });
    m.on('mouseenter', 'near-rings', () => (m.getCanvas().style.cursor = 'pointer'));
    m.on('mouseleave', 'near-rings', () => (m.getCanvas().style.cursor = ''));
  };
  if (m.isStyleLoaded()) draw();
  else m.once('load', draw);
}
