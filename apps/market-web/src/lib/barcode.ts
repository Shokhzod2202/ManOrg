/**
 * Decided 2026-12-07 (owner: "there is no scan with the built-in camera"): every phone scans with
 * its camera. Chrome on Android has a built-in barcode reader; Safari on iPhone does not, so there
 * the open-source zxing reader runs instead (WebAssembly, served from this app, loaded only when
 * needed and then cached by the browser).
 */

export interface Detected {
  rawValue: string;
}
export interface Detector {
  detect(source: HTMLVideoElement | HTMLCanvasElement): Promise<Detected[]>;
}
interface DetectorClass {
  new (opts?: { formats?: string[] }): Detector;
  getSupportedFormats?: () => Promise<string[]>;
}

/** Shop barcodes (EAN/UPC), box and shelf labels (Code 128/39, ITF) and QR codes. */
export const FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'qr_code',
];

let loading: Promise<Detector> | null = null;

/** The reader this browser can use. The first call starts loading it; later calls share it. */
export function loadDetector(): Promise<Detector> {
  loading ??= (async () => {
    const native = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
    if (native) {
      const have = (await native.getSupportedFormats?.().catch(() => [])) ?? [];
      const formats = FORMATS.filter((f) => have.includes(f));
      if (formats.includes('ean_13')) return new native({ formats });
    }
    const zxing = await import('barcode-detector/ponyfill');
    // The bundler copies the reader next to the app's other files, so it works under any base path.
    const wasm = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;
    zxing.prepareZXingModule({
      overrides: {
        locateFile: (path: string, prefix: string) =>
          path.endsWith('.wasm') ? wasm : prefix + path,
      },
      fireImmediately: true,
    });
    return new zxing.BarcodeDetector({ formats: FORMATS as never });
  })();
  loading.catch(() => {
    loading = null;
  });
  return loading;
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

/**
 * The same code read again within this time is the same item still in front of the camera, not a
 * second one.
 */
export const REPEAT_MS = 2500;

export function isRepeat(
  last: { code: string; at: number } | null,
  code: string,
  now: number,
): boolean {
  return Boolean(last && last.code === code && now - last.at < REPEAT_MS);
}
