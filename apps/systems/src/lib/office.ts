import { API_ORIGIN, BAKERY_WEB, STORE_WEB } from './config';
import { look } from './looks';
import type { Membership } from './menu';

/** The website address of a page, opened in this organization and signed in with a one-time code. */
export function officeUrl(
  org: Membership,
  path: string,
  who: { userId: string; code: string },
): string {
  const site = org.organization.type === 'provider' ? BAKERY_WEB : STORE_WEB;
  const [page, query] = path.replace(/#.*$/, '').split('?');
  const q = new URLSearchParams(query);
  q.set('org', org.organization.id);
  return `${site}${page}?${q.toString()}#signin=${who.userId}.${who.code}`;
}

/** Goes to the page's own place ("#applications") once the one-time code in the address is used. */
export function afterSignIn(path: string): string | null {
  const spot = /#[\w-]+$/.exec(path)?.[0];
  if (!spot) return null;
  return `(function(){var n=0,i=setInterval(function(){if(location.hash.indexOf('#signin=')<0||++n>40){clearInterval(i);if(!location.hash)location.hash=${JSON.stringify(spot)};}},250)})();true;`;
}

/** What may leave the app, and only by opening the phone's own app for it. */
export const OPEN_OUTSIDE = /^(?:https:|tel:|mailto:|sms:|tg:)/i;

const MINE = new URL(API_ORIGIN).origin;
/** Pages of our own two websites stay in the view; HayPay's and every other address do not. */
export function stays(url: string): boolean {
  if (/^(?:about|blob|data):/i.test(url)) return true;
  try {
    const u = new URL(url);
    return u.origin === MINE && !/^\/client(?:\/|$)/.test(u.pathname);
  } catch {
    return false;
  }
}

/** True when a website address is this page, in either website. */
export function onPage(url: string, page: string): boolean {
  try {
    const u = new URL(url);
    return u.origin === MINE && u.pathname.replace(/^\/bakery(?=\/)/, '') === page;
  } catch {
    return false;
  }
}

/**
 * Runs before the page: says that it is inside the app (the page then leaves out its own bars and
 * accepts the one-time code) and gives it the look chosen here. The code in the address is worth
 * nothing outside: it works once, within a minute.
 */
export function webLook(): string {
  const id = look().id;
  const keep = {
    'haydar.store.theme': id,
    'manorg.theme': id === 'warm' ? 'bakery' : id,
  };
  return `window.__HAYDAR_APP__=true;try{var k=${JSON.stringify(keep)};for(var i in k)localStorage.setItem(i,k[i]);}catch(e){}true;`;
}
