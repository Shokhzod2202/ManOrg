/**
 * Path prefix this app is served under when it shares one domain with the other Haydar apps
 * (haydar.store/bakery, /store, /admin). Empty when it has its own host name.
 * Set at build time with NEXT_PUBLIC_BASE_PATH (Next also inlines it as __NEXT_ROUTER_BASEPATH).
 * Next prefixes <Link>, the router and its own assets, but not plain <img src>, fetch() of a
 * public file or cookie paths, so those go through withBase().
 * (Production merge of main's PR #41 version with the path-prefix version.)
 */
export const BASE_PATH = (
  process.env.NEXT_PUBLIC_BASE_PATH ??
  process.env.__NEXT_ROUTER_BASEPATH ??
  ''
).replace(/\/$/, '');

export function appBasePath(): string {
  return BASE_PATH;
}

/** An absolute path on this app, with the base path in front when one is set. */
export function withBase(path: string, base: string = BASE_PATH): string {
  const root = base.replace(/\/$/, '');
  if (!root || !path.startsWith('/')) return path;
  if (path === root || path.startsWith(`${root}/`)) return path;
  return `${root}${path}`;
}
