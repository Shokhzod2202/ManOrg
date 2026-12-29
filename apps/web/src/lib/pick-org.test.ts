import { describe, expect, it } from 'vitest';
import { pickOrganization } from './pick-org';

/**
 * Decided 2026-12-29 (issue 140): an owner of a store (or distributor) and a bakery who signs in to
 * the Bakery app gets the bakery, not the store app.
 */
const org = (id: string, type: string) => ({ status: 'active', organization: { id, type } });
const store = org('store', 'contractor');
const dist = org('dist', 'distributor');
const bakery = org('bakery', 'provider');
const second = org('bakery-2', 'provider');
const none = { asked: null, picked: null, last: null, browser: null };
const pick = (list: ReturnType<typeof org>[], want: Partial<typeof none> | object = {}) =>
  pickOrganization(list, { ...none, ...want })?.organization.id;

describe('the organization the Bakery app opens', () => {
  it('is the bakery when a store or distributor was opened last, or comes first', () => {
    for (const other of [store, dist]) {
      expect(pick([other, bakery])).toBe('bakery');
      expect(pick([other, bakery], { last: other.organization.id })).toBe('bakery');
      expect(pick([other, bakery], { browser: other.organization.id })).toBe('bakery');
    }
  });

  it('is the bakery opened last, then this browser’s, when there are several', () => {
    const list = [store, bakery, second];
    expect(pick(list, { last: 'bakery-2' })).toBe('bakery-2');
    expect(pick(list, { last: 'store', browser: 'bakery-2' })).toBe('bakery-2');
  });

  it('goes to the store app for a link or a pick', () => {
    expect(pick([store, bakery], { asked: 'store' })).toBe('store');
    expect(pick([dist, bakery], { picked: 'dist', last: 'bakery' })).toBe('dist');
  });

  it('goes to the store app when nothing opens here', () => {
    expect(pick([dist])).toBe('dist');
    expect(pick([dist, org('dist-2', 'distributor')], { last: 'dist-2' })).toBe('dist-2');
    // A store-only account keeps this app's own store view.
    expect(pick([store], { last: 'store' })).toBe('store');
    expect(pick([])).toBeUndefined();
  });

  it('leaves out an organization the person is not in', () => {
    expect(pick([store, bakery], { asked: 'gone', last: 'gone' })).toBe('bakery');
  });
});
