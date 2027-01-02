import { describe, expect, it } from 'vitest';
import { allowedPaths, isUnder, litPath, mayOpen, navFor } from './nav';

const labels = (type: 'contractor' | 'distributor', role: 'admin' | 'employee') => {
  const n = navFor(type, role);
  return [...n.tabs, ...n.groups.flatMap((g) => g.items)].map((i) => i.label);
};

describe('navFor (decided 2026-12-06, store plan)', () => {
  it('gives store admins Today, Suppliers, Scan, Stock, More (decided 2026-12-07)', () => {
    expect(navFor('contractor', 'admin').tabs.map((t) => t.label)).toEqual([
      'Today',
      'Suppliers',
      'Scan',
      'Stock',
      'More',
    ]);
    // Every buying page stays reachable, a distributor's own page too.
    const paths = allowedPaths(navFor('contractor', 'admin'));
    for (const p of ['/app/distributors', '/app/invoices', '/app/order', '/app/suppliers'])
      expect(paths).toContain(p);
    // Decided 2026-12-08 (owner): a store has Invoices, not Orders.
    expect(paths).not.toContain('/app/orders');
    expect(labels('contractor', 'admin')).toContain('Invoices');
    expect(labels('contractor', 'admin')).not.toContain('Orders and invoices');
    expect(isUnder('/app/distributors/abc', '/app/distributors')).toBe(true);
  });

  it('gives distributor admins Warehouse and their selling pages', () => {
    const n = navFor('distributor', 'admin');
    // Decided 2026-12-14 (owner): Stores in the middle instead of Scan; Scan stays in More.
    // Decided 2026-12-15 (owner): Map replaces the Orders tab; Orders sits on Today and in More.
    expect(n.tabs.map((t) => t.label)).toEqual(['Today', 'Map', 'Stores', 'Warehouse', 'More']);
    expect(labels('distributor', 'admin')).toEqual(
      expect.arrayContaining(['Catalog & Products', 'Price tiers', 'Scan', 'Payments']),
    );
    expect(labels('distributor', 'admin').filter((l) => l === 'Stores')).toHaveLength(1);
    expect(allowedPaths(n)).toEqual(expect.arrayContaining(['/app/customers', '/app/scan']));
  });

  it('never shows bakery production', () => {
    for (const type of ['contractor', 'distributor'] as const)
      for (const role of ['admin', 'employee'] as const)
        for (const bakery of ['Ingredient orders', 'Output', 'Recipes', 'Ingredients'])
          expect(labels(type, role)).not.toContain(bakery);
  });

  it('keeps employees away from orders, money and settings of the organization', () => {
    for (const type of ['contractor', 'distributor'] as const) {
      const paths = allowedPaths(navFor(type, 'employee'));
      for (const p of [
        '/app/orders',
        '/app/invoices',
        '/app/order',
        '/app/distributors',
        '/app/expenses',
        '/app/payments',
        '/app/ai-keys',
        '/app/tiers',
      ])
        expect(paths).not.toContain(p);
      expect(paths).toEqual(expect.arrayContaining(['/app', '/app/scan', '/app/inventory']));
    }
  });

  it('gives employees Tasks as a tab and their own shift; admins plan shifts', () => {
    for (const type of ['contractor', 'distributor'] as const) {
      expect(navFor(type, 'employee').tabs.map((t) => t.label)[3]).toBe('Tasks');
      expect(labels(type, 'employee')).toContain('My shift and hours');
      expect(labels(type, 'admin')).toEqual(
        expect.arrayContaining(['Tasks', 'Shifts and hours', 'People']),
      );
    }
  });

  it('opens Handheld checkout for store admins and staff (decided 2026-12-09)', () => {
    expect(allowedPaths(navFor('contractor', 'admin'))).toContain('/app/checkout');
    expect(allowedPaths(navFor('contractor', 'employee'))).toContain('/app/checkout');
    expect(allowedPaths(navFor('distributor', 'admin'))).not.toContain('/app/checkout');
  });

  it('opens Transfer History for store admins only (decided 2026-12-13, issue #51)', () => {
    const groups = navFor('contractor', 'admin').groups;
    const running = groups.find((g) => g.name === 'Running the store');
    expect(running?.items.map((i) => i.href)).toEqual(
      expect.arrayContaining(['/app/checkout', '/app/transfer-history']),
    );
    expect(allowedPaths(navFor('contractor', 'admin'))).toContain('/app/transfer-history');
    expect(labels('contractor', 'admin')).toContain('Transfer History');
    for (const [type, role] of [
      ['contractor', 'employee'],
      ['distributor', 'admin'],
      ['distributor', 'employee'],
    ] as const) {
      expect(allowedPaths(navFor(type, role))).not.toContain('/app/transfer-history');
      expect(labels(type, role)).not.toContain('Transfer History');
    }
  });

  it('matches a page and the pages under it', () => {
    expect(isUnder('/app', '/app')).toBe(true);
    expect(isUnder('/app/orders', '/app')).toBe(false);
    expect(isUnder('/app/orders/x', '/app/orders')).toBe(true);
    expect(isUnder('/app/order', '/app/orders')).toBe(false);
  });

  it('lights Suppliers on a Manual supplier page, and Find suppliers only on its own', () => {
    expect(litPath('/app/suppliers/own/x/order')).toBe('/app/distributors');
    expect(litPath('/app/suppliers')).toBe('/app/suppliers');
    expect(litPath('/app/stock')).toBe('/app/stock');
  });

  it('gives a store Manager the admin menu without money, people and organization settings', () => {
    // Decided 2026-12-26 (owner).
    const nav = navFor('contractor', 'employee', true);
    expect(nav.tabs.map((t) => t.label)).toEqual(['Today', 'Suppliers', 'Scan', 'Stock', 'More']);
    const paths = allowedPaths(nav);
    for (const open of ['order', 'truck', 'invoices', 'suppliers', 'products', 'checkout'])
      expect(paths).toContain(`/app/${open}`);
    for (const open of ['tasks', 'shifts', 'manuals', 'organization'])
      expect(paths).toContain(`/app/${open}`);
    for (const shut of ['payments', 'expenses', 'reports', 'transfer-history', 'staff', 'ai-keys'])
      expect(paths).not.toContain(`/app/${shut}`);
  });

  it('knows no Manager outside a store', () => {
    expect(navFor('distributor', 'employee', true)).toEqual(navFor('distributor', 'employee'));
  });
});

describe('mayOpen: a page is shown, and asks for data, only when it is this person’s (issue 141)', () => {
  it('keeps a distributor’s pages from a store owner, also under a page the store has', () => {
    for (const p of [
      '/app/payments/requests',
      '/app/orders/automation',
      '/app/organization/telegram',
      '/app/customers',
      '/app/promotions',
      '/app/tiers',
    ]) {
      expect(mayOpen(p, 'contractor', 'admin'), p).toBe(false);
      expect(mayOpen(p, 'distributor', 'admin'), p).toBe(true);
    }
    // What suppliers send that the POS has not got is a store's list.
    expect(mayOpen('/app/inventory/unregistered', 'contractor', 'employee')).toBe(true);
    expect(mayOpen('/app/inventory/unregistered', 'distributor', 'admin')).toBe(false);
    expect(mayOpen('/app/distributors/prices', 'contractor', 'admin')).toBe(true);
    expect(mayOpen('/app/distributors/prices', 'contractor', 'employee')).toBe(false);
    expect(mayOpen('/app/distributors/prices', 'distributor', 'admin')).toBe(false);
    expect(mayOpen('/app/payments', 'contractor', 'admin')).toBe(true);
    expect(mayOpen('/app/organization/notifications', 'contractor', 'admin')).toBe(true);
  });

  it('keeps admins’ pages from staff of a store and of a distributor', () => {
    for (const type of ['contractor', 'distributor'] as const) {
      for (const p of [
        '/app/staff',
        '/app/expenses',
        '/app/reports',
        '/app/payments',
        '/app/invoices',
        '/app/ai-keys',
        '/app/customers',
        '/app/promotions',
        '/app/tiers',
        '/app/organization/notifications',
        '/app/organization/telegram',
      ])
        expect(mayOpen(p, type, 'employee'), `${type} ${p}`).toBe(false);
      for (const p of ['/app', '/app/inventory', '/app/organization', '/app/notifications'])
        expect(mayOpen(p, type, 'employee'), `${type} ${p}`).toBe(true);
    }
  });

  it('gives a Manager the store’s pages without organization settings', () => {
    expect(mayOpen('/app/invoices', 'contractor', 'employee', true)).toBe(true);
    expect(mayOpen('/app/organization', 'contractor', 'employee', true)).toBe(true);
    expect(mayOpen('/app/organization/notifications', 'contractor', 'employee', true)).toBe(false);
  });
});
