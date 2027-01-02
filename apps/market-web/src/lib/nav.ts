import { mark } from './mark';

export type OrgType = 'provider' | 'contractor' | 'distributor';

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
  | 'plus'
  | 'star'
  | 'truckOpen'
  | 'map';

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
  /** The phone tab bar: four items and More; Scan in the middle, Stores for distributor admins. */
  tabs: NavItem[];
  /** Everything else, grouped by job, for the More page and the computer sidebar. */
  groups: NavGroup[];
}

const TODAY: NavItem = { href: '/app', label: mark('Today'), icon: 'today' };
const ORDERS: NavItem = { href: '/app/orders', label: mark('Orders'), icon: 'orders' };
const SCAN: NavItem = { href: '/app/scan', label: mark('Scan'), icon: 'scan' };
const MORE: NavItem = { href: '/app/more', label: mark('More'), icon: 'more' };
/**
 * Decided 2026-12-10 (owner, SET-1): Settings is opened from the gear at the top of More (and
 * the sidebar foot), not from the list; it is open to everyone.
 */
export const SETTINGS: NavItem = { href: '/app/settings', label: mark('Settings'), icon: 'gear' };
/**
 * Decided 2026-12-10 (owner, ORG-1): everything about the organization, for its admins.
 * Decided 2026-12-11 (owner): employees open it too, for My organizations and joining.
 */
const ORGANIZATION: NavItem = {
  href: '/app/organization',
  label: mark('Organization management'),
  icon: 'store',
};
const AI_KEYS: NavItem = { href: '/app/ai-keys', label: mark('AI assistant keys'), icon: 'key' };
const MANUALS: NavItem = { href: '/app/manuals', label: mark('Operation manuals'), icon: 'book' };
const STAFF: NavItem = { href: '/app/staff', label: mark('People'), icon: 'users' };
const EXPENSES: NavItem = { href: '/app/expenses', label: mark('Expenses'), icon: 'receipt' };
const TASKS: NavItem = { href: '/app/tasks', label: mark('Tasks'), icon: 'tasks' };
const SHIFTS: NavItem = { href: '/app/shifts', label: mark('Shifts and hours'), icon: 'cal' };
const MY_SHIFT: NavItem = { ...SHIFTS, label: mark('My shift and hours') };
const PAYMENTS: NavItem = { href: '/app/payments', label: mark('Payments'), icon: 'wallet' };
/** Decided 2026-12-30: the day's deliveries in driving order, for admins and drivers. */
const ROUTE: NavItem = { href: '/app/route', label: mark('Delivery route'), icon: 'truck' };
/** Decided 2026-12-10 (owner): sales by hour, day, month and product. */
const REPORTS: NavItem = { href: '/app/reports', label: mark('Sales reports'), icon: 'chart' };

/**
 * Decided 2026-12-06 (store plan, approved): the menu follows the organization type and the
 * person's role. Stores and distributors never see bakery production. The server still checks
 * every call; the menu only hides what a role cannot use.
 */
export function navFor(type: OrgType, role: 'admin' | 'employee', manager = false): Nav {
  const admin = role === 'admin';
  if (type === 'distributor') {
    const warehouse: NavItem = { href: '/app/inventory', label: mark('Warehouse'), icon: 'stock' };
    if (!admin)
      return {
        tabs: [TODAY, warehouse, SCAN, TASKS, MORE],
        groups: [
          { name: mark('Team'), items: [ROUTE, MY_SHIFT, MANUALS] },
          { name: mark('Organization'), items: [ORGANIZATION] },
        ],
      };
    // Decided 2026-12-14 (owner): Stores takes Scan's place in the middle of the tab bar; Scan
    // moves into More, under Selling.
    const stores: NavItem = { href: '/app/customers', label: mark('Stores'), icon: 'store' };
    // Decided 2026-12-15 (owner): the second tab is the halal shops Map; orders are on Today,
    // under its four cards, and still open on their own page from More → Selling → Orders.
    const map: NavItem = { href: '/app/map', label: mark('Map'), icon: 'map' };
    return {
      tabs: [TODAY, map, stores, warehouse, MORE],
      groups: [
        {
          name: mark('Selling'),
          items: [
            ORDERS,
            ROUTE,
            { href: '/app/products', label: mark('Catalog & Products'), icon: 'tag' },
            { href: '/app/promotions', label: mark('Promotions'), icon: 'star' },
            { href: '/app/tiers', label: mark('Price tiers'), icon: 'wallet' },
            // Decided 2026-12-15 (owner): the join link and store groups, apart from the Stores tab.
            { href: '/app/customers/settings', label: mark('Store settings'), icon: 'gear' },
            SCAN,
            PAYMENTS,
          ],
        },
        { name: mark('Business'), items: [EXPENSES, REPORTS] },
        { name: mark('Team'), items: [TASKS, SHIFTS, STAFF, MANUALS] },
        { name: mark('Organization'), items: [ORGANIZATION, AI_KEYS] },
      ],
    };
  }
  // A store (stored as `contractor`).
  // Decided 2026-12-30: which shelf each product is on, for shops that turn it on.
  const SHELVES: NavItem = { href: '/app/shelves', label: mark('Shelves'), icon: 'stock' };
  const CHECKOUT: NavItem = {
    href: '/app/checkout',
    label: mark('Handheld checkout'),
    icon: 'pos',
  };
  const stock: NavItem = { href: '/app/inventory', label: mark('Stock'), icon: 'stock' };
  if (!admin && !manager)
    return {
      tabs: [TODAY, stock, SCAN, TASKS, MORE],
      groups: [
        // Decided 2026-12-09: staff approve clients' transfers and see their purchases.
        { name: mark('Team'), items: [MY_SHIFT, MANUALS, CHECKOUT, SHELVES] },
        // Decided 2026-12-11 (owner): everyone joins, leaves and lists organizations there.
        { name: mark('Organization'), items: [ORGANIZATION] },
      ],
    };
  // Decided 2026-12-07 (owner): a store buys through Suppliers (first named Distributors), in its own order, each with its
  // catalog, orders, invoices and money. Decided 2026-12-08 (owner): Invoices (once "Orders and
  // invoices") lists every supplier's open orders and invoices; a store has no Orders page.
  const distributors: NavItem = {
    href: '/app/distributors',
    label: mark('Suppliers'),
    icon: 'truck',
  };
  const buying: NavItem[] = [
    { href: '/app/order', label: mark('New order'), icon: 'plus' },
    { href: '/app/truck', label: mark('Truck'), icon: 'truckOpen' },
    { href: '/app/invoices', label: mark('Invoices'), icon: 'receipt' },
    { href: '/app/suppliers', label: mark('Find suppliers'), icon: 'search' },
    { href: '/app/products', label: mark('My items'), icon: 'tag' },
  ];
  // Decided 2026-12-26 (owner): a Manager runs the store like an admin, without payments, expenses,
  // sales reports, transfer history, people and AI keys. Organization management opens for joining
  // and leaving organizations only, as it does for staff.
  if (manager)
    return {
      tabs: [TODAY, distributors, SCAN, stock, MORE],
      groups: [
        { name: mark('Buying'), items: buying },
        { name: mark('Running the store'), items: [CHECKOUT, SHELVES] },
        { name: mark('Team'), items: [TASKS, SHIFTS, MANUALS] },
        { name: mark('Organization'), items: [ORGANIZATION] },
      ],
    };
  return {
    tabs: [TODAY, distributors, SCAN, stock, MORE],
    groups: [
      {
        name: mark('Buying'),
        items: [
          ...buying,
          PAYMENTS,
          // Decided 2026-12-29 (owner, issue 167): what was paid next to what was invoiced; admins only.
          { href: '/app/tax-invoices', label: mark('Tax invoices'), icon: 'receipt' },
        ],
      },
      {
        name: mark('Running the store'),
        items: [
          EXPENSES,
          REPORTS,
          // Decided 2026-12-09 (owner, docs/client/MANUAL.md): clients pay with their phone.
          CHECKOUT,
          SHELVES,
          // Decided 2026-12-13 (owner, issue #51): every bank deposit by day; admins only.
          { href: '/app/transfer-history', label: mark('Transfer History'), icon: 'wallet' },
        ],
      },
      { name: mark('Team'), items: [TASKS, SHIFTS, STAFF, MANUALS] },
      { name: mark('Organization'), items: [ORGANIZATION, AI_KEYS] },
    ],
  };
}

/** Every page this person may open, for sending them home from anything else. */
export function allowedPaths(nav: Nav): string[] {
  return [
    SETTINGS.href,
    ...nav.tabs.map((i) => i.href),
    ...nav.groups.flatMap((g) => g.items.filter((i) => !i.later).map((i) => i.href)),
  ];
}

/**
 * The path whose menu item is shown as open. A Manual supplier's page is a supplier's page, so it
 * lights Suppliers, not Find suppliers (owner, 2026-12-29, issue 167).
 */
export function litPath(path: string): string {
  return isUnder(path, '/app/suppliers/own') ? '/app/distributors' : path;
}

/** True when the path is this item's page or one under it ('/app' matches only itself). */
export function isUnder(path: string, href: string): boolean {
  return href === '/app' ? path === '/app' : path === href || path.startsWith(`${href}/`);
}

/** Pages under an open one that only a distributor's admins use. */
const DISTRIBUTOR_ONLY = [
  '/app/payments/requests',
  '/app/orders/automation',
  '/app/organization/telegram',
];
/** Pages under an open one that only stores use: what suppliers send that the POS has not got. */
const STORE_ONLY = ['/app/inventory/unregistered', '/app/distributors/prices'];
/** Pages under Organization management (open to everyone) that only admins use. */
const ADMINS_ONLY = ['/app/organization/notifications', '/app/organization/telegram'];

/**
 * Issue 141: whether this person's menu opens the page. Asked before a page is shown, so a page
 * they cannot use never asks the server for anything. The server still checks every call.
 */
export function mayOpen(path: string, type: OrgType, role: 'admin' | 'employee', manager = false) {
  // Notifications are open to everyone (the bell).
  const open = [...allowedPaths(navFor(type, role, manager)), '/app/notifications'];
  if (!open.some((h) => isUnder(path, h))) return false;
  if (type !== 'distributor' && DISTRIBUTOR_ONLY.some((h) => isUnder(path, h))) return false;
  if (type !== 'contractor' && STORE_ONLY.some((h) => isUnder(path, h))) return false;
  return role === 'admin' || !ADMINS_ONLY.some((h) => isUnder(path, h));
}
