/**
 * The path the client app is served under ('' locally, '/client' at haydar.store/client). Next adds
 * it to pages and links; calls made with fetch() add it here.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_CLIENT_BASE_PATH ?? '';

/** A path on this app's own server, for fetch(), with the base path in front. */
export const own = (path: string): string => `${BASE_PATH}${path}`;
