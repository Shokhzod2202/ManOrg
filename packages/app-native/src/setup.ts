import type { Dictionaries } from './i18n';
import { setColors, type Palette } from './theme';

/**
 * What differs between the two phone apps (HayPay and Haydar Systems). Each app calls `setUpApp`
 * in a file its first screen imports first; everything else in this package asks for it when used.
 */
export interface AppSetup {
  /** The name people see: "HayPay". */
  name: string;
  /** For file and key names on the phone: "haypay". Never changed after release. */
  id: string;
  /** The server, without a path. */
  origin: string;
  /** Which messages this phone gets (POST /me/devices). */
  push: 'haypay' | 'systems';
  /** English name of Android's message channel. */
  channel: string;
  dictionaries: Dictionaries;
  colors: Palette;
  /** The organization every call acts in; HayPay has none. */
  organization?: () => string | null;
}

let setup: AppSetup | null = null;
export function setUpApp(s: AppSetup): void {
  setup = s;
  setColors(s.colors);
}
export function app(): AppSetup {
  if (!setup) throw new Error('setUpApp was not called');
  return setup;
}
