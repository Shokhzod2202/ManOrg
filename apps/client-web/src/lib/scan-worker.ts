/// <reference lib="webworker" />
/**
 * Reads barcodes off the page's main thread, so the screen stays smooth while the camera is on
 * (decided 2026-12-07, owner: lag on a mid-range phone). Used where the browser has no built-in
 * reader (iPhone). The page sends a picture; this answers with the code (and its kind) or null.
 */
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { MIN_LINES, ZXING_FORMATS as FORMATS } from './scan-formats';
const wasm = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;

let ready: Promise<unknown> | null = null;
function prepare() {
  ready ??= prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasm : prefix + path),
    },
    fireImmediately: true,
  });
  return ready;
}

type Ask = { id: number; image?: ImageData; wide?: boolean };

self.onmessage = async (e: MessageEvent<Ask>) => {
  const { id, image, wide } = e.data;
  try {
    await prepare();
    if (!image) {
      self.postMessage({ id, text: null, ready: true });
      return;
    }
    const found = await readBarcodes(image, {
      formats: [...FORMATS],
      tryHarder: true,
      tryRotate: Boolean(wide),
      tryInvert: false,
      tryDownscale: true,
      maxNumberOfSymbols: 1,
      minLineCount: MIN_LINES,
      textMode: 'HRI',
    });
    const hit = found.find((r) => r.isValid && r.text);
    self.postMessage({ id, text: hit ? hit.text.trim() : null, format: hit?.format });
  } catch (err) {
    self.postMessage({ id, text: null, failed: String(err) });
  }
};
