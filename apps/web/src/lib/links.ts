/**
 * Decided 2026-12-06: a wholesale distributor can be created from Settings here, but it works in
 * the store app (store.haydar.store, apps/market-web), which holds its products, price tiers and
 * stores. The Bakery app lists it and opens it there.
 */
export const STORE_APP_URL = process.env.NEXT_PUBLIC_STORE_APP_URL ?? 'https://store.haydar.store';
/** The store app, opened in the given organization. */
export const storeAppLink = (orgId: string) =>
  `${STORE_APP_URL}/app?org=${encodeURIComponent(orgId)}`;
