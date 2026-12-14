import { describe, expect, it } from 'vitest';
import { catalogImageDetail, catalogMonogram, catalogTitle } from './catalog-og';
import { loadHaydarMark, renderCatalogPng } from './catalog-og-png';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

function pngSize(buf: Uint8Array): { width: number; height: number } {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

describe('catalog card picture', () => {
  it('draws 1200×630 with Cyrillic, Uzbek and Korean, and survives a bad picture', async () => {
    const mark = await loadHaydarMark();
    const headline = catalogTitle('Ассорти Oʻzbek 아소르티');
    const bytes = await renderCatalogPng({
      headline,
      detail: catalogImageDetail(12, ['Молоко', 'Oʻzbekcha', '우유']),
      monogram: catalogMonogram('Ассорти Oʻzbek'),
      logo: null,
      photos: [`data:image/png;base64,${TINY_PNG.toString('base64')}`, 'data:image/png;base64,@@@'],
      mark,
    });
    expect(Buffer.from(bytes.subarray(0, 8)).toString('hex')).toBe('89504e470d0a1a0a');
    expect(pngSize(bytes)).toEqual({ width: 1200, height: 630 });
    expect(bytes.byteLength).toBeGreaterThan(1000);
  }, 20_000);
});
