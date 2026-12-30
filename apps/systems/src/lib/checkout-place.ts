import { checkoutPlace } from '../shared';
import { type Membership, runsIt } from './menu';

/** The tab and list a Handheld checkout address opens for this person, as on the website. */
export function placeOfPath(path: string, org: Membership) {
  const q = new URLSearchParams(path.split('?')[1] ?? '');
  return checkoutPlace(
    { tab: q.get('tab'), sub: q.get('sub') },
    { admin: org.role === 'admin', runs: runsIt(org) },
  );
}

/** The one client an address is about: their page, or the conversation with them. */
export const clientOfPath = (path: string): string | null =>
  new URLSearchParams(path.split('?')[1] ?? '').get('client');

/** The lists the app draws itself; the others open on the website. */
export function drawn(path: string, org: Membership): boolean {
  const { tab, sub } = placeOfPath(path, org);
  return tab === 'today' || (tab !== 'setup' && sub !== 'sms');
}
