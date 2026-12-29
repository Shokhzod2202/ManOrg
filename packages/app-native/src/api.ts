import { createClient, createCopies } from '@manorg/app-core';
import { db } from './db';
import { t } from './i18n';
import { app } from './setup';
import { tokens } from './tokens';

export { ApiError, transient } from '@manorg/app-core';

const outListeners = new Set<() => void>();
/** Called when the session ended, by the person or by the server. */
export function onSignedOut(f: () => void): () => void {
  outListeners.add(f);
  return () => void outListeners.delete(f);
}

export const api = createClient({
  baseUrl: () => app().origin,
  organization: () => app().organization?.() ?? null,
  tokens,
  say: t,
  onSignedOut: () => {
    for (const f of outListeners) f();
  },
});

/** Whose copies are shown: the signed-in person, or a guest. */
export const WHO = 'who';
export const copies = createCopies(db.copies, () => db.get(WHO) ?? 'guest');
