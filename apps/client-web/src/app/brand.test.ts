import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const css = [
  readFileSync(join(here, 'globals.css'), 'utf8'),
  readFileSync(join(here, 'client.css'), 'utf8'),
].join('\n');

/** Brand blues retired when the client app took the HayPay green (2026-12-15). */
const OLD_BLUE = [
  '#2456e6',
  '#1a43bd',
  '#2563eb',
  '#e8eeff',
  '#4f7bff',
  '#6f95ff',
  '#8eaaff',
  '#b9c9fb',
  '#8ea8f5',
  '#7290ea',
  '#0b1220',
  '#ff4d4f',
];

describe('HayPay colours (2026-12-15)', () => {
  it('uses the logo green and gold', () => {
    expect(css).toContain('--green: #006347');
    expect(css).toContain('--green-deep: #004f38');
    expect(css).toContain('--green-soft: #e5f3ec');
    expect(css).toContain('--green-disabled: #d5ebe2');
    expect(css).toContain('--gold: #e89923');
    expect(css).toContain('--on-gold: #101828');
  });

  it('leaves none of the old blue', () => {
    for (const hex of OLD_BLUE) expect(css.toLowerCase()).not.toContain(hex);
    expect(css).not.toMatch(/rgba\(\s*36\s*,\s*86\s*,\s*230/);
    expect(css).not.toMatch(/blue-\d/);
  });
});
