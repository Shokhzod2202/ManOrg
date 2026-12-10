/**
 * Decided 2026-12-08 (owner): pictures for many products at once. A ZIP or several photos are
 * read in the browser; each file is matched to a product by the code in its file name
 * (`10040.jpg`, `10040_hot-pepper.png`, `photos/10040 - jar.webp`).
 */

export interface PictureFile {
  /** The file name without folders, as shown to the person. */
  name: string;
  blob: Blob;
}

const IMAGE = /\.(jpe?g|png|webp)$/i;
const TYPES: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

export const isPictureName = (name: string) => IMAGE.test(name);

/** The codes a file name may stand for, most exact first. */
export function codeCandidates(fileName: string): string[] {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const stem = base.replace(/\.[^.]+$/, '').trim();
  if (!stem) return [];
  const out = [stem];
  const first = stem.split(/\s+|_/)[0]!;
  if (first) out.push(first);
  const dash = first.split('-')[0]!;
  if (dash) out.push(dash);
  return [...new Set(out)];
}

/** Reads the pictures in a ZIP file. Folders, hidden files (macOS `__MACOSX`) and others are left out. */
export async function readZip(zip: Blob): Promise<PictureFile[]> {
  const buf = new Uint8Array(await zip.arrayBuffer());
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // The end-of-central-directory record is in the last 64 KB + 22 bytes.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip');
  const entries = view.getUint16(eocd + 10, true);
  let at = view.getUint32(eocd + 16, true);
  const out: PictureFile[] = [];
  const utf8 = new TextDecoder();
  for (let n = 0; n < entries; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('bad zip');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const path = utf8.decode(buf.subarray(at + 46, at + 46 + nameLen));
    at += 46 + nameLen + extraLen + commentLen;
    const name = path.split('/').pop() ?? '';
    if (!name || name.startsWith('.') || path.includes('__MACOSX/') || !isPictureName(name))
      continue;
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = buf.slice(start, start + size);
    const type = TYPES[name.split('.').pop()!.toLowerCase()]!;
    if (method === 0) out.push({ name, blob: new Blob([raw], { type }) });
    else if (method === 8) {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const data = await new Response(stream).arrayBuffer();
      out.push({ name, blob: new Blob([data], { type }) });
    }
  }
  return out;
}

/** The pictures among chosen files: photos as they are, and the photos inside any ZIP. */
export async function pictureFiles(files: File[]): Promise<PictureFile[]> {
  const out: PictureFile[] = [];
  for (const f of files) {
    if (/\.zip$/i.test(f.name) || f.type === 'application/zip') out.push(...(await readZip(f)));
    else if (isPictureName(f.name)) out.push({ name: f.name, blob: f });
  }
  return out;
}

/** The largest picture the API takes. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/**
 * Decided 2026-12-10 (owner): a phone photo is often over 5 MB (a copied one comes as a large PNG).
 * Such a picture, or one in another format (HEIC), is redrawn as a JPEG of at most 2000 px a side.
 * In the browser only; anything it cannot draw is left as it is.
 */
export async function shrinkPicture(f: PictureFile): Promise<PictureFile> {
  const fits = f.blob.size <= MAX_PICTURE_BYTES && /^image\/(jpeg|png|webp)$/.test(f.blob.type);
  if (fits || typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return f;
  try {
    const img = await createImageBitmap(f.blob);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    img.close();
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) return f;
    return { name: f.name.replace(/\.[^.]+$/, '') + '.jpg', blob };
  } catch {
    return f;
  }
}

/**
 * Decided 2026-12-10 (owner: "add paste for files I copy on my phone"): the pictures on the
 * clipboard. A copied picture has no file name, so it is called `pasted-1.png` and so on; the
 * person types its product code. Files pasted with their names (a computer, some phones) keep them.
 */
export async function clipboardPictures(start = 1): Promise<PictureFile[]> {
  const items = await navigator.clipboard.read();
  const out: PictureFile[] = [];
  for (const item of items) {
    const type = item.types.find((x) => x.startsWith('image/'));
    if (!type) continue;
    const blob = await item.getType(type);
    const ext = type
      .split('/')[1]!
      .replace('jpeg', 'jpg')
      .replace(/[^a-z0-9]/g, '');
    out.push({ name: `pasted-${start + out.length}.${ext}`, blob });
  }
  return out;
}

/** Pictures pasted into the page (Ctrl+V, or Paste on a text box), with their names when given. */
export function pastedPictures(data: DataTransfer | null, start = 1): PictureFile[] {
  const out: PictureFile[] = [];
  for (const f of [...(data?.files ?? [])]) {
    if (!f.type.startsWith('image/')) continue;
    const named = f.name && !/^image\.(png|jpe?g|gif|heic|webp)$/i.test(f.name);
    const ext = (f.type.split('/')[1] ?? 'png').replace('jpeg', 'jpg');
    out.push({ name: named ? f.name : `pasted-${start + out.length}.${ext}`, blob: f });
  }
  return out;
}
