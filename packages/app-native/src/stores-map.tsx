import {
  Camera,
  type CameraRef,
  GeoJSONSource,
  Layer,
  Map as MapLibre,
  Marker,
  type PressEventWithFeatures,
} from '@maplibre/maplibre-react-native';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type NativeSyntheticEvent, View } from 'react-native';
import { CLOSE_ZOOM, initial } from './halal-places';
import { Txt } from './kit';
import { KOREA, located, PLACE_COLOURS, type StoresMapProps } from './map-types';
import { C } from './theme';

/** The free OpenFreeMap style, the same as the website's map. No key, no account. */
const STYLE = 'https://tiles.openfreemap.org/styles/positron';

/** Drawn by the phone's own graphics (MapLibre), so hundreds of places move smoothly. */
export function StoresMap(p: StoresMapProps) {
  const camera = useRef<CameraRef>(null);
  const [ready, setReady] = useState(false);
  const settled = useRef(false);
  const pins = p.stores.filter(located);
  const padding = {
    top: p.covered.top + 24,
    bottom: p.covered.bottom + 24,
    left: 40,
    right: 40,
  };

  const places = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: p.places.map((x) => ({
        type: 'Feature',
        id: x.id,
        properties: {
          id: x.id,
          name: x.name,
          letter: initial(x.name),
          color: PLACE_COLOURS[x.kind],
        },
        geometry: { type: 'Point', coordinates: [x.lng, x.lat] },
      })),
    }),
    [p.places],
  );

  // Until the person's place is known, the view is on their own stores; with none, on every store.
  const key = pins.map((x) => x.id).join('|');
  useEffect(() => {
    if (!ready || settled.current || !pins.length) return;
    const own = pins.filter((x) => x.joined !== false);
    const view = own.length ? own : pins;
    const [only] = view;
    if (view.length === 1 && only) {
      camera.current?.jumpTo({ center: [only.longitude, only.latitude], zoom: 15, padding });
      return;
    }
    camera.current?.fitBounds(bounds(view.map((x) => ({ lat: x.latitude, lng: x.longitude }))), {
      padding,
      duration: 0,
    });
  }, [ready, key]);

  useEffect(() => {
    if (!ready || !p.focus) return;
    settled.current = true;
    camera.current?.flyTo({
      center: [p.focus.lng, p.focus.lat],
      zoom: CLOSE_ZOOM,
      padding,
      duration: 900,
    });
  }, [ready, p.focus]);

  useEffect(() => {
    if (!ready || !p.fit?.length) return;
    settled.current = true;
    camera.current?.fitBounds(bounds(p.me ? [...p.fit, p.me] : p.fit), {
      padding,
      duration: 900,
    });
  }, [ready, p.fit]);

  const onPlace = (e: NativeSyntheticEvent<PressEventWithFeatures>) => {
    const id: unknown = e.nativeEvent.features[0]?.properties?.id;
    const place = p.places.find((x) => x.id === id);
    if (place) p.onPlace(place);
  };

  return (
    <MapLibre
      style={[{ flex: 1 }, p.style]}
      mapStyle={STYLE}
      touchPitch={false}
      logo={false}
      attribution
      attributionPosition={{ bottom: p.covered.bottom + 6, right: 10 }}
      compassPosition={{ top: p.covered.top + 10, right: 12 }}
      onDidFinishLoadingMap={() => setReady(true)}
    >
      <Camera ref={camera} initialViewState={{ center: KOREA, zoom: 6 }} />
      <GeoJSONSource id="places" data={places} onPress={onPlace} hitbox={HIT}>
        <Layer
          id="place-dots"
          type="circle"
          paint={{
            'circle-color': ['get', 'color'],
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 6, 3, 11, 6, 15, 12],
            'circle-stroke-color': '#ffffff',
            'circle-stroke-width': 1.5,
          }}
        />
        <Layer
          id="place-letters"
          type="symbol"
          minzoom={12}
          layout={{
            'text-field': ['get', 'letter'],
            'text-font': ['Noto Sans Bold'],
            'text-size': 11,
            'text-allow-overlap': true,
          }}
          paint={{ 'text-color': '#ffffff' }}
        />
        <Layer
          id="place-names"
          type="symbol"
          minzoom={13}
          layout={{
            'text-field': ['get', 'name'],
            'text-font': ['Noto Sans Regular'],
            'text-size': 12,
            'text-offset': [0, 1.3],
            'text-anchor': 'top',
            'text-max-width': 9,
          }}
          // The map is light in every look, the dark one too.
          paint={{ 'text-color': '#101828', 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 }}
        />
      </GeoJSONSource>
      {pins.map((s) => (
        <Marker
          key={s.id}
          id={s.id}
          lngLat={[s.longitude, s.latitude]}
          onPress={() => p.onStore(s)}
        >
          <View
            accessibilityLabel={s.name}
            style={{
              width: s.joined === false ? 26 : 36,
              height: s.joined === false ? 26 : 36,
              borderRadius: 18,
              borderWidth: 2,
              borderColor: C.white,
              backgroundColor: s.joined === false ? PLACE_COLOURS.shop : C.main,
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }}
          >
            {s.logoUrl && s.joined !== false ? (
              <Image source={{ uri: s.logoUrl }} style={{ width: 34, height: 34 }} />
            ) : (
              <Txt size={13} w={800} color={C.white} maxFontSizeMultiplier={1}>
                {initial(s.name)}
              </Txt>
            )}
          </View>
        </Marker>
      ))}
      {p.me ? (
        // The place as it was read once; the app does not follow the person around.
        <Marker id="me" lngLat={[p.me.lng, p.me.lat]}>
          <View style={ME} />
        </Marker>
      ) : null}
    </MapLibre>
  );
}

const ME = {
  width: 20,
  height: 20,
  borderRadius: 10,
  backgroundColor: '#1a73e8',
  borderWidth: 3,
  borderColor: C.white,
} as const;

/** A small place is easier to tap with some room around it. */
const HIT = { top: 12, right: 12, bottom: 12, left: 12 };

function bounds(at: { lat: number; lng: number }[]): [number, number, number, number] {
  const lng = at.map((a) => a.lng);
  const lat = at.map((a) => a.lat);
  return [Math.min(...lng), Math.min(...lat), Math.max(...lng), Math.max(...lat)];
}
