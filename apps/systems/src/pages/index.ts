import type { ComponentType } from 'react';
import { bare } from '../lib/links';
import type { Membership } from '../lib/menu';
import { More } from './more';
import type { PageProps } from './props';
import { Scan } from './scan';
import { Tasks } from './tasks';
import { Today } from './today';

export type PageBody = ComponentType<PageProps>;

/**
 * The pages the app draws itself, by their website address. Everything else opens the website,
 * already signed in.
 */
export function pageFor(path: string, _org: Membership): PageBody | null {
  if (path.includes('?')) return null;
  switch (bare(path)) {
    case '/app':
      return Today;
    case '/app/more':
      return More;
    case '/app/scan':
      return Scan;
    case '/app/tasks':
      return Tasks;
    default:
      return null;
  }
}
