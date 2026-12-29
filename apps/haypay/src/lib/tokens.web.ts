import type { TokenStore } from '@manorg/app-core';

/** Only for looking at the screens in a computer's browser while building. */
const NAME = 'haypay.session';
export const tokens: TokenStore = {
  read: async () => localStorage.getItem(NAME),
  write: async (t) => (t === null ? localStorage.removeItem(NAME) : localStorage.setItem(NAME, t)),
};
