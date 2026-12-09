import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  codeCandidates,
  pastedPictures,
  pictureFiles,
  readZip,
  shrinkPicture,
} from './picture-files';

/** A minimal ZIP: each entry stored (method 0) or deflated (method 8). */
function zip(entries: { path: string; data: Uint8Array; deflate?: boolean }[]): Blob {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = new TextEncoder().encode(e.path);
    const body = e.deflate ? new Uint8Array(deflateRawSync(e.data)) : e.data;
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(8, e.deflate ? 8 : 0, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const c = new Uint8Array(46 + name.length);
    const cv = new DataView(c.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, e.deflate ? 8 : 0, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    c.set(name, 46);
    parts.push(local, body);
    central.push(c);
    offset += local.length + body.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, size, true);
  ev.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end] as BlobPart[]);
}

const bytes = (s: string) => new TextEncoder().encode(s);

describe('matching picture files to product codes', () => {
  it('tries the whole name, then the part before a space or underscore, then before a dash', () => {
    expect(codeCandidates('10040.jpg')).toEqual(['10040']);
    expect(codeCandidates('photos/10040_hot-pepper.png')).toEqual(['10040_hot-pepper', '10040']);
    expect(codeCandidates('RICE-5.webp')).toEqual(['RICE-5', 'RICE']);
    expect(codeCandidates('10040 - jar.JPG')).toEqual(['10040 - jar', '10040']);
    expect(codeCandidates('.jpg')).toEqual([]);
  });
});

describe('reading a ZIP in the browser', () => {
  it('reads stored and deflated pictures and leaves out folders, hidden and other files', async () => {
    const big = 'x'.repeat(5000);
    const files = await readZip(
      zip([
        { path: 'pics/', data: new Uint8Array() },
        { path: 'pics/10040.jpg', data: bytes('jpeg-1') },
        { path: 'pics/10041.png', data: bytes(big), deflate: true },
        { path: '__MACOSX/pics/._10040.jpg', data: bytes('junk') },
        { path: 'pics/.DS_Store', data: bytes('junk') },
        { path: 'pics/readme.txt', data: bytes('hi') },
      ]),
    );
    expect(files.map((f) => f.name)).toEqual(['10040.jpg', '10041.png']);
    expect(await files[0]!.blob.text()).toBe('jpeg-1');
    expect(files[0]!.blob.type).toBe('image/jpeg');
    expect(await files[1]!.blob.text()).toBe(big);
    expect(files[1]!.blob.type).toBe('image/png');
  });

  it('takes photos and ZIPs together', async () => {
    const z = new File([zip([{ path: 'a/1.webp', data: bytes('w') }])], 'set.zip');
    const photo = new File([bytes('p')], '2.jpg', { type: 'image/jpeg' });
    const note = new File([bytes('n')], 'note.pdf');
    const files = await pictureFiles([z, photo, note]);
    expect(files.map((f) => f.name)).toEqual(['1.webp', '2.jpg']);
  });

  it('refuses a file that is not a ZIP', async () => {
    await expect(readZip(new Blob([bytes('nope')]))).rejects.toThrow();
  });
});

describe('pasted pictures (decided 2026-12-10)', () => {
  const file = (name: string, type: string) => new File([new Uint8Array(10)], name, { type });
  const transfer = (files: File[]) => ({ files }) as unknown as DataTransfer;

  it('keeps real names and numbers the nameless ones', () => {
    const got = pastedPictures(
      transfer([
        file('10040.jpg', 'image/jpeg'),
        file('image.png', 'image/png'),
        file('notes.txt', 'text/plain'),
        file('', 'image/jpeg'),
      ]),
      3,
    );
    expect(got.map((f) => f.name)).toEqual(['10040.jpg', 'pasted-4.png', 'pasted-5.jpg']);
  });

  it('leaves a picture that fits as it is', async () => {
    const f = { name: 'a.jpg', blob: new Blob([new Uint8Array(10)], { type: 'image/jpeg' }) };
    expect(await shrinkPicture(f)).toBe(f);
  });
});
