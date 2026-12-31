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

/** Several approvals one after another ask once: the last yes counts this long. */
const PROVED_FOR_MS = 2 * 60_000;
let provedAt = 0;

/**
 * The phone asks for the face, finger or its code before money is approved, so someone who picks
 * up an open phone cannot do it. `what` says what is being approved. A phone with no screen lock
 * has nothing to ask with; the server checks the person's permission either way.
 */
export async function prove(what: string): Promise<boolean> {
  if (Date.now() - provedAt < PROVED_FOR_MS || !(await canLock())) return true;
  const r = await LocalAuthentication.authenticateAsync({
    promptMessage: what,
    cancelLabel: t('Cancel'),
  }).catch(() => null);
  if (r?.success !== true) return false;
  provedAt = Date.now();
  return true;
}
/** Another person signing in is asked again. */
export const forgetProof = (): void => void (provedAt = 0);
