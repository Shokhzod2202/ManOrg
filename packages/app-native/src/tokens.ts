import type { TokenStore } from '@manorg/app-core';
import * as SecureStore from 'expo-secure-store';
import { app } from './setup';

/** The refresh token: in the Keychain or Keystore, on this phone only, never in a backup. */
const name = () => `${app().id}.session`;
const KEEP = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const tokens: TokenStore = {
  read: () => SecureStore.getItemAsync(name(), KEEP),
  write: (token) =>
    token === null
      ? SecureStore.deleteItemAsync(name(), KEEP)
      : SecureStore.setItemAsync(name(), token, KEEP),
};
