import { describe, expect, it } from 'vitest';
import { withBase } from './base-path';

describe('withBase', () => {
  it('prefixes a public file when the app is served under a base path', () => {
    expect(withBase('/poster-fonts/PlusJakartaSans-Bold.ttf', '')).toBe(
      '/poster-fonts/PlusJakartaSans-Bold.ttf',
    );
    expect(withBase('/poster-fonts/PlusJakartaSans-Bold.ttf', '/store')).toBe(
      '/store/poster-fonts/PlusJakartaSans-Bold.ttf',
    );
    expect(withBase('/poster-fonts/PlusJakartaSans-Bold.ttf', '/store/')).toBe(
      '/store/poster-fonts/PlusJakartaSans-Bold.ttf',
    );
    expect(withBase('/store/poster-fonts/PlusJakartaSans-Bold.ttf', '/store')).toBe(
      '/store/poster-fonts/PlusJakartaSans-Bold.ttf',
    );
  });
});
