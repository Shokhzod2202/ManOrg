import { describe, expect, it, vi } from 'vitest';

vi.mock('@manorg/app-native', () => ({ isIcon: () => true }));

import { clientOfPath, drawn, placeOfPath } from './checkout-place';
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
  it('draws clients and messages, for staff only what they may see', () => {
    expect(drawn('/app/checkout?tab=clients', admin)).toBe(true);
    expect(drawn('/app/checkout?tab=messages&client=u-1', staff)).toBe(true);
    expect(clientOfPath('/app/checkout?tab=messages&client=u-1&name=Kim%20Minji')).toBe('u-1');
    expect(pageName('/app/checkout?tab=messages&client=u-1&name=Kim%20Minji')).toBe('checkout');
    expect(clientOfPath('/app/checkout')).toBeNull();
    // A colleague's link to one client's page opens Messages for staff, never the page.
    expect(placeOfPath('/app/checkout?tab=clients&client=u-1', staff).sub).toBe('messages');
  });
  it('leaves the other lists to the website', () => {
    expect(drawn('/app/checkout?tab=setup&sub=account', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=payments&sub=sms', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=payments&sub=pickup', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=clients&sub=wanted', admin)).toBe(false);
    expect(drawn('/app/checkout?tab=payments&sub=later', admin)).toBe(false);
  });
  it('never draws a list the person may not see', () => {
    // Refunds are for admins: a Manager gets Clients instead, other staff get Messages.
    expect(placeOfPath('/app/checkout?tab=refunds', manager).sub).toBe('clients');
    expect(placeOfPath('/app/checkout?tab=refunds', staff).sub).toBe('messages');
  });
});
