import { describe, expect, it } from 'vitest';
import { barBack, showAppBar, tabSelected } from './tabs';

const STORE = '11111111-1111-4111-8111-111111111111';

describe('client tabs (2026-12-15)', () => {
  it('lights Scan on the store home, the basket and the store chat', () => {
    for (const path of [
      '/app/scan',
      '/app/basket',
      `/app/stores/${STORE}/chat`,
      `/app/stores/${STORE}/ask`,
    ]) {
      expect(tabSelected(path, '/app/scan')).toBe(true);
      expect(tabSelected(path, '/app/stores')).toBe(false);
    }
  });

  it('keeps a store page and a receipt on their own tabs', () => {
    expect(tabSelected(`/app/stores/${STORE}`, '/app/stores')).toBe(true);
    expect(tabSelected(`/app/stores/${STORE}`, '/app/scan')).toBe(false);
    expect(tabSelected('/app/purchases/abc', '/app/purchases')).toBe(true);
  });

  it('shows the shared bar inside a store, with a way back', () => {
    expect(showAppBar('/app/scan')).toBe(true);
    expect(showAppBar('/app/basket')).toBe(true);
    expect(showAppBar(`/app/stores/${STORE}`)).toBe(true);
    expect(showAppBar(`/app/stores/${STORE}/chat`)).toBe(true);
    expect(showAppBar('/app/purchases/abc')).toBe(true);
    expect(showAppBar('/app/stores')).toBe(true);
    expect(barBack('/app/basket')).toBe('/app/scan');
    expect(barBack(`/app/stores/${STORE}`)).toBe('/app/stores');
    expect(barBack(`/app/stores/${STORE}/chat`)).toBe(`/app/stores/${STORE}`);
    expect(showAppBar(`/app/stores/${STORE}/pickup`)).toBe(true);
    expect(barBack(`/app/stores/${STORE}/pickup`)).toBe(`/app/stores/${STORE}`);
    expect(showAppBar(`/app/stores/${STORE}/ask`)).toBe(true);
    expect(barBack(`/app/stores/${STORE}/ask`)).toBe(`/app/stores/${STORE}`);
    expect(showAppBar(`/app/stores/${STORE}/deals`)).toBe(true);
    expect(barBack(`/app/stores/${STORE}/deals`)).toBe(`/app/stores/${STORE}`);
    expect(tabSelected(`/app/stores/${STORE}/deals`, '/app/scan')).toBe(true);
    expect(barBack('/app/purchases/abc')).toBe('/app/purchases');
    expect(barBack('/app/scan')).toBeNull();
    expect(barBack('/app/stores')).toBeNull();
  });
});
