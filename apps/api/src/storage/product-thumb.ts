/**
 * Public catalog photos (decided 2026-12-14): the original stays as uploaded, and a copy about
 * 360 px on the long edge is what the grid shows. sharp is loaded on first use, as for profile
 * pictures (avatar-image.ts): if its native part is missing, the API still runs and the grid
 * shows the original.
 */
export const PRODUCT_THUMB_EDGE = 360;
/** A copy larger than this is written again at a lower quality. Real photos land under it. */
const TARGET_BYTES = 40 * 1024;

type SharpFn = typeof import('sharp');
let loaded: Promise<SharpFn | null> | null = null;

function sharp(): Promise<SharpFn | null> {
  loaded ??= import('sharp')
    .then((m) => (m as { default?: SharpFn }).default ?? (m as unknown as SharpFn))
    .catch(() => null);
  return loaded;
}

/** A WebP whose long edge is at most 360 px; null when the bytes are not a picture. */
export async function smallProductPhoto(original: Buffer): Promise<Buffer | null> {
  const s = await sharp();
  if (!s) return null;
  try {
    let body: Buffer | null = null;
    for (const quality of [60, 45, 32]) {
      body = await s(original, { failOn: 'none', limitInputPixels: 80_000_000 })
        .rotate()
        .resize(PRODUCT_THUMB_EDGE, PRODUCT_THUMB_EDGE, {
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4 })
        .toBuffer();
      if (body.length <= TARGET_BYTES) break;
    }
    return body;
  } catch {
    return null;
  }
}
