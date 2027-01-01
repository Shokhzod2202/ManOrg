import { describe, expect, it } from 'vitest';
import { pageName } from './pages';

describe('pages the app draws', () => {
  it('knows its own pages with what may follow them', () => {
    expect(pageName('/app')).toBe('today');
    expect(pageName('/app/inventory')).toBe('stock');
    expect(pageName('/app/inventory?view=expiring')).toBe('stock');
    expect(pageName('/app/distributors')).toBe('suppliers');
    expect(pageName('/app/distributors/7f3c-1?tab=catalog')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1/settings')).toBe('supplierSettings');
    expect(pageName('/app/distributors/7f3c-1?tab=invoices')).toBe('supplier');
    expect(pageName('/app/invoices')).toBe('invoices');
    expect(pageName('/app/distributors/7f3c-1?tab=money')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1?tab=chat')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1?tab=documents')).toBe('supplier');
    expect(pageName('/app/payments')).toBe('payments');
    expect(pageName('/app/order?supplier=7f3c-1&review=1')).toBe('order');
    for (const q of ['', '?review=1', '?tab=chat'])
      expect(pageName(`/app/suppliers/own/7f3c-1/order${q}`)).toBe('ownSupplier');
    for (const q of ['', '?changes=1', '?contractor=7f3c-1', '?contractor=7f3c-1&date=2026-12-31'])
      expect(pageName(`/app/deliveries${q}`)).toBe('deliveries');
    for (const q of ['', '?date=2026-12-30', '?date=2026-12-30&end=1', '?add=7f3c-1&n=12'])
      expect(pageName(`/app/output${q}`)).toBe('output');
    expect(pageName('/app/output-history')).toBe('outputHistory');
    expect(pageName('/app/tasks?done=2026-12-30#task-1f')).toBe('tasks');
    expect(pageName('/app/hours')).toBe('hours');
    expect(pageName('/app/ingredients')).toBe('ingredients');
    expect(pageName('/app/ingredient-orders#io-7f3c')).toBe('ingredientOrders');
    expect(pageName('/app/truck')).toBe('truck');
    expect(pageName('/app/shifts')).toBe('shifts');
    expect(pageName('/app/map')).toBe('map');
    expect(pageName('/app/customers')).toBe('stores');
    expect(pageName('/app/customers/7f3c-1?tab=terms')).toBe('store');
    expect(pageName('/app/orders')).toBe('sellerOrders');
    expect(pageName('/app/orders/7f3c-1')).toBe('sellerOrder');
    expect(pageName('/app/shifts?correct=2026-12-29&start=09:05')).toBe('shifts');
  });

  it('leaves every other address to the website', () => {
    for (const p of [
      '/app/inventory?view=expiring&all=1',
      '/app/inventory/statistics',
      '/app/distributors/7f3c-1?tab=else',
      '/app/order/standing',
      '/app/suppliers',
      '/app/deliveries?status=draft',
      '/app/suppliers/own/7f3c-1',
      '/app/suppliers/own/7f3c-1/order?tab=finance',
      '/app/suppliers/own/7f3c-1/order?edit=1f',
      '/app/suppliers/own/7f3c-1/orders/1f',
      '/app/payments/requests',
      '/app/orders/automation',
      '/app/customers/settings',
      '/app/customers/7f3c-1?tab=terms&on=web',
      '/app/shifts?correct=yesterday',
    ])
      expect(pageName(p), p).toBeNull();
  });
});
