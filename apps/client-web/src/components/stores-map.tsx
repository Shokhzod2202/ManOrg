'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as MapLibre } from 'maplibre-gl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { CLOSE_ZOOM, type HalalPlace, initial } from '../lib/halal-places';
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
 * opens the store. Since 2026-12-19 the map asks for the phone's location when it opens and shows
 * the person from about 50 m up (it stays on the stores if the phone says no). If the map cannot load (no WebGL, offline), the plain background stays and the store list
 * still works.
 */
export function StoresMap({
  stores,
  onOther,
  places = [],
  onPlace,
  near,
  onNear,
  focus,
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
  /**
   * Decided 2026-12-19 (owner): the place chosen in Near me or on the map. The map flies to it from
   * about 50 m up, centred in the part of the map the panel does not cover, and rings it.
   */
  focus?: NearPoint | null;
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
  const focusKey = focus ? `${focus.id}:${focus.lat}:${focus.lng}` : '';
  /** The person's place was found, or they moved the map: the stores no longer set the view. */
  const settled = useRef(false);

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
          // Decided 2026-12-19 (owner): no zoom buttons (pinch zooms). The find-me button, and the
          // compass above it, which turns the map back to north after two fingers turned it.
          const geo = new ml.GeolocateControl({
            positionOptions: { enableHighAccuracy: true },
            trackUserLocation: false,
            fitBoundsOptions: { maxZoom: CLOSE_ZOOM },
          });
          m.addControl(geo, 'bottom-right');
          m.addControl(
            new ml.NavigationControl({
              showZoom: false,
              showCompass: true,
              visualizePitch: false,
            }),
            'bottom-right',
          );
          geo.on('geolocate', () => {
            settled.current = true;
          });
          m.on('dragstart', () => {
            settled.current = true;
          });
          // Decided 2026-12-19 (owner): the map opens on the person, from about 50 m up. If the
          // phone does not share its place, the map stays on the stores.
          m.once('load', () => {
            if (!gone) geo.trigger();
            // Decided 2026-12-19 (owner): the map credits start folded behind their ⓘ button, so
            // they do not cover the current-store button; the ⓘ opens them.
            box.current
              ?.querySelector('.maplibregl-ctrl-attrib')
              ?.classList.remove('maplibregl-compact-show');
          });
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
          // Decided 2026-12-17 (owner): a store the client has not joined is a small mark with its
          // name, like the other places; only the client's own stores carry their logo. Since
          // 2026-12-19 the mark is the store's first letter in a circle, and the logo pin is the
          // size of the person's own blue dot, so neither covers the map when zoomed out.
          el.className = mine ? 'store-pin' : 'store-dot';
          el.setAttribute(
            'aria-label',
            mine ? t('Open {name}', { name: s.name }) : t('About {name}', { name: s.name }),
          );
          el.dataset.testid = mine ? 'store-pin' : 'other-store-pin';
          if (!mine) {
            const dot = document.createElement('span');
            dot.className = 'store-dot-mark';
            dot.textContent = initial(s.name);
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
              anchor: mine ? 'center' : 'left',
              offset: mine ? [0, 0] : [-10, 0],
            })
              .setLngLat([s.longitude, s.latitude])
              .addTo(m),
          );
        }
        // Until the person's place is found, the view is on the client's own stores; with none,
        // on every store.
        const own = pins.filter((s) => s.joined !== false);
        const view = settled.current ? [] : own.length ? own : pins;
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

  // The chosen place: ring it and fly to it, centred below the panel and above the bottom bar.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    drawFocus(m, focus ?? null);
    if (!focus) return;
    settled.current = true;
    const h = window.innerHeight;
    const panel = document.querySelector('[data-testid=map-panel]')?.getBoundingClientRect();
    const top = Math.min(panel?.bottom ?? 0, h * 0.6);
    const bottom = 140;
    m.flyTo({
      center: [focus.lng, focus.lat],
      zoom: CLOSE_ZOOM,
      offset: [0, (top + h - bottom) / 2 - h / 2],
      bearing: m.getBearing(),
      duration: 900,
    });
    // `focusKey` stands for `focus`.
  }, [focusKey]);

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

/**
 * The colours of the place pins (the client's own stores keep their logo pins). Decided 2026-12-19
 * (owner): every store is green (halal, Russian/Uzbek, HayPay stores not joined), restaurants are
 * red, mosques are gold with a mosque sign.
 */
export const PLACE_COLOURS: Record<HalalPlace['kind'], string> = {
  shop: '#1f8a70',
  restaurant: '#d63c3c',
  cis: '#1f8a70',
  mosque: '#c9a227',
};

const MOSQUE_ICON = 'mosque-sign';

/** How long one glow pulse takes, and how often the glow is redrawn (about 20 times a second). */
const GLOW_MS = 2400;
const GLOW_FRAME_MS = 50;

/**
 * Pulses the mosque glow: it grows from the pin's size to about twice it while fading to a faint halo, then
 * starts again. With reduced motion asked for in the phone's settings it stays still. It stops by
 * itself when the map is removed.
 */
function glowMosques(m: MapLibre): void {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  let last = 0;
  let removed = false;
  m.once('remove', () => {
    removed = true;
  });
  const tick = (now: number) => {
    if (removed || !m.getLayer('place-mosque-glow')) return;
    if (now - last >= GLOW_FRAME_MS) {
      last = now;
      const t = (now % GLOW_MS) / GLOW_MS;
      // Ease out: quick to grow, slow to fade.
      const e = 1 - (1 - t) ** 2;
      m.setPaintProperty('place-mosque-glow', 'circle-radius', 11 + e * 11);
      m.setPaintProperty('place-mosque-glow', 'circle-opacity', 0.15 + 0.65 * (1 - e));
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** A white mosque (dome, two minarets) drawn once, set on the gold mosque circles. */
function addMosqueIcon(m: MapLibre): void {
  if (m.hasImage(MOSQUE_ICON)) return;
  const size = 28;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const c = canvas.getContext('2d');
  if (!c) return;
  c.fillStyle = '#ffffff';
  // Base
  c.fillRect(7, 17, 14, 6);
  // Dome
  c.beginPath();
  c.arc(14, 17, 6, Math.PI, 0);
  c.fill();
  // Spire on the dome
  c.fillRect(13.3, 7.5, 1.4, 4);
  // Minarets with pointed tops
  for (const x of [3, 22.5]) {
    c.fillRect(x, 10, 2.5, 13);
    c.beginPath();
    c.moveTo(x, 10);
    c.lineTo(x + 1.25, 6.5);
    c.lineTo(x + 2.5, 10);
    c.fill();
  }
  m.addImage(MOSQUE_ICON, c.getImageData(0, 0, size, size), { pixelRatio: 2 });
}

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
      properties: { id: p.id, kind: p.kind, name: p.name, letter: initial(p.name) },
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
        'circle-stroke-color': '#8a948f',
        'circle-stroke-width': 1.5,
        'circle-radius': ['step', ['get', 'point_count'], 12, 10, 15, 50, 18],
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
    // Decided 2026-12-19 (owner): a soft yellow glow pulses behind each mosque so people spot
    // them fast. It is drawn under the pins and names, fades to nothing at its edge, and never
    // grows past twice the pin, so the map under it stays readable.
    m.addLayer({
      id: 'place-mosque-glow',
      type: 'circle',
      source: SOURCE,
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'kind'], 'mosque']],
      paint: {
        'circle-color': '#ffc400',
        'circle-radius': 14,
        'circle-opacity': 0.45,
        'circle-blur': 0.35,
      },
    });
    glowMosques(m);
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
        // Decided 2026-12-19 (owner): a circle with the place's first letter, a little smaller
        // than the client's own store pin.
        'circle-radius': 9,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 1.5,
      },
    });
    m.addLayer({
      id: 'place-letters',
      type: 'symbol',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      layout: {
        // Mosques carry the mosque sign instead of a letter.
        'text-field': ['case', ['==', ['get', 'kind'], 'mosque'], '', ['get', 'letter']],
        'text-font': ['Noto Sans Bold'],
        'text-size': 11,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': '#ffffff' },
    });
    addMosqueIcon(m);
    m.addLayer({
      id: 'place-mosque-signs',
      type: 'symbol',
      source: SOURCE,
      filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'kind'], 'mosque']],
      layout: {
        'icon-image': MOSQUE_ICON,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    // Decided 2026-12-17 (owner): each place's name beside its dot once the map is close enough
    // to read them; names that would overlap are left out until zoomed in further.
    m.addLayer({
      id: 'place-names',
      type: 'symbol',
      source: SOURCE,
      filter: ['!', ['has', 'point_count']],
      minzoom: 13,
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12.5,
        'text-anchor': 'left',
        'text-offset': [1, 0],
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
        'circle-radius': 12,
        'circle-color': 'rgba(255,255,255,0.01)',
        // Not gold: gold is the mosques' colour since 2026-12-19.
        'circle-stroke-color': '#1d2925',
        'circle-stroke-width': 2,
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
        'text-offset': [1.2, 0],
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

const FOCUS = 'focus';

/** Decided 2026-12-19 (owner): the chosen place, ringed in green. */
function drawFocus(m: MapLibre, focus: NearPoint | null): void {
  const draw = () => {
    const data = {
      type: 'FeatureCollection' as const,
      features: focus
        ? [
            {
              type: 'Feature' as const,
              properties: { id: focus.id },
              geometry: { type: 'Point' as const, coordinates: [focus.lng, focus.lat] },
            },
          ]
        : [],
    };
    const existing = m.getSource(FOCUS) as { setData(d: unknown): void } | undefined;
    if (existing) {
      existing.setData(data);
      return;
    }
    m.addSource(FOCUS, { type: 'geojson', data });
    m.addLayer({
      id: 'focus-ring',
      type: 'circle',
      source: FOCUS,
      paint: {
        'circle-radius': 18,
        'circle-color': 'rgba(31,138,112,0.14)',
        'circle-stroke-color': '#1f8a70',
        'circle-stroke-width': 2.5,
      },
    });
  };
  if (m.isStyleLoaded()) draw();
  else m.once('load', draw);
}
