import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Decided 2026-12-20 (owner): the distributor's Map tab is HayPay's map, the same in every way.
 * The store app holds a copy of HayPay's map code and data; these checks fail when one side
 * changes without the other.
 */
const MARKET = join(__dirname, '../..');
const CLIENT = join(__dirname, '../../../client-web');
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8');

/** The copied code, with the paths that differ between the two apps put back the same. */
function code(root: string, path: string): string {
  return read(root, path)
    .replace(/'(\.\.\/)+lib\//g, "'lib/")
    .replace(
      /^\/\*\n \* Decided 2026-12-20 \(owner\): the distributor's Map tab[\s\S]*?\*\/\n\n/m,
      '',
    )
    .replace(/withBase\(/g, 'own(')
    .replace("import { withBase } from './base-path';", "import { own } from './base';")
    .replace(
      / \* Decided 2026-12-20 \(owner\): the distributor's Map tab is HayPay's map, so this file[\s\S]*?Change both\.\n/,
      '',
    )
    .replace(
      /\/\*\*\n \* A copy of apps\/client-web\/src\/lib\/directions\.ts[\s\S]*?Change both\.\n \*\n/,
      '/**\n',
    )
    .replace('Allow location for this app in', 'Allow location for HayPay in');
}

describe('the Map tab is a copy of HayPay’s map', () => {
  it.each(['halal-places.json', 'mosques.json'])('public/%s is the same in both apps', (f) => {
    expect(read(MARKET, `public/${f}`)).toBe(read(CLIENT, `public/${f}`));
  });

  it.each([
    ['src/components/haypay-map/stores-map.tsx', 'src/components/stores-map.tsx'],
    ['src/components/haypay-map/near-me.tsx', 'src/components/near-me.tsx'],
    ['src/components/haypay-map/place-card.tsx', 'src/components/place-card.tsx'],
    ['src/components/haypay-map/directions.tsx', 'src/components/directions.tsx'],
    ['src/lib/halal-places.ts', 'src/lib/halal-places.ts'],
    ['src/lib/directions.ts', 'src/lib/directions.ts'],
  ])('%s matches HayPay’s %s', (mine, theirs) => {
    expect(code(MARKET, mine)).toBe(code(CLIENT, theirs));
  });
});
