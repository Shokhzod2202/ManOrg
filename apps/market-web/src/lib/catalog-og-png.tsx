import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ImageResponse } from 'next/og';
import { CatalogOgCard, type OgCardProps } from './catalog-og-card';

/**
 * Draws the catalog card to PNG. Fonts are the Pretendard subsets committed under assets/fonts
 * (Latin, Cyrillic, Uzbek oʻ gʻ ʼ, Hangul). They are read from disk once per process, never from
 * the network. A picture Satori cannot draw is dropped and the card is drawn again without it.
 */

interface Face {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 700;
  style: 'normal';
}

let fontsPromise: Promise<Face[]> | null = null;
let markPromise: Promise<string | null> | null = null;

function fontBuffer(file: string): Promise<ArrayBuffer> {
  return readFile(path.join(process.cwd(), 'assets/fonts', file)).then((buf) => {
    return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  });
}

function loadFonts(): Promise<Face[]> {
  fontsPromise ??= Promise.all([
    fontBuffer('Pretendard-Regular.ttf'),
    fontBuffer('Pretendard-Bold.ttf'),
  ]).then(([regular, bold]) => [
    { name: 'Pretendard', data: regular, weight: 400 as const, style: 'normal' as const },
    { name: 'Pretendard', data: bold, weight: 700 as const, style: 'normal' as const },
  ]);
  return fontsPromise;
}

/** The Haydar mark, as a data URL. Null only when the file is not on disk. */
export function loadHaydarMark(): Promise<string | null> {
  markPromise ??= readFile(path.join(process.cwd(), 'assets/og/haydar-mark.png'))
    .then((buf) => `data:image/png;base64,${buf.toString('base64')}`)
    .catch(() => null);
  return markPromise;
}

async function draw(props: OgCardProps): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const res = new ImageResponse(<CatalogOgCard {...props} />, {
    width: 1200,
    height: 630,
    fonts,
  });
  return new Uint8Array(await res.arrayBuffer());
}

/** PNG bytes. Pictures that fail to draw are left out; the words still render. */
export async function renderCatalogPng(props: OgCardProps): Promise<Uint8Array> {
  try {
    return await draw(props);
  } catch {
    try {
      return await draw({ ...props, photos: [], logo: null });
    } catch {
      return draw({
        headline: 'Haydar',
        detail: 'Wholesale catalogs for stores.',
        monogram: null,
        logo: null,
        photos: [],
        mark: props.mark,
      });
    }
  }
}
