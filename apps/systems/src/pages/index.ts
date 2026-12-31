import type { ComponentType } from 'react';
import { drawn } from '../lib/checkout-place';
import type { Membership } from '../lib/menu';
import { type PageName, pageName } from '../lib/pages';
import { Checkout } from './checkout';
import { Deliveries } from './deliveries';
import { WorkHours } from './hours';
import { Invoices } from './invoices';
import { MapPage } from './map';
import { More } from './more';
import { IngredientOrders } from './ingredient-orders';
import { Ingredients } from './ingredients';
import { Output, OutputHistory } from './output';
import type { PageProps } from './props';
import { SellerOrderPage, SellerOrdersPage } from './orders';
import { OwnSupplierPage } from './own-supplier';
import { Payments } from './payments';
import { Scan } from './scan';
import { Shifts } from './shifts';
import { Stock } from './stock';
import { NewOrder, SupplierPage, SupplierSettings } from './supplier';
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
  supplierSettings: SupplierSettings,
  order: NewOrder,
  ownSupplier: OwnSupplierPage,
  sellerOrders: SellerOrdersPage,
  sellerOrder: SellerOrderPage,
  stores: Stores,
  store: StorePage,
  map: MapPage,
  invoices: Invoices,
  payments: Payments,
  shifts: Shifts,
  deliveries: Deliveries,
  output: Output,
  outputHistory: OutputHistory,
  hours: WorkHours,
  ingredients: Ingredients,
  ingredientOrders: IngredientOrders,
  truck: Truck,
  checkout: Checkout,
};

/** The app's own page for an address; null opens the website, already signed in. */
export function pageFor(path: string, org: Membership): PageBody | null {
  const name = pageName(path);
  if (name === 'checkout' && !drawn(path, org)) return null;
  // Only a producer has this page; a store's deliveries are in its Invoices.
  if (name === 'deliveries' && org.organization.type !== 'provider') return null;
  // A producer has one board of what to make, not a page for each order.
  if (org.organization.type === 'provider' && name === 'sellerOrder') return null;
  return name && BODY[name];
}
