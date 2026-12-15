import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { readBarcodes } from 'zxing-wasm/reader';
import { HEAD_TOP, PAGE_H, PAGE_W, PT_PER_MM, QR_MM } from './layout';
import { posterQrText, qrMatrix } from './model';
import { buildPosterPdf, type PosterFontBytes } from './pdf';

// The browser file (dist/fontkit.es.js) is `export default fontkit` only. Node and Vitest
// resolve the CJS build, which has a named create, so a raw namespace import passes here
// and throws in the browser. This mock is the browser shape.
vi.mock('@pdf-lib/fontkit', async () => {
  const real = await vi.importActual<Record<string, unknown>>('@pdf-lib/fontkit');
  const nested = real.default;
  const fontkit = nested && typeof nested === 'object' ? nested : real;
  return { default: fontkit };
});

const join = 'https://haydar.store/client/join/store-1/secret-token';
const fontsDir = new URL('../../../public/poster-fonts/', import.meta.url);

function font(name: string): Uint8Array {
  return new Uint8Array(readFileSync(new URL(name, fontsDir)));
}

const fonts: PosterFontBytes = {
  jakarta600: font('PlusJakartaSans-SemiBold.ttf'),
  jakarta700: font('PlusJakartaSans-Bold.ttf'),
  jakarta800: font('PlusJakartaSans-ExtraBold.ttf'),
  kr700: font('NotoSansKR-Bold.woff'),
  kr800: font('NotoSansKR-ExtraBold.woff'),
  cy700: font('NotoSans-Cyrillic-Bold.woff'),
  cy800: font('NotoSans-Cyrillic-ExtraBold.woff'),
};

async function renderPng(pdf: Uint8Array): Promise<{ png: Uint8Array; scale: number }> {
  const mupdf = await import('mupdf');
  const doc = mupdf.Document.openDocument(pdf, 'application/pdf');
  const page = doc.loadPage(0);
  // 4 PDF points per pixel is too coarse for a 170 mm code; 150 dpi keeps modules crisp.
  const scale = 150 / 72;
  const png = page
    .toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false)
    .asPNG();
  return { png, scale };
}

describe('join poster PDF', () => {
  it('is one A3 page in each language, and the QR is the join link with src=qr', async () => {
    const built = await Promise.all(
      (['en', 'ko', 'uz', 'ru'] as const).map(async (locale) => ({
        locale,
        pdf: await buildPosterPdf(
          {
            joinUrl: join,
            storeName: locale === 'ko' ? '쇼호나' : 'Shohona',
            locale,
            bonus: { pay: 10000, get: 11000 },
            logo: null,
          },
          fonts,
        ),
      })),
    );

    for (const { pdf } of built) {
      expect(Buffer.from(pdf.subarray(0, 5)).toString('ascii')).toBe('%PDF-');
      expect(pdf.byteLength).toBeGreaterThan(10_000);
      // The token is only the QR pattern, never a string in the file.
      expect(Buffer.from(pdf).includes(Buffer.from('secret-token'))).toBe(false);
    }

    const first = built[0];
    if (!first) throw new Error('missing poster');
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(first.pdf);
    expect(doc.getPageCount()).toBe(1);
    const page = doc.getPage(0);
    expect(page.getWidth()).toBeCloseTo(PAGE_W * PT_PER_MM, 2);
    expect(page.getHeight()).toBeCloseTo(PAGE_H * PT_PER_MM, 2);

    const { png, scale } = await renderPng(first.pdf);
    const found = await readBarcodes(png, {
      formats: ['QRCode'],
      tryHarder: true,
      maxNumberOfSymbols: 1,
    });
    expect(found.map((code) => code.text)).toEqual([`${join}?src=qr`]);
    const box = found[0]?.position;
    expect(box).toBeTruthy();
    const widthPx = Math.hypot(box!.topRight.x - box!.topLeft.x, box!.topRight.y - box!.topLeft.y);
    const widthMm = widthPx / scale / PT_PER_MM;
    // Readers report the symbol, not the quiet zone. The drawn box is 170 mm including it.
    const { n, total } = qrMatrix(posterQrText(join));
    expect(widthMm).toBeCloseTo((n / total) * QR_MM, 0);

    const korean = built.find((item) => item.locale === 'ko');
    if (!korean) throw new Error('missing Korean poster');
    // Hangul is drawn as paths. The subsetted Noto file does not paint in readers.
    expect(Buffer.from(korean.pdf).includes(Buffer.from('NotoSansKR'))).toBe(false);
    const mupdf = await import('mupdf');
    const docKo = mupdf.Document.openDocument(korean.pdf, 'application/pdf');
    const pix = docKo
      .loadPage(0)
      .toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false);
    const pxPerMm = scale * PT_PER_MM;
    const x0 = Math.floor(15 * pxPerMm);
    const x1 = Math.floor(280 * pxPerMm);
    const y0 = Math.floor(HEAD_TOP * pxPerMm);
    const y1 = Math.floor((HEAD_TOP + 90) * pxPerMm);
    const samples = pix.getPixels();
    const comps = pix.getNumberOfComponents();
    const stride = pix.getStride();
    let light = 0;
    let seen = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * stride + x * comps;
        const r = samples[i] ?? 0;
        const g = samples[i + 1] ?? 0;
        const b = samples[i + 2] ?? 0;
        const white = r > 230 && g > 230 && b > 230;
        const gold = r > 220 && g > 170 && b < 170;
        if (white || gold) light++;
        seen++;
      }
    }
    expect(light / seen).toBeGreaterThan(0.04);
  }, 60_000);
});
