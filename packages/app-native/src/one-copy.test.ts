import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '../../..');
const mine = join(root, 'packages/app-native');
const peers = Object.keys(
  (
    JSON.parse(readFileSync(join(mine, 'package.json'), 'utf8')) as {
      peerDependencies: Record<string, string>;
    }
  ).peerDependencies,
);
const apps = ['apps/haypay', 'apps/systems'].filter((a) =>
  existsSync(join(root, a, 'package.json')),
);

/**
 * Two copies of the router or the camera in one app break it in ways only a phone shows. pnpm
 * makes a second copy as soon as this package's own dev versions differ from an app's.
 */
describe('one copy of every native package', () => {
  it.each(apps)('%s uses the same ones as app-native', (app) => {
    const at = (from: string, p: string) => realpathSync(join(from, 'node_modules', p));
    const twice = peers.filter((p) => at(mine, p) !== at(join(root, app), p));
    expect(twice).toEqual([]);
  });
});
