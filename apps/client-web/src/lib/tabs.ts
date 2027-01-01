/** Bottom tabs. Scan is the store you are shopping. */
const TABS = ['/app/stores', '/app/coupons', '/app/scan', '/app/purchases', '/app/settings'];

/** The store id in `/app/stores/:id/chat`, or null. */
export function storeChatId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)\/chat$/.exec(path)?.[1] ?? null;
}

/** The store id on its own page, `/app/stores/:id`, or null. */
export function storePageId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)$/.exec(path)?.[1] ?? null;
}

/** The store id on its order-for-pickup page, or null. */
export function storePickupId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)\/pickup$/.exec(path)?.[1] ?? null;
}

/** The store id on its ask page, or null. */
export function storeAskId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)\/ask$/.exec(path)?.[1] ?? null;
}

/** The store id on its page of app-only prices, or null. */
export function storeDealsId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)\/deals$/.exec(path)?.[1] ?? null;
}

/** A receipt, `/app/purchases/:id`, or null. The list itself is not one. */
export function purchaseId(path: string): string | null {
  return /^\/app\/purchases\/([^/]+)$/.exec(path)?.[1] ?? null;
}

/**
 * Scan, a store's page, its chat, the basket and a receipt are that store.
 * Home with no store, the stores list and the other tabs are not.
 */
export function insideStore(path: string): boolean {
  return (
    path === '/app/scan' ||
    path === '/app/basket' ||
    storeChatId(path) !== null ||
    storePageId(path) !== null ||
    storePickupId(path) !== null ||
    storeAskId(path) !== null ||
    storeDealsId(path) !== null ||
    purchaseId(path) !== null
  );
}

/**
 * The store chat, its AI manager and the basket are the store you are shopping, opened from Scan.
 * They light Scan, the same tab as that page. A store's own page stays under Stores.
 */
export function tabSelected(path: string, href: string): boolean {
  if (path === '/app/basket' || storeChatId(path) || storeAskId(path) || storeDealsId(path))
    return href === '/app/scan';
  return path === href || path.startsWith(`${href}/`);
}

/** The shared top bar: the five tabs, plus a store's page, its chat, the basket and a receipt. */
export function showAppBar(path: string): boolean {
  return (
    TABS.includes(path) ||
    path === '/app/basket' ||
    storeChatId(path) !== null ||
    storePageId(path) !== null ||
    storePickupId(path) !== null ||
    storeAskId(path) !== null ||
    storeDealsId(path) !== null ||
    purchaseId(path) !== null
  );
}

/** Where the chevron in that bar goes. Null on a tab, which has no back chevron. */
export function barBack(path: string): string | null {
  if (path === '/app/basket') return '/app/scan';
  const chat = storeChatId(path);
  if (chat) return `/app/stores/${chat}`;
  const pickup = storePickupId(path);
  if (pickup) return `/app/stores/${pickup}`;
  const ask = storeAskId(path);
  if (ask) return `/app/stores/${ask}`;
  const deals = storeDealsId(path);
  if (deals) return `/app/stores/${deals}`;
  if (storePageId(path)) return '/app/stores';
  if (purchaseId(path)) return '/app/purchases';
  return null;
}
