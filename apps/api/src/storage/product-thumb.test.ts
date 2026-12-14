import { describe, expect, it } from 'vitest';
import { backfillProductThumbs, type ThumbStorage } from './product-thumb-backfill';
import { PRODUCT_THUMB_EDGE, smallProductPhoto } from './product-thumb';
import { imageCacheControl, productThumbKey } from './storage-keys';

const ORG = '0b7e9c1a-2f4d-4e6b-9a8c-1d2e3f4a5b6c';
const UUID = '123e4567-e89b-12d3-a456-426614174000';

class Mem implements ThumbStorage {
  files = new Map<string, Buffer>();
  puts: string[] = [];

  async exists(key: string): Promise<boolean> {
    return this.files.has(key);
  }

  async read(key: string): Promise<Buffer | null> {
    return this.files.get(key) ?? null;
  }

  async put(key: string, body: Buffer): Promise<void> {
    this.files.set(key, Buffer.from(body));
    this.puts.push(key);
  }
}

describe('product photo copies (decided 2026-12-14)', () => {
  it('names the copy beside the original, for product pictures only', () => {
    expect(productThumbKey(`${ORG}.product.${UUID}.jpg`)).toBe(`${ORG}.thumb.${UUID}.webp`);
    expect(productThumbKey(`${ORG}.avatar.${UUID}.jpg`)).toBeNull();
    expect(productThumbKey('../etc/passwd')).toBeNull();
  });

  it('shrinks a large picture to a WebP at most 360 px and refuses bytes that are not a picture', async () => {
    const sharp = (await import('sharp')).default;
    const width = 1400;
    const height = 1000;
    const raw = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const i = (y * width + x) * 3;
        raw[i] = Math.floor((x / width) * 255);
        raw[i + 1] = Math.floor((y / height) * 180);
        raw[i + 2] = (x + y) % 256;
      }
    }
    const big = await sharp(raw, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 85 })
      .toBuffer();
    const before = Buffer.from(big);
    const small = await smallProductPhoto(big);
    expect(small).not.toBeNull();
    expect(big.equals(before)).toBe(true);
    const meta = await sharp(small!).metadata();
    const longEdge = Math.max(meta.width ?? 0, meta.height ?? 0);
    expect(meta.format).toBe('webp');
    expect(longEdge).toBe(PRODUCT_THUMB_EDGE);
    expect(longEdge).toBeGreaterThanOrEqual(320);
    expect(longEdge).toBeLessThanOrEqual(400);
    expect(small!.length).toBeLessThanOrEqual(40 * 1024);
    expect(small!.length).toBeLessThan(big.length);
    expect(await smallProductPhoto(Buffer.from('not a picture'))).toBeNull();
  });

  it('caches images for a year and leaves other files on the short private cache', () => {
    expect(imageCacheControl('jpg', 2_000_000_000, 1_700_000_000)).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(imageCacheControl('webp', 1, 0)).toBe('public, max-age=31536000, immutable');
    expect(imageCacheControl('pdf', 1_700_000_100, 1_700_000_000)).toBe('private, max-age=100');
    expect(imageCacheControl('mp4', 1_700_086_400, 1_700_000_000)).toBe('private, max-age=86400');
  });
});

describe('product photo backfill', () => {
  it('makes a copy once, keeps the original, and skips a file that is not a picture', async () => {
    const sharp = (await import('sharp')).default;
    const jpeg = await sharp({
      create: { width: 800, height: 600, channels: 3, background: '#c08040' },
    })
      .jpeg()
      .toBuffer();
    const key = `${ORG}.product.${UUID}.jpg`;
    const mem = new Mem();
    mem.files.set(key, Buffer.from(jpeg));
    const bad = `${ORG}.product.223e4567-e89b-12d3-a456-426614174000.png`;
    mem.files.set(bad, Buffer.from('not a picture'));
    const other = `${ORG}.avatar.${UUID}.png`;
    mem.files.set(other, Buffer.from(jpeg));

    const first = await backfillProductThumbs(mem, [key, key, bad, other, '']);
    expect(first).toMatchObject({ seen: 3, made: 1, failed: 1, skipped: 1, already: 0 });
    const thumb = productThumbKey(key)!;
    expect(mem.files.get(thumb)?.length).toBeGreaterThan(0);
    expect(mem.files.get(key)?.equals(jpeg)).toBe(true);
    expect(mem.files.has(productThumbKey(bad)!)).toBe(false);
    expect(mem.puts).toEqual([thumb]);

    const again = await backfillProductThumbs(mem, [key, bad]);
    expect(again).toMatchObject({ made: 0, already: 1, failed: 1 });
    expect(mem.files.get(key)?.equals(jpeg)).toBe(true);
    expect(mem.puts).toEqual([thumb]);
  });
});
