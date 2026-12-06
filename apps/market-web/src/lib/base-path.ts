/**
 * Path prefix this app is served under when it shares one domain with the other Haydar apps
 * (haydar.store/bakery, /store, /admin). Empty when it has its own host name (the current setup).
 * Set at build time with NEXT_PUBLIC_BASE_PATH. Next prefixes <Link>, the router and its own assets,
 * but not plain <img src>, fetch() or cookie paths, so those go through withBase().
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? '';
export const withBase = (path: string): string => `${BASE_PATH}${path}`;