import { type IconName, isIcon } from '@manorg/app-native';
import { producerMenu, mark, type OrgType, storeMenu } from '../shared';

/** An organization this person works in (GET /me). */
export interface Membership {
  id: string;
  role: 'admin' | 'employee';
  status: string;
  owner: boolean;
  /** A store's Manager. The role is then 'employee'. */
  manager?: boolean;
  worksShifts?: boolean;
  organization: { id: string; name: string; type: OrgType; deletedAt?: string | null };
}

export interface Item {
  /** The website's address of the page: "/app/inventory". The app draws the same page. */
  path: string;
  label: string;
  icon: IconName;
}
export interface Menu {
  tabs: Item[];
  groups: { name: string | null; items: Item[] }[];
}

const item = (i: { href: string; label: string; icon: string }): Item => ({
  path: i.href,
  label: i.label,
  icon: isIcon(i.icon) ? i.icon : 'doc',
});
const MORE: Item = { path: '/app/more', label: mark('More'), icon: 'more' };

/** The same places, in the same order, as the website this organization uses. */
export function menuFor(m: Membership): Menu {
  if (m.organization.type === 'provider') {
    // The wall screen is for a screen on the wall, not for a phone.
    const all = producerMenu(m.role === 'admin' ? 'org_admin' : 'employee')
      .filter((i) => i.href !== '/wall')
      .map(item);
    return { tabs: [...all.slice(0, 4), MORE], groups: [{ name: null, items: all.slice(4) }] };
  }
  const n = storeMenu(m.organization.type, m.role, m.manager === true);
  return {
    tabs: n.tabs.map(item),
    groups: n.groups.map((g) => ({
      name: g.name,
      items: g.items.filter((i) => !i.later).map(item),
    })),
  };
}

/** Runs the place day to day: an admin, or a store's Manager. The server checks every call. */
export const runsIt = (m: Membership): boolean => m.role === 'admin' || m.manager === true;
/** Presses Start and End shift: staff, a Manager, and an admin set to work shifts. */
export const worksShifts = (m: Membership): boolean =>
  m.role !== 'admin' || (m.organization.type === 'provider' && m.worksShifts === true);

/** The organizations that can be opened now. */
export const openOrgs = (all: readonly Membership[]): Membership[] =>
  all.filter(
    (m) => (m.status === 'active' || m.status === 'approved') && !m.organization.deletedAt,
  );

/** What was asked for or opened last, on this phone or a website; else the first one. */
export function pickOrg(orgs: readonly Membership[], ...wanted: (string | null | undefined)[]) {
  for (const id of wanted) {
    const m = id && orgs.find((o) => o.organization.id === id);
    if (m) return m;
  }
  return orgs[0] ?? null;
}
