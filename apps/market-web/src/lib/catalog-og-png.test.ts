import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { catalogImageDetail, catalogMonogram, catalogTitle } from './catalog-og';
import { loadHaydarMark, renderCatalogPng } from './catalog-og-png';
import { fetchOgImage } from './og-images';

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

  it('fills the round logo spot with the stored WebP logo (issue 69)', async () => {
    const webp = await sharp({
      create: { width: 256, height: 256, channels: 3, background: '#cc2200' },
    })
      .webp()
      .toBuffer();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Uint8Array(webp))),
    );
    const logo = await fetchOgImage('https://cdn.example/logo').finally(() =>
      vi.unstubAllGlobals(),
    );
    const card = { headline: 'Smart Catalog of Asorty Group', detail: '12 products', photos: [] };
    const middle = async (picture: string | null) => {
      const bytes = await renderCatalogPng({
        ...card,
        monogram: catalogMonogram('Asorty Group'),
        logo: picture,
        mark: null,
      });
      // The left edge of the round spot, beside where the initials stand.
      const { data } = await sharp(bytes)
        .extract({ left: 66, top: 96, width: 1, height: 1 })
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      return [...data];
    };
    const [r, g, b] = await middle(logo);
    expect(r).toBeGreaterThan(180);
    expect(g).toBeLessThan(80);
    expect(b).toBeLessThan(60);
    // No logo: the initials on blue, never a blank circle.
    expect(await middle(null)).toEqual([0x24, 0x56, 0xe6]);
  }, 20_000);
});
