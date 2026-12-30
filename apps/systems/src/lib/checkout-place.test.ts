import { describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', () => ({ isIcon: () => true }));

import { drawn } from './checkout-place';
import type { Membership } from './menu';
import { pageName } from './pages';

const person = (role: 'admin' | 'employee', manager = false) =>
  ({ role, manager, organization: { type: 'contractor' } }) as Membership;
const admin = person('admin');
const manager = person('employee', true);
const staff = person('employee');

describe('which Handheld checkout lists the app draws', () => {
  it('draws Today, purchases, coupons and refunds', () => {
    for (const q of ['', '?tab=transfers', '?tab=payments&sub=coupons', '?tab=refunds']) {
      expect(pageName(`/app/checkout${q}`)).toBe('checkout');
      expect(drawn(`/app/checkout${q}`, admin)).toBe(true);
    }
  });
  it('leaves the other lists to the website', () => {
    expect(drawn('/app/checkout?tab=messages&client=u-1', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=setup&sub=account', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=payments&sub=sms', admin)).toBe(false);
  });
  it('never draws a list the person may not see', () => {
    // Refunds are for admins: a Manager gets Clients instead, other staff get Messages.
    expect(drawn('/app/checkout?tab=refunds', manager)).toBe(false);
    expect(drawn('/app/checkout?tab=refunds', staff)).toBe(false);
  });
});
