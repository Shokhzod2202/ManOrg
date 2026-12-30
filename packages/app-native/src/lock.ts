import * as LocalAuthentication from 'expo-local-authentication';
import { db } from './db';
import { t } from './i18n';
import { app } from './setup';

/**
 * Face ID, fingerprint or the phone's own code before the app opens. Off until the person turns it
 * on in Settings. The app never sees the face, the finger or the code: the phone only says yes or no.
 */
const KEY = 'lock';
/** Coming back within this time does not ask again: people switch to their bank app to pay. */
export const LOCK_AFTER_MS = 5 * 60_000;

export const lockOn = (): boolean => db.get(KEY) === '1';
export const setLock = (on: boolean): void => db.set(KEY, on ? '1' : null);

export const canLock = async (): Promise<boolean> =>
  (await LocalAuthentication.getEnrolledLevelAsync().catch(() => 0)) >
  LocalAuthentication.SecurityLevel.NONE;

export async function unlock(): Promise<boolean> {
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: t('Open {app}', { app: app().name }),
    cancelLabel: t('Cancel'),
  }).catch(() => null);
  return r?.success === true;
}
