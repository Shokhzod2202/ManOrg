import type { TokenStore } from '@manorg/app-core';
import { app } from './setup';

/** Only for looking at the screens in a computer's browser while building. */
const name = () => `${app().id}.session`;
export const tokens: TokenStore = {
  read: async () => localStorage.getItem(name()),
  write: async (t) =>
    t === null ? localStorage.removeItem(name()) : localStorage.setItem(name(), t),
};
