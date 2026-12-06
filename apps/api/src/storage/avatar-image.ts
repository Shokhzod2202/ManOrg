/**
 * Issue #13 (decided 2026-12-06): profile pictures are shown small, so a 256 px WebP copy (about
 * 10 to 40 KB) is made for them; phones downloaded the 2 MB original again and again.
 *
 * sharp is loaded on first use, not when the API starts: if its native part is missing on a
 * server, the API still runs and pictures stay as they were uploaded.
 */
export const AVATAR_PX = 256;

type SharpFn = typeof import('sharp');
let loaded: Promise<SharpFn | null> | null = null;

function sharp(): Promise<SharpFn | null> {
  loaded ??= import('sharp')
    .then((m) => (m as { default?: SharpFn }).default ?? (m as unknown as SharpFn))
    .catch(() => null);
  return loaded;
}

/** A square 256 px WebP of the picture, turned the way the camera held it; null if impossible. */
export async function smallAvatar(original: Buffer): Promise<Buffer | null> {
  const s = await sharp();
  if (!s) return null;
  try {
    return await s(original, { failOn: 'none', limitInputPixels: 80_000_000 })
      .rotate()
      .resize(AVATAR_PX, AVATAR_PX, { fit: 'cover', position: 'attention' })
      .webp({ quality: 80, effort: 4 })
      .toBuffer();
  } catch {
    return null;
  }
}
