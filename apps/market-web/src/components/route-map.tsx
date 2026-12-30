'use client';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { t } from '../lib/i18n';
import type { Spot } from '../lib/route-links';

/** The same free tiles as the Map tab (decided 2026-12-15): no key, no account. */
const STYLE = 'https://tiles.openfreemap.org/styles/positron';

/**
 * The day's stops with their numbers, joined by a line in driving order. If the map cannot load
 * (offline, no WebGL) its plain background stays and the list below still works.
 */
export function RouteMap({
  start,
  stops,
}: {
  start: Spot | null;
  stops: (Spot & { delivered: boolean })[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const key = JSON.stringify([start, stops.map((s) => [s.latitude, s.longitude, s.delivered])]);
  useEffect(() => {
    let gone = false;
    const markers: { remove(): void }[] = [];
    void (async () => {
      try {
        const ml = await import('maplibre-gl');
        if (gone || !box.current) return;
        const all = [...(start ? [start] : []), ...stops];
        const b = new ml.LngLatBounds();
        for (const s of all) b.extend([s.longitude, s.latitude]);
        const fit = { padding: 36, maxZoom: 14, duration: 0 };
        const m =
          map.current ??
          new ml.Map({
            container: box.current,
            style: STYLE,
            bounds: b,
            fitBoundsOptions: fit,
            attributionControl: { compact: true },
            // One finger scrolls the page; two move the map.
            cooperativeGestures: true,
            pitchWithRotate: false,
            dragRotate: false,
          });
        if (map.current) m.fitBounds(b, fit);
        // As on the Map tab, the map credits start folded behind their ⓘ button.
        else
          m.once('load', () =>
            box.current
              ?.querySelector('.maplibregl-ctrl-attrib')
              ?.classList.remove('maplibregl-compact-show'),
          );
        map.current = m;
        const pin = (s: Spot, text: string, more = '') => {
          const el = document.createElement('div');
          el.className = `route-pin${more}`;
          el.textContent = text;
          el.title = s.name;
          markers.push(
            new ml.Marker({ element: el }).setLngLat([s.longitude, s.latitude]).addTo(m),
          );
        };
        if (start) pin(start, '⌂', ' home');
        stops.forEach((s, i) => pin(s, String(i + 1), s.delivered ? ' done' : ''));
        const line = {
          type: 'Feature' as const,
          properties: {},
          geometry: {
            type: 'LineString' as const,
            coordinates: all.map((s) => [s.longitude, s.latitude]),
          },
        };
        const draw = () => {
          if (gone) return;
          const src = m.getSource('route') as { setData(d: unknown): void } | undefined;
          if (src) return src.setData(line);
          m.addSource('route', { type: 'geojson', data: line });
          m.addLayer({
            id: 'route',
            type: 'line',
            source: 'route',
            paint: { 'line-color': '#2563eb', 'line-width': 2, 'line-dasharray': [2, 2] },
          });
        };
        if (m.isStyleLoaded()) draw();
        else m.once('load', draw);
      } catch {
        // The plain background stays.
      }
    })();
    return () => {
      gone = true;
      for (const mk of markers) mk.remove();
    };
    // `key` stands for the start and the stops.
  }, [key]);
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
      className="route-map"
      role="region"
      aria-label={t('Map of the stops')}
      data-testid="route-map"
    />
  );
}
