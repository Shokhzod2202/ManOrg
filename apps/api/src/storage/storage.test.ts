import { describe, expect, it } from 'vitest';
import { smallAvatar } from './avatar-image';
import { thumbKey } from './storage-keys';
import { windowedExpiry } from './storage.service';

describe('stable file links (issue #13)', () => {
  it('keeps the same expiry for a whole window, valid at least one TTL ahead', () => {
    const ttl = 300;
    const start = 1_800_000_000_000; // a multiple of 300 s
    const a = windowedExpiry(ttl, start + 1_000);
    const b = windowedExpiry(ttl, start + 299_000);
    expect(a).toBe(b);
    expect(a - Math.floor((start + 299_000) / 1000)).toBeGreaterThanOrEqual(ttl);
    expect(a - Math.floor(start / 1000)).toBeLessThanOrEqual(2 * ttl);
    expect(windowedExpiry(ttl, start + 300_000)).toBe(a + ttl);
  });
});

describe('small avatars (issue #13)', () => {
  it('names the small copy beside the original, for avatars only', () => {
    const id = '0b7e9c1a-2f4d-4e6b-9a8c-1d2e3f4a5b6c';
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    expect(thumbKey(`${id}.avatar.${uuid}.png`)).toBe(`${id}.thumb.${uuid}.webp`);
    expect(thumbKey(`${id}.product.${uuid}.png`)).toBeNull();
    expect(thumbKey('../etc/passwd')).toBeNull();
  });

  it('shrinks a large picture to a 256 px WebP and refuses bytes that are not a picture', async () => {
    const sharp = (await import('sharp')).default;
    const big = await sharp({
      create: { width: 2400, height: 1800, channels: 3, background: '#c08040' },
    })
      .jpeg({ quality: 95 })
      .toBuffer();
    const small = await smallAvatar(big);
    expect(small).not.toBeNull();
    const meta = await sharp(small!).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 256 });
    expect(small!.length).toBeLessThan(80_000);
    expect(await smallAvatar(Buffer.from('not a picture'))).toBeNull();
  });
});
