/** Bottom tabs. Scan is the store you are shopping. */
const TABS = ['/app/stores', '/app/coupons', '/app/scan', '/app/purchases', '/app/settings'];

/** The store id in `/app/stores/:id/chat`, or null. */
export function storeChatId(path: string): string | null {
  return /^\/app\/stores\/([^/]+)\/chat$/.exec(path)?.[1] ?? null;
}

/**
 * The store chat and the basket are the store you are shopping, opened from Scan.
 * They light Scan, the same tab as that page. A store's own page stays under Stores.
 */
export function tabSelected(path: string, href: string): boolean {
  if (path === '/app/basket' || storeChatId(path)) return href === '/app/scan';
  return path === href || path.startsWith(`${href}/`);
}

/** The shared top bar: the five tabs, plus the store chat and the basket. */
export function showAppBar(path: string): boolean {
  return TABS.includes(path) || path === '/app/basket' || storeChatId(path) !== null;
}

/** Where the chevron in that bar goes. Null on a tab, which has no back chevron. */
export function barBack(path: string): string | null {
  if (path === '/app/basket') return '/app/scan';
  const id = storeChatId(path);
  return id ? `/app/stores/${id}` : null;
}
