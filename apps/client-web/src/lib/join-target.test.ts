import { describe, expect, it } from 'vitest';
import { joinTarget } from './join-target';

const id = '3f2b9c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

describe('joinTarget (decided 2026-12-10)', () => {
  it('reads a store link or poster in any form', () => {
    for (const s of [
      `https://haydar.store/client/join/${id}/tok_EN-1?src=qr`,
      `haydar.store/join/${id}/tok_EN-1`,
      `  /join/${id}/tok_EN-1  `,
    ])
      expect(joinTarget(s)).toEqual({ storeId: id, token: 'tok_EN-1' });
  });
  it('refuses anything else', () => {
    expect(joinTarget('8801234567890')).toBeNull();
    expect(joinTarget('https://example.com/join/abc/def')).toBeNull();
  });
});
