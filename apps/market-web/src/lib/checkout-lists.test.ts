import { describe, expect, it } from 'vitest';
import { checkoutPlace, shiftDay, shownSubs, SUBS } from './checkout-lists';

const place = (tab: string | null, sub: string | null, admin: boolean, runs = admin) => {
  const p = checkoutPlace({ tab, sub }, { admin, runs });
  return [p.tab, p.sub];
};

describe('where a Handheld checkout address opens', () => {
  it('opens on Today, and on the first list of a tab', () => {
    expect(place(null, null, true)).toEqual(['today', undefined]);
    expect(place('payments', null, true)).toEqual(['payments', 'purchases']);
  });
  it('keeps the old addresses', () => {
    expect(place('refunds', null, true)).toEqual(['clients', 'refunds']);
    expect(place('transfers', null, false)).toEqual(['today', undefined]);
  });
  it('never opens what the person may not use', () => {
    expect(place('refunds', null, false)).toEqual(['clients', 'messages']);
    expect(place('refunds', null, false, true)).toEqual(['clients', 'clients']);
    expect(place('setup', 'account', false)).toEqual(['today', undefined]);
    expect(place('setup', 'account', false, true)).toEqual(['setup', 'menu']);
    expect(place('payments', 'coupons', false)).toEqual(['payments', 'purchases']);
  });
});

it('shows Pickup to staff only once the store takes orders for it', () => {
  const ids = (on: boolean, runs: boolean) =>
    shownSubs(SUBS.payments, 'purchases', { pickup: on }, runs).map((x) => x.id);
  expect(ids(false, false)).not.toContain('pickup');
  expect(ids(true, false)).toContain('pickup');
  expect(ids(false, true)).toContain('pickup');
});

it('shows Wanted to staff only once the store turned it on', () => {
  const ids = (on: boolean, runs: boolean) =>
    shownSubs(SUBS.clients, 'messages', { ask: on }, runs).map((x) => x.id);
  expect(ids(false, false)).not.toContain('wanted');
  expect(ids(true, false)).toContain('wanted');
  expect(ids(false, true)).toContain('wanted');
});

it('shows Pay later once it is on, or while someone still owes', () => {
  const ids = (on: boolean, owing: number) =>
    shownSubs(SUBS.payments, 'purchases', { payLater: { on, owing, overdue: 0 } }, true).map(
      (x) => x.id,
    );
  expect(ids(false, 0)).not.toContain('later');
  expect(ids(true, 0)).toContain('later');
  expect(ids(false, 1)).toContain('later');
});

it('moves a day over the end of a month', () => {
  expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01');
  expect(shiftDay('2027-03-01', -1)).toBe('2027-02-28');
});
