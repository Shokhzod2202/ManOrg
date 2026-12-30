import type { ComponentType } from 'react';
import { bare } from '../lib/links';
import type { Membership } from '../lib/menu';
import { More } from './more';
import type { PageProps } from './props';
import { Scan } from './scan';
import { Stock } from './stock';
import { Tasks } from './tasks';
import { Today } from './today';

export type PageBody = ComponentType<PageProps>;

/**
 * The pages the app draws itself, by their website address. Everything else opens the website,
 * already signed in.
 */
export function pageFor(path: string, _org: Membership): PageBody | null {
  const asked = path.split('?')[1];
  // A message can open one part of Stock: "/app/inventory?view=expiring".
  if (asked && !(bare(path) === '/app/inventory' && /^view=\w+$/.test(asked))) return null;
  switch (bare(path)) {
    case '/app':
      return Today;
    case '/app/more':
      return More;
    case '/app/scan':
      return Scan;
    case '/app/inventory':
      return Stock;
    case '/app/tasks':
      return Tasks;
    default:
      return null;
  }
}
