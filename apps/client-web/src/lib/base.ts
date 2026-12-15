/**
 * The path the client app is served under ('' locally, '/client' at haydar.store/client). Next adds
 * it to pages and links; calls made with fetch() add it here.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_CLIENT_BASE_PATH ?? '';

/** A path on this app's own server, for fetch(), with the base path in front. */
export const own = (path: string): string => `${BASE_PATH}${path}`;

/**
 * A store logo from the API. Signed links (http, https, data) are used as they are, the same as
 * before the rebrand. A root-relative path gets this app's base path, so it still loads under
 * /client.
 */
export function logoSrc(url: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return url;
  if (url.startsWith('/')) return own(url);
  return url;
}
