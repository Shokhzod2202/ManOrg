import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@manorg/app-native';

/**
 * The phone's place is read once, when a screen needs it and only while the app is open. It is
 * never read in the background and never saved, here or on the server.
 */
export type Place = { lat: number; lng: number };
export type LocationAnswer = Place | 'ask' | 'denied' | null;

/** `ask`: the phone has not been asked yet, so the screen explains first. */
export async function whereAmI(mayAsk: boolean): Promise<LocationAnswer> {
  let p = await Location.getForegroundPermissionsAsync().catch(() => null);
  if (p && !p.granted) {
    if (!p.canAskAgain) return 'denied';
    if (!mayAsk) return p.status === Location.PermissionStatus.UNDETERMINED ? 'ask' : 'denied';
    p = await Location.requestForegroundPermissionsAsync().catch(() => null);
  }
  if (!p?.granted) return 'denied';
  try {
    const recent = await Location.getLastKnownPositionAsync({
      maxAge: 30_000,
      requiredAccuracy: 50,
    });
    const at =
      recent ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
        new Promise<null>((r) => setTimeout(() => r(null), 12_000)),
      ]));
    return at ? { lat: at.coords.latitude, lng: at.coords.longitude } : null;
  } catch {
    return null;
  }
}

export interface HereResult {
  store: { id: string; name: string; address: string | null } | null;
  usesHayPay?: boolean;
  newlyJoined?: boolean;
  scanAnywhere?: boolean;
}
export type HereState =
  | { kind: 'idle' }
  | { kind: 'ask' }
  | { kind: 'checking' }
  | { kind: 'found'; result: HereResult }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/** Which store the client is standing in; a HayPay store connects them by itself. */
export function useHere(onFound: (r: HereResult) => void) {
  const [state, setState] = useState<HereState>({ kind: 'idle' });
  const check = useCallback(
    async (mayAsk: boolean) => {
      setState({ kind: 'checking' });
      const p = await whereAmI(mayAsk);
      if (p === 'ask' || p === 'denied') return setState({ kind: p });
      if (!p) return setState({ kind: 'unavailable' });
      try {
        const result = await api.post<HereResult>('/client/here', {
          latitude: p.lat,
          longitude: p.lng,
        });
        setState({ kind: 'found', result });
        onFound(result);
      } catch {
        setState({ kind: 'unavailable' });
      }
    },
    [onFound],
  );
  return { state, check };
}

/** Runs a check once, when the screen opens. */
export function useOnce(f: () => void) {
  useEffect(() => {
    f();
    // Once, on purpose: the check is asked for again only by the person.
  }, []);
}
