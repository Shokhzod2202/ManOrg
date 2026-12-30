import type { ComponentType } from 'react';
import { drawn } from '../lib/checkout-place';
import type { Membership } from '../lib/menu';
import { type PageName, pageName } from '../lib/pages';
import { Checkout } from './checkout';
import { Invoices } from './invoices';
import { MapPage } from './map';
import { More } from './more';
import type { PageProps } from './props';
import { SellerOrderPage, SellerOrdersPage } from './orders';
import { Payments } from './payments';
import { Scan } from './scan';
import { Shifts } from './shifts';
import { Stock } from './stock';
import { NewOrder, SupplierPage } from './supplier';
import { StorePage } from './store';
import { Stores } from './stores';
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
  sellerOrders: SellerOrdersPage,
  sellerOrder: SellerOrderPage,
  stores: Stores,
  store: StorePage,
  map: MapPage,
  invoices: Invoices,
  payments: Payments,
  shifts: Shifts,
  truck: Truck,
  checkout: Checkout,
};

/** The app's own page for an address; null opens the website, already signed in. */
export function pageFor(path: string, org: Membership): PageBody | null {
  const name = pageName(path);
  if (name === 'checkout' && !drawn(path, org)) return null;
  // A producer's orders are not a distributor's: they stay on its website until the app has them.
  if (org.organization.type === 'provider' && name?.startsWith('sellerOrder')) return null;
  return name && BODY[name];
}
