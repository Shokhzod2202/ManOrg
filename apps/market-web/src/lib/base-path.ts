/**
 * Next's base path ('' locally, '/store' when haydar.store serves this app under /store).
 * Next inlines `__NEXT_ROUTER_BASEPATH` when `basePath` is set. `fetch()` of a public file
 * does not add it, so those URLs go through `withBase`.
 */
export function appBasePath(): string {
  const raw = process.env.__NEXT_ROUTER_BASEPATH ?? '';
  return raw.replace(/\/$/, '');
}

/** An absolute path on this app, with the base path in front when one is set. */
export function withBase(path: string, base = appBasePath()): string {
  const root = base.replace(/\/$/, '');
  if (!root || !path.startsWith('/')) return path;
  if (path === root || path.startsWith(`${root}/`)) return path;
  return `${root}${path}`;
}
