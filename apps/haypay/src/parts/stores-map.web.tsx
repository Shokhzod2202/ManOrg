import { View } from 'react-native';
import { initial } from '../shared';
import { Txt } from '../ui/kit';
import { C } from '../ui/theme';
import { located, PLACE_COLOURS, type StoresMapProps } from './map-types';

/**
 * Only for looking at the screens in a computer's browser while building: the real map is drawn by
 * the phone. Pins sit where they would around the middle one.
 */
export function StoresMap(p: StoresMapProps) {
  const pins = p.stores.filter(located);
  const mid =
    p.focus ?? p.me ?? (pins[0] ? { lat: pins[0].latitude, lng: pins[0].longitude } : null);
  const dot = (
    id: string,
    lat: number,
    lng: number,
    color: string,
    name: string,
    go: () => void,
  ) =>
    mid && Math.abs(lat - mid.lat) < 0.05 && Math.abs(lng - mid.lng) < 0.04 ? (
      <View
        key={id}
        style={{
          position: 'absolute',
          left: `${50 + (lng - mid.lng) * 1400}%`,
          top: `${55 - (lat - mid.lat) * 1100}%`,
          alignItems: 'center',
        }}
      >
        <Txt
          onPress={go}
          center
          size={12}
          w={800}
          color={C.white}
          style={{
            width: 28,
            height: 28,
            lineHeight: 24,
            borderRadius: 14,
            backgroundColor: color,
            borderWidth: 2,
            borderColor: C.white,
          }}
        >
          {initial(name)}
        </Txt>
      </View>
    ) : null;
  return (
    <View style={[{ flex: 1, backgroundColor: '#dfe8e3', overflow: 'hidden' }, p.style]}>
      {p.places.map((x) =>
        dot(x.id, x.lat, x.lng, PLACE_COLOURS[x.kind], x.name, () => p.onPlace(x)),
      )}
      {pins.map((s) => dot(s.id, s.latitude, s.longitude, C.green, s.name, () => p.onStore(s)))}
    </View>
  );
}
