import { describe, expect, it } from 'vitest';
import { pageName } from './pages';

describe('pages the app draws', () => {
  it('knows its own pages with what may follow them', () => {
    expect(pageName('/app')).toBe('today');
    expect(pageName('/app/inventory')).toBe('stock');
    expect(pageName('/app/inventory?view=expiring')).toBe('stock');
    expect(pageName('/app/distributors')).toBe('suppliers');
    expect(pageName('/app/distributors/7f3c-1?tab=catalog')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1?tab=invoices')).toBe('supplier');
    expect(pageName('/app/invoices')).toBe('invoices');
    expect(pageName('/app/distributors/7f3c-1?tab=money')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1?tab=chat')).toBe('supplier');
    expect(pageName('/app/distributors/7f3c-1?tab=documents')).toBe('supplier');
    expect(pageName('/app/payments')).toBe('payments');
    expect(pageName('/app/order?supplier=7f3c-1&review=1')).toBe('order');
    expect(pageName('/app/truck')).toBe('truck');
  });

  it('leaves every other address to the website', () => {
    for (const p of [
      '/app/inventory?view=expiring&all=1',
      '/app/distributors/7f3c-1?tab=else',
      '/app/order/standing',
      '/app/suppliers',
      '/app/suppliers/own/7f3c-1',
      '/app/payments/requests',
    ])
      expect(pageName(p), p).toBeNull();
  });
});
