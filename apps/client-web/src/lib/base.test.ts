import { describe, expect, it } from 'vitest';
import { logoSrc } from './base';

describe('logoSrc', () => {
  it('keeps a signed or embedded logo and prefixes a root-relative one', () => {
    expect(logoSrc('https://files.example/logo.png?signature=1')).toBe(
      'https://files.example/logo.png?signature=1',
    );
    expect(logoSrc('data:image/svg+xml,abc')).toBe('data:image/svg+xml,abc');
    expect(logoSrc('/api/v1/files/logo')).toMatch(/\/api\/v1\/files\/logo$/);
  });
});
