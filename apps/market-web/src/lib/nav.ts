import type { OrgType } from './session';

export type IconName =
  | 'today'
  | 'orders'
  | 'scan'
  | 'stock'
  | 'more'
  | 'tasks'
  | 'truck'
  | 'users'
  | 'search'
  | 'wallet'
  | 'receipt'
  | 'chart'
  | 'pos'
  | 'cal'
  | 'book'
  | 'gear'
  | 'key'
  | 'tag'
  | 'store'
  | 'plus';

export interface NavItem {
  href: string;
  label: string;
  icon: IconName;
  /** Shown greyed with "Later"; the page does not exist yet. */
  later?: boolean;
}
export interface NavGroup {
  name: string;
  items: NavItem[];
}
export interface Nav {
  /** The phone tab bar: four items and More, with Scan in the middle. */
  tabs: NavItem[];
  /** Everything else, grouped by job, for the More page and the computer sidebar. */
  groups: NavGroup[];
}

const TODAY: NavItem = { href: '/app', label: 'Today', icon: 'today' };
const ORDERS: NavItem = { href: '/app/orders', label: 'Orders', icon: 'orders' };
const SCAN: NavItem = { href: '/app/scan', label: 'Scan', icon: 'scan' };
const MORE: NavItem = { href: '/app/more', label: 'More', icon: 'more' };
const SETTINGS: NavItem = { href: '/app/settings', label: 'Settings', icon: 'gear' };
const AI_KEYS: NavItem = { href: '/app/ai-keys', label: 'AI assistant keys', icon: 'key' };
const MANUALS: NavItem = { href: '/app/manuals', label: 'Operation manuals', icon: 'book' };
const STAFF: NavItem = { href: '/app/staff', label: 'People', icon: 'users' };
const EXPENSES: NavItem = { href: '/app/expenses', label: 'Expenses', icon: 'receipt' };
const TASKS: NavItem = { href: '/app/tasks', label: 'Tasks', icon: 'tasks' };
const SHIFTS: NavItem = { href: '/app/shifts', label: 'Shifts and hours', icon: 'cal' };
const MY_SHIFT: NavItem = { ...SHIFTS, label: 'My shift and hours' };
const PAYMENTS: NavItem = { href: '/app/payments', label: 'Payments', icon: 'wallet' };
const REPORTS: NavItem = {
  href: '/app/reports',
  label: 'Sales reports',
  icon: 'chart',
  later: true,
};

/**
 * Decided 2026-12-06 (store plan, approved): the menu follows the organization type and the
 * person's role. Stores and distributors never see bakery production. The server still checks
 * every call; the menu only hides what a role cannot use.
 */
export function navFor(type: OrgType, role: 'admin' | 'employee'): Nav {
  const admin = role === 'admin';
  if (type === 'distributor') {
    const warehouse: NavItem = { href: '/app/inventory', label: 'Warehouse', icon: 'stock' };
    if (!admin)
      return {
        tabs: [TODAY, warehouse, SCAN, TASKS, MORE],
        groups: [
          { name: 'Team', items: [MY_SHIFT, MANUALS] },
          { name: 'Account', items: [SETTINGS] },
        ],
      };
    return {
      tabs: [TODAY, ORDERS, SCAN, warehouse, MORE],
      groups: [
        {
          name: 'Selling',
          items: [
            { href: '/app/products', label: 'Catalog', icon: 'tag' },
            { href: '/app/tiers', label: 'Price tiers', icon: 'wallet' },
            { href: '/app/customers', label: 'Stores', icon: 'store' },
            PAYMENTS,
          ],
        },
        { name: 'Business', items: [EXPENSES, REPORTS] },
        { name: 'Team', items: [TASKS, SHIFTS, STAFF, MANUALS] },
        { name: 'Organization', items: [SETTINGS, AI_KEYS] },
      ],
    };
  }
  // A store (stored as `contractor`).
  const stock: NavItem = { href: '/app/inventory', label: 'Stock', icon: 'stock' };
  if (!admin)
    return {
      tabs: [TODAY, stock, SCAN, TASKS, MORE],
      groups: [
        { name: 'Team', items: [MY_SHIFT, MANUALS] },
        { name: 'Account', items: [SETTINGS] },
      ],
    };
  // Decided 2026-12-07 (owner): a store buys through Suppliers (first named Distributors), in its own order, each with its
  // catalog, orders, invoices and money; Orders lists every supplier's orders and invoices.
  const distributors: NavItem = { href: '/app/distributors', label: 'Suppliers', icon: 'truck' };
  return {
    tabs: [TODAY, distributors, SCAN, stock, MORE],
    groups: [
      {
        name: 'Buying',
        items: [
          { href: '/app/order', label: 'New order', icon: 'plus' },
          { href: '/app/orders', label: 'Orders and invoices', icon: 'receipt' },
          { href: '/app/suppliers', label: 'Find suppliers', icon: 'search' },
          { href: '/app/products', label: 'My items', icon: 'tag' },
          PAYMENTS,
        ],
      },
      {
        name: 'Running the store',
        items: [
          EXPENSES,
          REPORTS,
          { href: '/app/checkout', label: 'Handheld checkout', icon: 'pos', later: true },
        ],
      },
      { name: 'Team', items: [TASKS, SHIFTS, STAFF, MANUALS] },
      { name: 'Organization', items: [SETTINGS, AI_KEYS] },
    ],
  };
}

/** Every page this person may open, for sending them home from anything else. */
export function allowedPaths(nav: Nav): string[] {
  return [
    ...nav.tabs.map((i) => i.href),
    ...nav.groups.flatMap((g) => g.items.filter((i) => !i.later).map((i) => i.href)),
  ];
}

/** True when the path is this item's page or one under it ('/app' matches only itself). */
export function isUnder(path: string, href: string): boolean {
  return href === '/app' ? path === '/app' : path === href || path.startsWith(`${href}/`);
}
