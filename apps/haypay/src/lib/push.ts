import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from './api';
import { db } from './db';
import { t } from './i18n';

/**
 * Messages on the phone: transfer approved, coupon added, refund decided, a store's answer. The
 * phone asks once, after the person said yes to our own question; a "no" is respected.
 */
const TOKEN = 'push.token';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export type PushState = 'on' | 'ask' | 'off';
export async function pushState(): Promise<PushState> {
  const p = await Notifications.getPermissionsAsync().catch(() => null);
  if (p?.granted) return 'on';
  return p?.canAskAgain ? 'ask' : 'off';
}

const projectId = (): string | null =>
  (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ||
  null;

/** Tells the server where to send messages. Quiet: a phone without it still has everything. */
export async function registerPush(): Promise<void> {
  const id = projectId();
  if (!id || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;
  try {
    if (Platform.OS === 'android')
      await Notifications.setNotificationChannelAsync('default', {
        name: t('Shopping'),
        importance: Notifications.AndroidImportance.HIGH,
      });
    if ((await pushState()) !== 'on') return;
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: id });
    await api.post('/me/devices', { token, platform: Platform.OS, app: 'haypay' });
    db.set(TOKEN, token);
  } catch {
    // Tried again the next time the app opens.
  }
}

export async function askForPush(): Promise<PushState> {
  await Notifications.requestPermissionsAsync().catch(() => null);
  const s = await pushState();
  if (s === 'on') void registerPush();
  return s;
}

/** Before signing out: this phone stops getting that person's messages. */
export async function forgetPush(): Promise<void> {
  const token = db.get(TOKEN);
  db.set(TOKEN, null);
  if (token) await api.post('/me/devices/remove', { token }).catch(() => undefined);
}
