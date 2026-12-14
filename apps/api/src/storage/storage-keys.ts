import { randomUUID } from 'node:crypto';

/**
 * Storage keys are one flat segment, `<organization id>.<kind>.<uuid>.<ext>`, so they can never
 * contain a path, and the organization a file belongs to is part of its name. A profile picture
 * belongs to a person, so its first part is the person's id instead.
 */
/** Decided 2026-12-08: chat photos and shared documents. */
/** Decided 2026-12-10: transfer proofs for client purchases and coupons, and organization logos. */
/** Decided 2026-12-12: photos of barcodes a shopper scanned that the store has not registered. */
export type FileKind =
  | 'product'
  | 'task'
  | 'payment'
  | 'avatar'
  | 'recipe'
  | 'thumb'
  | 'chat'
  | 'document'
  | 'transfer'
  | 'logo'
  | 'scan';
export type ImageExt = 'jpg' | 'png' | 'webp';
/** Recipe videos (decided 2026-11-30). */
export type VideoExt = 'mp4' | 'webm' | 'mov';
/** Payment proofs (F-001 PAY-1) may also be PDF. */
export type FileExt = ImageExt | 'pdf' | VideoExt;

const KEY =
  /^([0-9a-f-]{36})\.(product|task|payment|avatar|recipe|thumb|chat|document|transfer|logo|scan)\.([0-9a-f-]{36})\.(jpg|png|webp|pdf|mp4|webm|mov)$/;

/**
 * Issue #13: the small copy of a profile picture sits next to the original under a name made
 * from it (`<id>.thumb.<uuid>.webp`), so no database row has to point at it and the original is
 * kept. Null for keys that are not profile pictures.
 */
export function thumbKey(avatarKey: string): string | null {
  const m = KEY.exec(avatarKey);
  if (!m || m[2] !== 'avatar') return null;
  return `${m[1]}.thumb.${m[3]}.webp`;
}

/**
 * Decided 2026-12-14: the small copy of a product picture sits next to the original under a name
 * made from it (`<organization id>.thumb.<uuid>.webp`). No database row points at it, and the
 * original is kept. Null for keys that are not product pictures. The id in the name is the
 * picture's own id, so it does not collide with a profile picture's copy.
 */
export function productThumbKey(productKey: string): string | null {
  const m = KEY.exec(productKey);
  if (!m || m[2] !== 'product') return null;
  return `${m[1]}.thumb.${m[3]}.webp`;
}

/** Images never change once stored (a new upload is a new key), so browsers may keep them. */
export function imageCacheControl(
  ext: FileExt,
  expires: number,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  if (ext === 'jpg' || ext === 'png' || ext === 'webp') {
    return 'public, max-age=31536000, immutable';
  }
  const left = expires - nowSec;
  return `private, max-age=${Math.max(0, Math.min(left, 86_400))}`;
}

export function newKey(organizationId: string, kind: FileKind, ext: FileExt): string {
  return `${organizationId}.${kind}.${randomUUID()}.${ext}`;
}

export function parseKey(
  key: string,
): { organizationId: string; kind: FileKind; ext: FileExt } | null {
  const m = KEY.exec(key);
  if (!m) return null;
  return { organizationId: m[1]!, kind: m[2] as FileKind, ext: m[4] as FileExt };
}

export const CONTENT_TYPES: Record<FileExt, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
};

/** A video from the file's first bytes: MP4 or QuickTime (an "ftyp" box), or WebM (EBML). */
export function sniffVideo(buffer: Buffer): VideoExt | null {
  if (buffer.length >= 12 && buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return buffer.subarray(8, 10).toString('ascii') === 'qt' ? 'mov' : 'mp4';
  }
  if (buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])))
    return 'webm';
  return null;
}

/** An image, or a PDF (starts with %PDF-), from the file's first bytes. */
export function sniffProof(buffer: Buffer): FileExt | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  return sniffImage(buffer);
}

/** Detects the image type from the file's first bytes; the client's declared type is ignored. */
export function sniffImage(buffer: Buffer): ImageExt | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
    return 'jpg';
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}
