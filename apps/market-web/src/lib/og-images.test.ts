import { describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { fetchOgImages, sniffImage } from './og-images';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

describe('catalog card pictures', () => {
  it('recognises png, jpeg and a file that is not a picture', () => {
    expect(sniffImage(PNG)).toBe('image/png');
    expect(sniffImage(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      'image/jpeg',
    );
    expect(sniffImage(Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c]))).toBeNull();
  });

  it('keeps a picture that loads and skips the rest', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('/ok')) {
        return new Response(PNG, { headers: { 'content-type': 'image/png' } });
      }
      if (u.includes('/html')) {
        return new Response('<html>no</html>', { headers: { 'content-type': 'text/html' } });
      }
      throw new Error('timed out');
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const out = await fetchOgImages([
        'https://cdn.example/ok',
        'https://cdn.example/html',
        'https://cdn.example/down',
        'file:///etc/passwd',
        'not a url',
      ]);
      expect(out).toEqual([`data:image/png;base64,${PNG.toString('base64')}`]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('turns a WebP into a PNG, which the card can draw, and leaves out a broken one (issue 69)', async () => {
    const webp = await sharp({
      create: { width: 600, height: 600, channels: 3, background: '#cc2200' },
    })
      .webp()
      .toBuffer();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = String(url).includes('/broken') ? webp.subarray(0, 40) : webp;
        return new Response(new Uint8Array(body));
      }),
    );
    try {
      const out = await fetchOgImages(['https://cdn.example/logo', 'https://cdn.example/broken']);
      expect(out).toHaveLength(1);
      expect(out[0]).toMatch(/^data:image\/png;base64,/);
      const png = await sharp(Buffer.from(out[0]!.split(',')[1]!, 'base64')).metadata();
      expect(png).toMatchObject({ format: 'png', width: 440, height: 440 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
