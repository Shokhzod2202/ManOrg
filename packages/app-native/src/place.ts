import * as Location from 'expo-location';

/**
 * The phone's place is read once, when a screen needs it and only while the app is open. It is
 * never read in the background and never saved, here or on the server.
 */
export type Place = { lat: number; lng: number; accuracy?: number };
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
    return at
      ? {
          lat: at.coords.latitude,
          lng: at.coords.longitude,
          ...(at.coords.accuracy ? { accuracy: at.coords.accuracy } : {}),
        }
      : null;
  } catch {
    return null;
  }
}
