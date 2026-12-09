/**
 * Where bakery (producer) organizations open until the Bakery app and this app merge.
 * Production serves the Bakery app at haydar.store/bakery (bakery.haydar.store still works).
 */
export const BAKERY_APP_URL =
  process.env.NEXT_PUBLIC_BAKERY_APP_URL ?? 'https://haydar.store/bakery';

/**
 * Decided 2026-12-09 (docs/client/MANUAL.md): the client app, where shoppers join a store and pay
 * from their phone. Production serves it at haydar.store/client.
 */
export const CLIENT_APP_URL =
  process.env.NEXT_PUBLIC_CLIENT_APP_URL ?? 'https://haydar.store/client';
