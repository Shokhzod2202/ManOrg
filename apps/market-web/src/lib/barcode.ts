import { MIN_LINES, ZXING_FORMATS } from './scan-formats';

export { MIN_LINES, ZXING_FORMATS };

/**
 * Decided 2026-12-07 (owner: "there is no scan with the built-in camera"; then "make it faster"):
 * every phone scans with its camera. Chrome on Android has a built-in barcode reader; Safari on
 * iPhone does not, so there the open-source zxing reader runs instead (WebAssembly served by this
 * app, loaded on first use and then cached by the browser).
 *
 * Speed: only the part of the picture inside the scan frame is read, scaled to a size that still
 * keeps every bar sharp, up to about 15 times a second. Every few reads the whole picture is read
 * too, turned as well, for a code held outside the frame or upright. The zxing reader runs in a
 * background thread so the screen stays smooth on slower phones.
 */

/**
 * Shop barcodes (EAN/UPC), box labels (Code 128), QR codes and, decided 2026-12-19 (owner: "every
 * type of barcode, like a real scanner"), the other kinds shop scanners read on goods: ITF-14 on
 * cartons, GS1 DataBar on fresh food and DataMatrix. Weak kinds that misread easily (Code 39,
 * Codabar) stay off, as on most shop scanners.
 */
export const FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'qr_code',
  'itf',
  'data_matrix',
];
/**
 * The code to look up, or null when the read is not worth taking. GS1 codes name the item by its
 * GTIN: DataBar and GS1 DataMatrix/QR as (01) and 14 digits, ITF-14 as 14 digits. A GTIN-14 that
 * starts with 0 is the pack's own EAN-13/UPC, so the product is found by its usual barcode.
 */
export function settle(text: string, format: string | null | undefined): string | null {
  const value = text.trim();
  if (!value) return null;
  const kind = (format ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const gtin14 = (g: string) => (validGtin(g) ? (g.startsWith('0') ? g.slice(1) : g) : null);
  const ai = /^\(01\)(\d{14})/.exec(value);
  if (ai?.[1]) return gtin14(ai[1]);
  if (kind.startsWith('databar')) {
    const raw = /^01(\d{14})/.exec(value);
    return raw?.[1] ? gtin14(raw[1]) : null;
  }
  if (kind === 'itf' || kind === 'itf14') return /^\d{14}$/.test(value) ? gtin14(value) : null;
  if (['ean13', 'ean8', 'upca'].includes(kind)) return validGtin(value) ? value : null;
  return value;
}

interface NativeDetector {
  detect(source: HTMLCanvasElement): Promise<{ rawValue: string; format?: string }[]>;
}

/**
 * True when a shop barcode's last digit matches the rest (EAN-13, EAN-8, UPC-A). A misread
 * almost never passes, so a wrong number is not looked up (owner, 2026-12-07: a pack read as
 * 647149845132).
 */
export function validGtin(code: string): boolean {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  const digits = code.split('').map(Number);
  const check = digits.pop() as number;
  const sum = digits.reverse().reduce((acc, d, i) => acc + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === check;
}

/** Whether a code the phone's own reader found is worth taking. */
export function plausible(format: string | undefined, value: string): boolean {
  return settle(value, format) !== null;
}
interface NativeDetectorClass {
  new (opts?: { formats?: string[] }): NativeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Reads one code from a picture, or null. `wide`: also try harder (turned, whole picture). */
export type Reader = (canvas: HTMLCanvasElement, wide: boolean) => Promise<string | null>;

let loading: Promise<Reader> | null = null;

/** The reader this browser can use. The first call starts loading it; later calls share it. */
export function loadReader(): Promise<Reader> {
  loading ??= (async (): Promise<Reader> => {
    const native = (window as unknown as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
    if (native) {
      const have = (await native.getSupportedFormats?.().catch(() => [])) ?? [];
      const formats = FORMATS.filter((f) => have.includes(f));
      if (formats.includes('ean_13')) {
        const d = new native({ formats });
        return async (canvas) => {
          const found = await d.detect(canvas).catch(() => []);
          for (const f of found) {
            const text = settle(f.rawValue ?? '', f.format);
            if (text) return text;
          }
          return null;
        };
      }
    }
    const inWorker = await workerReader();
    if (inWorker) return inWorker;
    const zxing = await import('zxing-wasm/reader');
    // The bundler copies the reader next to the app's other files, so it works under any base path.
    const wasm = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;
    await zxing.prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) =>
          path.endsWith('.wasm') ? wasm : prefix + path,
      },
      fireImmediately: true,
    });
    return async (canvas, wide) => {
      const image = pixels(canvas);
      if (!image) return null;
      const found = await zxing
        .readBarcodes(image, {
          formats: [...ZXING_FORMATS],
          tryHarder: true,
          tryRotate: wide,
          tryInvert: false,
          tryDownscale: true,
          maxNumberOfSymbols: 1,
          minLineCount: MIN_LINES,
          textMode: 'HRI',
        })
        .catch(() => []);
      for (const r of found) {
        const text = r.isValid ? settle(r.text, r.format) : null;
        if (text) return text;
      }
      return null;
    };
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Pixels of the picture a reader reads, from the canvas the camera frame was drawn on. */
function pixels(canvas: HTMLCanvasElement): ImageData | null {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return ctx ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
}

/**
 * The zxing reader in a background thread (lib/scan-worker.ts), so reading never holds up the
 * screen. Null where workers cannot run it; the caller then reads on the page.
 */
async function workerReader(): Promise<Reader | null> {
  if (typeof Worker === 'undefined') return null;
  let worker: Worker;
  try {
    worker = new Worker(new URL('./scan-worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
  let seq = 0;
  const waiting = new Map<number, (text: string | null) => void>();
  const ask = (image?: ImageData, wide?: boolean) =>
    new Promise<string | null>((done) => {
      const id = ++seq;
      // A read that never comes back (thread busy or gone) must not stop the scanning.
      const timer = image ? setTimeout(() => waiting.get(id)?.(null), 4000) : undefined;
      waiting.set(id, (text) => {
        clearTimeout(timer);
        waiting.delete(id);
        done(text);
      });
      if (image) worker.postMessage({ id, image, wide }, [image.data.buffer]);
      else worker.postMessage({ id });
    });
  const ok = await new Promise<boolean>((done) => {
    const timer = setTimeout(() => done(false), 15_000);
    worker.onerror = () => {
      clearTimeout(timer);
      done(false);
    };
    worker.onmessage = (
      e: MessageEvent<{ id: number; text: string | null; format?: string; failed?: string }>,
    ) => {
      const answer = waiting.get(e.data.id);
      waiting.delete(e.data.id);
      if (e.data.id === 1) {
        clearTimeout(timer);
        done(!e.data.failed);
      }
      answer?.(e.data.text ? settle(e.data.text, e.data.format) : null);
    };
    void ask();
  });
  if (!ok) {
    worker.terminate();
    return null;
  }
  return async (canvas, wide) => {
    const image = pixels(canvas);
    return image ? ask(image, wide) : null;
  };
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Where the on-screen scan frame falls in the camera picture. The picture fills its box like
 * `object-fit: cover` (cropped, centred), so the frame's place on screen maps back to the picture.
 * A margin around it forgives a code held slightly off.
 */
export function frameInPicture(
  picture: { width: number; height: number },
  view: { width: number; height: number },
  frame: Box,
  margin = 0.12,
): Box {
  const scale = Math.max(view.width / picture.width, view.height / picture.height);
  const offX = (picture.width * scale - view.width) / 2;
  const offY = (picture.height * scale - view.height) / 2;
  const mx = frame.w * margin;
  const my = frame.h * margin;
  const x = Math.max(0, (frame.x - mx + offX) / scale);
  const y = Math.max(0, (frame.y - my + offY) / scale);
  const right = Math.min(picture.width, (frame.x + frame.w + mx + offX) / scale);
  const bottom = Math.min(picture.height, (frame.y + frame.h + my + offY) / scale);
  return { x, y, w: Math.max(1, right - x), h: Math.max(1, bottom - y) };
}

/** Scale that keeps a crop at most `max` pixels on its longer side (never enlarges). */
export function fitScale(box: { w: number; h: number }, max: number): number {
  return Math.min(1, max / Math.max(box.w, box.h));
}

export type CameraPermission = 'granted' | 'denied' | 'prompt' | 'unknown';

/** Whether the camera is already allowed, without asking. */
export async function cameraPermission(): Promise<CameraPermission> {
  try {
    const s = await navigator.permissions.query({ name: 'camera' as PermissionName });
    return s.state;
  } catch {
    return 'unknown';
  }
}

export function canUseCamera(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
}

export function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

/** Opened from the Home Screen icon (no address bar). */
export function isInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/**
 * The same code read again within this time is the same item still in front of the camera, not a
 * second one.
 */
export const REPEAT_MS = 2500;

/**
 * A code counts once it was read the same way twice in a row (within this time): one stray
 * misread is never taken. Costs one read (about 0.07 s).
 */
export const CONFIRM_MS = 1000;

export function confirmed(
  seen: { code: string; at: number } | null,
  code: string,
  now: number,
): boolean {
  return Boolean(seen && seen.code === code && now - seen.at < CONFIRM_MS);
}

export function isRepeat(
  last: { code: string; at: number } | null,
  code: string,
  now: number,
): boolean {
  return Boolean(last && last.code === code && now - last.at < REPEAT_MS);
}

/**
 * Decided 2026-12-19 (owner: a pack with barcode 4870259190052 was read again and again as
 * 9150491941670, its bars read backwards with blur). A code no item has waits this long on the
 * Scan tab while the camera keeps reading; the real code, if it comes, replaces it.
 */
export const UNSURE_MS = 1200;
