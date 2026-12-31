/**
 * Which pages the app draws itself, by their website address. Only addresses listed here, with
 * only what is listed after them, are drawn; everything else opens the website, signed in.
 */
const ID = '[0-9a-zA-Z-]+';
const PAGES = {
  today: /^\/app$/,
  more: /^\/app\/more$/,
  scan: /^\/app\/scan$/,
  // A message can open one part of Stock.
  stock: /^\/app\/inventory(\?view=\w+)?$/,
  // A message about a done task opens Done at its day.
  tasks: /^\/app\/tasks(\?done=\d{4}-\d\d-\d\d)?$/,
  suppliers: /^\/app\/distributors$/,
  supplierSettings: new RegExp(`^/app/distributors/${ID}/settings$`),
  supplier: new RegExp(
    `^/app/distributors/${ID}(\\?tab=(catalog|order|invoices|orders|finance|money|chat|documents))?$`,
  ),
  // Its other tabs, its settings and changing a placed order are on the website.
  ownSupplier: new RegExp(`^/app/suppliers/own/${ID}/order(\\?(review=1|tab=(order|chat)))?$`),
  order: new RegExp(`^/app/order(\\?supplier=${ID}(&review=1)?)?$`),
  sellerOrders: /^\/app\/orders$/,
  // Order automation has its own page on the website.
  sellerOrder: new RegExp(`^/app/orders/(?!automation$)${ID}$`),
  stores: /^\/app\/customers$/,
  // Its own settings page and the join link are on the website.
  store: new RegExp(
    `^/app/customers/(?!settings$)${ID}(\\?tab=(order|orders|chat|documents|terms))?$`,
  ),
  map: /^\/app\/map$/,
  invoices: /^\/app\/invoices$/,
  payments: /^\/app\/payments$/,
  // "Forgot to end shift?" opens it with the day and the start.
  shifts: /^\/app\/shifts(\?correct=\d{4}-\d\d-\d\d(&start=\d\d:\d\d)?)?$/,
  // A producer's deliveries: one day's stores, one store's delivery, or the corrections waiting.
  deliveries: new RegExp(
    `^/app/deliveries(\\?(changes=1|(contractor=${ID}&?)?(date=\\d{4}-\\d\\d-\\d\\d)?))?$`,
  ),
  // An employee logs output: for a day, ending the shift after it, or with a finished cook's pieces.
  output: /^\/app\/output(\?(date=\d{4}-\d\d-\d\d&end=1|date=\d{4}-\d\d-\d\d|add=[\w-]+&n=\d+))?$/,
  outputHistory: /^\/app\/output-history$/,
  hours: /^\/app\/hours$/,
  ingredients: /^\/app\/ingredients$/,
  ingredientOrders: /^\/app\/ingredient-orders$/,
  truck: /^\/app\/truck$/,
  // Which of its lists the app draws is decided in checkout-place.
  checkout: /^\/app\/checkout(\?[\w=&%.+-]*)?$/,
} as const;
export type PageName = keyof typeof PAGES;

export function pageName(path: string): PageName | null {
  const p = path.replace(/#.*$/, '');
  return (Object.keys(PAGES) as PageName[]).find((k) => PAGES[k].test(p)) ?? null;
}
