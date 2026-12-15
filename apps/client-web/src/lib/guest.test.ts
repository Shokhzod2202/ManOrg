import { describe, expect, it } from 'vitest';
import { lockedForGuest, storePath } from './guest';

describe('guest mode (decided 2026-12-15)', () => {
  it('reads a store through the public routes as a guest', () => {
    expect(storePath('s1', true)).toBe('/client/guest/stores/s1');
    expect(storePath('s1', false)).toBe('/client/stores/s1');
  });

  it('locks the screens that need an account, and nothing else', () => {
    for (const p of [
      '/app/coupons',
      '/app/purchases',
      '/app/purchases/abc',
      '/app/chats',
      '/app/basket',
      '/app/stores/abc/chat',
    ])
      expect(lockedForGuest(p), p).toBe(true);
    for (const p of ['/app/scan', '/app/stores', '/app/stores/abc', '/app/settings'])
      expect(lockedForGuest(p), p).toBe(false);
  });
});
