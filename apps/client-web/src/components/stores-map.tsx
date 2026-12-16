'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as MapLibre } from 'maplibre-gl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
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
}: {
  stores: MapStore[];
  /** A store the client has not joined was tapped. */
  onOther?: (s: MapStore) => void;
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
            dragRotate: false,
            pitchWithRotate: false,
          });
        if (!map.current) {
          m.touchZoomRotate.disableRotation();
          m.addControl(new ml.NavigationControl({ showCompass: false }), 'bottom-right');
          m.addControl(
            new ml.GeolocateControl({
              positionOptions: { enableHighAccuracy: true },
              trackUserLocation: false,
            }),
            'bottom-right',
          );
          map.current = m;
        }
        for (const s of pins) {
          const el = document.createElement('button');
          el.type = 'button';
          const mine = s.joined !== false;
          el.className = mine
            ? 'store-pin'
            : `store-pin other${s.usesHayPay === false ? ' no-haypay' : ''}`;
          el.setAttribute(
            'aria-label',
            mine ? t('Open {name}', { name: s.name }) : t('About {name}', { name: s.name }),
          );
          el.dataset.testid = mine ? 'store-pin' : 'other-store-pin';
          if (s.logoUrl) {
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
            new ml.Marker({ element: el, anchor: 'bottom' })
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
