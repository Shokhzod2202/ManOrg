import type { TokenStore } from '@manorg/app-core';
import * as SecureStore from 'expo-secure-store';

/** The refresh token: in the Keychain or Keystore, on this phone only, never in a backup. */
const NAME = 'haypay.session';
const KEEP = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const tokens: TokenStore = {
  read: () => SecureStore.getItemAsync(NAME, KEEP),
  write: (token) =>
    token === null
      ? SecureStore.deleteItemAsync(NAME, KEEP)
      : SecureStore.setItemAsync(NAME, token, KEEP),
};
