import Constants from 'expo-constants';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { api } from '@manorg/app-native';
import { regionOf, type WorkPlace } from './arrival-region';

/**
 * Spec section 9: "You came to work. Start shift".
 * - The phone itself watches for one circle and tells the app only that the person came in. Nothing
 *   about where they are is read, sent or kept.
 * - The server decides if there is something to say (a planned shift now, not already working). It
 *   never starts a shift: the person taps the message, then Start shift.
 */
const TASK = 'haydar-arrival';

/** In this build at all? The stores ask for a separate answer about it (systems-release.md). */
export const arrivalBuilt: boolean =
  (Constants.expoConfig?.extra as { arrivalReminder?: boolean } | undefined)?.arrivalReminder ===
  true;

if (arrivalBuilt)
  // Defined while the app loads, so the phone can wake it for this.
  TaskManager.defineTask<{
    eventType: Location.GeofencingEventType;
    region: Location.LocationRegion;
  }>(TASK, async ({ data, error }) => {
    const org = data?.region.identifier;
    if (error || !org || data.eventType !== Location.GeofencingEventType.Enter) return;
    const check = await api
      .post<{ prompt: boolean; message: string | null }>('/punch/arrival', undefined, { org })
      .catch(() => null);
    if (!check?.prompt || !check.message) return;
    await Notifications.scheduleNotificationAsync({
      content: { title: check.message, data: { open: '/app', organizationId: org } },
      trigger: null,
    });
  });

const watching = () => Location.hasStartedGeofencingAsync(TASK).catch(() => false);

export async function stopArrival(): Promise<void> {
  if (arrivalBuilt && (await watching())) await Location.stopGeofencingAsync(TASK);
}

export type ArrivalState = 'on' | 'off' | 'denied' | 'none';

/** `none`: the workplace does not use it. */
export async function arrivalState(org: string): Promise<ArrivalState> {
  if (!arrivalBuilt) return 'none';
  const place = await api.get<WorkPlace>('/organization/location', { org }).catch(() => null);
  const region = regionOf(place, org);
  const on = await watching();
  if (!region) return 'none';
  if (!on) return 'off';
  // Also moves the circle when the workplace moved or another organization is open.
  await Location.startGeofencingAsync(TASK, [region]).catch(() => undefined);
  return 'on';
}

/** After the person read what it does and said yes; the phone then asks twice itself. */
export async function startArrival(org: string): Promise<ArrivalState> {
  const place = await api.get<WorkPlace>('/organization/location', { org });
  const region = regionOf(place, org);
  if (!region) return 'none';
  if (!(await Location.requestForegroundPermissionsAsync()).granted) return 'denied';
  if (!(await Location.requestBackgroundPermissionsAsync()).granted) return 'denied';
  await Location.startGeofencingAsync(TASK, [region]);
  return 'on';
}
