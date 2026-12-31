import { describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(`${__dirname}/../../../../packages/app-native/src/icon.tsx`, 'utf8');
  return {
    db: { get: () => null, set: () => undefined },
    event: () => ({ fire: () => undefined, on: () => () => undefined }),
    setColors: () => undefined,
    isIcon: (v: string) => new RegExp(`^  ${v}:`, 'm').test(src),
  };
});

import { ACTIONS, actionPath } from './actions';
import { type Membership, menuFor, openOrgs, pickOrg, worksShifts } from './menu';
import { afterSignIn, officeUrl, onPage, stays, webLook } from './office';

const org = (
  type: Membership['organization']['type'],
  o: Partial<Membership> = {},
): Membership => ({
  id: 'm',
  role: 'admin',
  status: 'active',
  owner: false,
  organization: { id: `org-${type}`, name: type, type },
  ...o,
});
const labels = (m: Membership) => menuFor(m).tabs.map((i) => i.label);

describe('the menu of each organization', () => {
  it('has the website’s five tabs in the website’s order', () => {
    expect(labels(org('contractor'))).toEqual(['Today', 'Suppliers', 'Scan', 'Stock', 'More']);
    expect(labels(org('distributor'))).toEqual(['Today', 'Map', 'Stores', 'Warehouse', 'More']);
    expect(labels(org('provider'))).toEqual(['Today', 'Orders', 'Deliveries', 'Shifts', 'More']);
  });

  it('leaves out the wall screen, and every page has an icon and an address', () => {
    for (const type of ['contractor', 'distributor', 'provider'] as const)
      for (const role of ['admin', 'employee'] as const) {
        const menu = menuFor(org(type, { role }));
        const items = [...menu.tabs, ...menu.groups.flatMap((g) => g.items)];
        expect(menu.tabs).toHaveLength(5);
        expect(items.every((i) => i.path.startsWith('/app'))).toBe(true);
        // 'doc' is what a menu picture the app does not have turns into.
        expect(items.filter((i) => i.icon === 'doc')).toEqual([]);
        expect(new Set(items.map((i) => i.path)).size).toBe(items.length);
      }
  });

  it('opens the organization asked for or last used, never a closed one', () => {
    const a = org('contractor');
    const gone = org('provider', { status: 'pending' });
    const deleted = org('distributor');
    deleted.organization.deletedAt = '2026-12-01T00:00:00Z';
    const open = openOrgs([a, gone, deleted]);
    expect(open).toEqual([a]);
    expect(pickOrg(open, 'org-provider', 'org-contractor')).toBe(a);
    expect(pickOrg([], 'x')).toBeNull();
  });

  it('shows shift buttons to staff and Managers, and to a producer’s admin who works shifts', () => {
    expect(worksShifts(org('contractor'))).toBe(false);
    expect(worksShifts(org('contractor', { role: 'employee', manager: true }))).toBe(true);
    expect(worksShifts(org('provider', { worksShifts: true }))).toBe(true);
  });
});

describe('pages of the website inside the app', () => {
  it('open in the right website and organization with the one-time code', () => {
    expect(officeUrl(org('provider'), '/app/people#applications', { userId: 'u', code: 'c' })).toBe(
      'https://haydar.store/bakery/app/people?org=org-provider#signin=u.c',
    );
    expect(officeUrl(org('contractor'), '/app/order?supplier=1', { userId: 'u', code: 'c' })).toBe(
      'https://haydar.store/app/order?supplier=1&org=org-contractor#signin=u.c',
    );
    expect(afterSignIn('/app/people#applications')).toContain('#applications');
    expect(afterSignIn('/app/people#");alert(1)//')).toBeNull();
  });

  it('stay on our two websites; anything else leaves the app', () => {
    expect(stays('https://haydar.store/bakery/app')).toBe(true);
    expect(stays('https://haydar.store/client/scan')).toBe(false);
    expect(stays('https://haydar.store.evil.example/app')).toBe(false);
    expect(stays('javascript:alert(1)')).toBe(false);
    expect(stays('tel:+82')).toBe(false);
    expect(onPage('https://haydar.store/bakery/signin?next=1', '/signin')).toBe(true);
    expect(webLook()).toContain('__HAYDAR_APP__=true');
  });

  it('every kind of waiting action has a page in every organization', () => {
    for (const k of Object.keys(ACTIONS) as (keyof typeof ACTIONS)[])
      for (const type of ['provider', 'contractor', 'distributor'] as const)
        expect(actionPath(k, type)).toMatch(/^\/app\//);
  });
});
