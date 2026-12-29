import { keepLink, targetOf } from '../src/lib/links';

/** Links to the websites' pages (https://…/app/…) open the same page in the app, after sign-in. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  const to = targetOf(path);
  if (to.path !== '/app' || to.org) keepLink(to);
  return '/';
}
