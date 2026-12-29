import type { ComponentType } from 'react';
import type { Membership } from '../lib/menu';
import { type PageName, pageName } from '../lib/pages';
import { More } from './more';
import type { PageProps } from './props';
import { Scan } from './scan';
import { Stock } from './stock';
import { NewOrder, SupplierPage } from './supplier';
import { Suppliers } from './suppliers';
import { Tasks } from './tasks';
import { Today } from './today';
import { Truck } from './truck';

export type PageBody = ComponentType<PageProps>;

const BODY: Record<PageName, PageBody> = {
  today: Today,
  more: More,
  scan: Scan,
  stock: Stock,
  tasks: Tasks,
  suppliers: Suppliers,
  supplier: SupplierPage,
  order: NewOrder,
  truck: Truck,
};

/** The app's own page for an address; null opens the website, already signed in. */
export function pageFor(path: string, _org: Membership): PageBody | null {
  const name = pageName(path);
  return name && BODY[name];
}
