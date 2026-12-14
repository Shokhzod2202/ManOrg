/**
 * Pictures for the catalog card. A picture that does not load, or is not a picture, is skipped.
 * Nothing here is fetched from the public internet at startup: only the URLs the card already
 * returned, each with a short timeout.
 */

const TIMEOUT_MS = 1200;
const MAX_BYTES = 2_000_000;

export type OgMime = 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp';

export function sniffImage(buf: Uint8Array): OgMime | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46) return 'image/gif';
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function httpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** One picture as a data URL, or null. Never throws. */
export async function fetchOgImage(url: string, timeoutMs = TIMEOUT_MS): Promise<string | null> {
  if (!httpUrl(url)) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
    if (!res.ok) return null;
    const buf = new Uint8Array(await res.arrayBuffer());
    if (buf.byteLength < 24 || buf.byteLength > MAX_BYTES) return null;
    const mime = sniffImage(buf);
    if (!mime) return null;
    const bytes = Buffer.from(buf);
    return `data:${mime};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

/** The pictures that loaded, in the same order, with the rest left out. */
export async function fetchOgImages(urls: string[], timeoutMs = TIMEOUT_MS): Promise<string[]> {
  const loaded = await Promise.all(urls.slice(0, 6).map((url) => fetchOgImage(url, timeoutMs)));
  return loaded.filter((u): u is string => !!u);
}
