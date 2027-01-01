import { z } from 'zod';
import { type AgentScope } from '../agents/scopes';

/**
 * Decided 2026-12-08 (owner): the MCP connector's tools. Each one is a thin map onto an existing
 * /api/v1 endpoint, called with the connection's own token, so the API's permission checks,
 * areas, read-only rule, no-delete rule, If-Match versions and audit all apply unchanged. There is
 * no delete tool at all; write tools are listed only for Read and write connections.
 */
export type OrgType = 'provider' | 'contractor' | 'distributor';

export interface ApiCall {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH';
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** Sent as If-Match: the version the AI read, so it never overwrites a newer change. */
  ifMatch?: number;
  /** Sent as Idempotency-Key: the same key saves one record, however often it is sent. */
  idempotencyKey?: string;
}

export interface Tool<S extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: S;
  /** Adds or changes something: only for Read and write connections. */
  write: boolean;
  /** The area a connection must allow (empty areas allow all); none for whoami. */
  scope?: AgentScope;
  /** Organization types it makes sense for; every type when left out. */
  types?: OrgType[];
  call: (args: z.infer<S>) => ApiCall;
  /** Keeps only what the assistant needs of a long answer, so it is not cut off. */
  pick?: (body: unknown) => unknown;
}

const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'A date as YYYY-MM-DD.')
  .describe('A date as YYYY-MM-DD (Asia/Seoul).');
const id = (what: string) => z.string().uuid().describe(`The ${what} id (a UUID).`);
const version = z
  .number()
  .int()
  .min(1)
  .describe(
    'The version of the record you read (the "version" field from the get tool). The change is refused if someone changed it since; read it again and retry.',
  );

/** Decided 2026-12-29 (issue 166): a list of hundreds of items by name and category only. */
export function shortSupplierList(body: unknown): unknown {
  const s = body as {
    id: string;
    name: string;
    categories: { id: string; name: string; version: number }[];
    items: {
      id: string;
      name: string;
      supplierName: string | null;
      barcode: string | null;
      productCode: string | null;
      productId: string | null;
      version: number;
      categoryId: string | null;
      archived: boolean;
    }[];
  };
  const named = new Map(s.categories.map((c) => [c.id, c.name]));
  return {
    id: s.id,
    name: s.name,
    categories: s.categories.map((c) => ({ id: c.id, name: c.name })),
    items: s.items
      .filter((i) => !i.archived)
      .map((i) => ({
        id: i.id,
        name: i.supplierName ?? i.name,
        version: i.version,
        ...(i.barcode ? { barcode: i.barcode } : {}),
        ...(i.productCode ? { code: i.productCode } : {}),
        // Decided 2026-12-30 (issue 209): only when the store has a product for it.
        ...(i.productId ? { linked: true } : {}),
        ...(i.categoryId ? { category: named.get(i.categoryId) } : {}),
      })),
  };
}

/** Decided 2026-12-29 (issue 167): the comparison without file links and long rows. */
export function shortTaxInvoices(body: unknown): unknown {
  const c = body as {
    from: string;
    to: string;
    totals: object;
    items: {
      kind: string;
      supplierId: string;
      name: string;
      paid: number;
      invoiced: number;
      difference: number;
      invoices: {
        id: string;
        issuedOn: string;
        supplyAmount: number;
        vat: number;
        total: number;
        approvalNumber: string | null;
        removed: boolean;
        fileUrl: string | null;
      }[];
    }[];
  };
  return {
    from: c.from,
    to: c.to,
    totals: c.totals,
    suppliers: c.items.map((s) => ({
      supplier_kind: s.kind,
      supplier_id: s.supplierId,
      name: s.name,
      paid: s.paid,
      invoiced: s.invoiced,
      difference: s.difference,
      invoices: s.invoices
        .filter((i) => !i.removed)
        .map((i) => ({
          id: i.id,
          issuedOn: i.issuedOn,
          supplyAmount: i.supplyAmount,
          vat: i.vat,
          total: i.total,
          approvalNumber: i.approvalNumber,
          hasFile: i.fileUrl !== null,
        })),
    })),
  };
}

/** The supplier's details and which documents there are; the files are opened in the app. */
export function shortSupplierDocs(body: unknown): unknown {
  const d = body as {
    details: object;
    version: number;
    documents: { kind: string; title: string; validUntil: string | null }[];
  };
  return {
    details: d.details,
    version: d.version,
    documents: d.documents.map(({ kind, title, validUntil }) => ({ kind, title, validUntil })),
  };
}

const paymentMethod = z.enum(['transfer', 'cash', 'card', 'other']).describe('How it was paid.');

const SELLERS: OrgType[] = ['provider', 'distributor'];
const STORES: OrgType[] = ['contractor'];
const MARKET: OrgType[] = ['contractor', 'distributor'];

/** Seoul's date, `days` from today. */
export function seoulDay(days = 0, now = Date.now()): string {
  return new Date(now + 9 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
}

const tool = <S extends z.ZodObject>(t: Tool<S>) => t as unknown as Tool;

export const TOOLS: Tool[] = [
  tool({
    name: 'whoami',
    title: 'Who am I connected as',
    description:
      'Start here. Returns the organization this connection works in (name and type: provider = bakery, contractor = store, distributor), the access level and the rules. Read-only.',
    input: z.object({}),
    write: false,
    call: () => ({ method: 'GET', path: '/agent/whoami' }),
  }),

  // Products
  tool({
    name: 'list_products',
    title: 'List or search products',
    description:
      "The organization's own products with code, pack size, halal status, barcodes, price and availability. Search by name, product code or barcode with `query`.",
    input: z.object({
      query: z
        .string()
        .max(100)
        .optional()
        .describe('Part of a name, a product code or a barcode.'),
      include_hidden: z.boolean().optional().describe('Also list hidden products.'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe('At most this many (default 50).'),
    }),
    write: false,
    scope: 'catalog',
    call: (a) => ({
      method: 'GET',
      path: '/market/products',
      query: { q: a.query, include_hidden: a.include_hidden, limit: a.limit ?? 50 },
    }),
  }),
  tool({
    name: 'get_product',
    title: 'Get one product',
    description: 'One product by id, with its current version (needed to update it).',
    input: z.object({ product_id: id('product') }),
    write: false,
    scope: 'catalog',
    call: (a) => ({ method: 'GET', path: `/market/products/${a.product_id}` }),
  }),
  tool({
    name: 'find_product_by_barcode',
    title: 'Find a product by barcode',
    description:
      'Which of the organization’s products carries this barcode (EAN, UPC or own code).',
    input: z.object({
      barcode: z.string().min(1).max(64).describe('The scanned or typed barcode.'),
    }),
    write: false,
    scope: 'catalog',
    call: (a) => ({ method: 'GET', path: `/market/barcodes/${encodeURIComponent(a.barcode)}` }),
  }),
  tool({
    name: 'add_product_barcode',
    title: 'Add a barcode to a product',
    description:
      'Adds a barcode to one of the organization’s products (bakery or distributor). Stores take deliveries into stock at their item with the same barcode. A barcode can be on only one product; removing one is done in the app.',
    input: z.object({
      product_id: id('product'),
      barcode: z
        .string()
        .min(4)
        .max(64)
        .describe('The barcode as printed (EAN-13, UPC or own code), digits and letters only.'),
      units_per_scan: z
        .number()
        .int()
        .min(1)
        .max(10000)
        .optional()
        .describe(
          'How many units one scan counts as: 1 for a single item (the default), 12 for a box of 12.',
        ),
    }),
    write: true,
    scope: 'catalog',
    types: [...SELLERS, ...STORES],
    call: (a) => ({
      method: 'POST',
      path: `/market/products/${a.product_id}/barcodes`,
      body: { barcode: a.barcode, unitsPerScan: a.units_per_scan ?? 1 },
    }),
  }),

  // Stock
  tool({
    name: 'set_stock_settings',
    title: 'Stock settings: expiry alerts',
    // Decided 2026-12-13 (owner, #53): Auto Stock In is switched per supplier, by a store admin
    // in the app. This tool never turns it on: auto_receive_deliveries is accepted for older
    // assistants but ignored, and the current settings are returned.
    description:
      'expiry_alert_days: days before expiry that admins are alerted, at most 5. near_expiry_days: how many days ahead the Near expiry list and the daily count use (0 to 365; null uses 7). pos_name: the POS a store’s products come from, such as UP Solution (null: none); what suppliers send that it has not got is then flagged. Returns the stock settings. Auto Stock In (deliveries going into stock by themselves) is switched on per supplier by a store admin in the app, not here; auto_receive_deliveries is ignored.',
    input: z.object({
      auto_receive_deliveries: z.boolean().optional(),
      expiry_alert_days: z.array(z.number().int().min(0).max(365)).max(5).optional(),
      near_expiry_days: z
        .number()
        .int()
        .min(0)
        .max(365)
        .nullable()
        .optional()
        .describe('Days ahead for Near expiry. Null uses 7.'),
      pos_name: z.string().min(1).max(40).nullable().optional().describe('Stores only.'),
    }),
    write: true,
    scope: 'inventory',
    types: ['distributor', 'contractor'],
    call: (a) => {
      const body: {
        expiryAlertDays?: number[];
        nearExpiryDays?: number | null;
        posName?: string | null;
      } = {};
      if (a.expiry_alert_days !== undefined) body.expiryAlertDays = a.expiry_alert_days;
      if (a.near_expiry_days !== undefined) body.nearExpiryDays = a.near_expiry_days;
      if (a.pos_name !== undefined) body.posName = a.pos_name;
      return Object.keys(body).length
        ? { method: 'PUT' as const, path: '/market/stock/settings', body }
        : { method: 'GET' as const, path: '/market/stock/settings' };
    },
  }),
  tool({
    name: 'stock_levels',
    title: 'Stock on hand',
    description:
      'Stock on hand by product and lot, soonest expiry first. Filter with `query`: words of the name in any order, a product code or a barcode (letter case, apostrophes and spaces do not matter).',
    input: z.object({
      query: z.string().max(100).optional().describe('Words of the name, a code or a barcode.'),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({ method: 'GET', path: '/market/stock', query: { q: a.query } }),
  }),
  tool({
    name: 'shelves',
    title: 'Which shelf each product is on',
    description:
      'For a store that turned shelf locations on: every shelf label (A1, A2, ...) and each product with its shelf (null: not on a shelf yet). on false: the store does not record shelves, so never say where something is.',
    input: z.object({}),
    write: false,
    scope: 'inventory',
    types: STORES,
    call: () => ({ method: 'GET', path: '/market/shelves' }),
  }),
  tool({
    name: 'put_on_shelf',
    title: 'Put products on a shelf',
    description:
      'Records that these products are on a shelf (a letter and a number, like A1). A product has one shelf, so this moves it; shelf null takes it off. The answer says where each one was before.',
    input: z.object({
      shelf: z.string().trim().max(5).nullable(),
      product_ids: z.array(id('product')).min(1).max(200),
    }),
    write: true,
    scope: 'inventory',
    types: STORES,
    call: (a) => ({
      method: 'PUT',
      path: '/market/shelves/products',
      body: { shelf: a.shelf, productIds: a.product_ids },
    }),
  }),
  tool({
    name: 'stock_status',
    title: 'Stock worth, running out and what to order',
    description:
      'How the stock stands now: what it is worth (at what the store last paid, and at today’s shelf price; money only for owners and admins), how many items are in stock, out, running out (fewer than 7 days left at the pace of the last 28 days of sales) or not selling, and what to order: enough for `cover` days (default 14) minus what is on hand, in boxes where the item has a box size. Each item has state (out, low, ok, not_selling, not_stocked, or stopped when the store no longer sells it: never suggest ordering those), on_hand, perDay, daysLeft and suggest. Use `only` to list just some items, e.g. to_order. When summary.neverStocked is true nothing was ever stocked in or counted, so stock starts at 0: suggest counting the shelves first.',
    input: z.object({
      cover: z
        .number()
        .int()
        .min(1)
        .max(90)
        .optional()
        .describe('Days an order should last. Default 14.'),
      only: z
        .enum(['to_order', 'out', 'low', 'not_selling', 'stopped', 'in_stock', 'expiring'])
        .optional()
        .describe('List only these items; the summary still counts everything.'),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/stock/status',
      query: { cover: a.cover, only: a.only },
    }),
  }),
  tool({
    name: 'expiring_stock',
    title: 'Stock expiring soon',
    description:
      "Lots that expire within `days` days, and lots already expired, soonest first. Leave `days` out to use this organization's near-expiry window (default 7). Each lot has lotId, product, quantity, expiresOn and daysLeft (negative when expired). `markdown` is a suggested price cut when the lot would not sell out in time at the present pace: leftOver, percent, salePrice, until, and belowCost (true when that is less than it was bought for). It is null when none is needed. Show the suggestion and wait for a yes; then set_product_sale puts the product on sale. A sale covers every batch of the product.",
    input: z.object({ days: z.number().int().min(0).max(365).optional() }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/stock/expiring',
      query: a.days === undefined ? {} : { days: a.days },
    }),
  }),
  tool({
    name: 'fix_batch_expiry',
    title: 'Fix a batch expiry date',
    // Decided 2026-12-19 (owner): fixes a date logged by mistake; same check and audit as the app.
    description:
      'Fixes the expiry date of one batch (lot) that was logged by mistake. Read expiring_stock first: pass the lotId as lot_id and that lot’s expiresOn as was. Only the date changes, not the quantity. Refused with a conflict if the batch changed since you read it; read again. Do not use this to keep selling goods that really expired.',
    input: z.object({
      lot_id: id('lot'),
      expires_on: z.iso.date().describe('The right expiry date, YYYY-MM-DD.'),
      was: z.iso.date().nullable().describe('The expiresOn you read (null if none).'),
      reason: z.string().max(300).optional(),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'PUT',
      path: `/market/stock/lots/${a.lot_id}/expiry`,
      body: {
        expiresOn: a.expires_on,
        was: a.was,
        ...(a.reason ? { reason: a.reason } : {}),
      },
    }),
  }),
  tool({
    name: 'stock_history',
    title: 'Stock level by day',
    description:
      'How many units were in stock at the end of each of the last `days` days (default 30), oldest first, with what was received, sold and otherwise changed (counts, write-offs, corrections) that day. For the whole store, or one product with product_id. For single movements use stock_movements.',
    input: z.object({
      days: z.number().int().min(1).max(365).optional().describe('Default 30.'),
      product_id: id('product').optional(),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/stock/history',
      query: { days: a.days, productId: a.product_id },
    }),
  }),
  tool({
    name: 'stock_movements',
    title: 'Stock history',
    description: 'The stock ledger, newest first: receipts, sales, write-offs and corrections.',
    input: z.object({
      product_id: id('product').optional(),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/stock/movements',
      query: { product_id: a.product_id, limit: a.limit ?? 50 },
    }),
  }),

  // Orders and deliveries
  tool({
    name: 'list_orders',
    title: 'List orders',
    description:
      'Orders by delivery date, with lines and value. Defaults to 7 days back to 14 days ahead. At most 62 days at a time.',
    input: z.object({ from: date.optional(), to: date.optional() }),
    write: false,
    scope: 'orders',
    call: (a) => ({
      method: 'GET',
      path: '/orders',
      query: { from: a.from ?? seoulDay(-7), to: a.to ?? seoulDay(14) },
    }),
  }),
  tool({
    name: 'get_order',
    title: 'Get one order',
    description: 'One order with its lines, status and version.',
    input: z.object({ order_id: id('order') }),
    write: false,
    scope: 'orders',
    call: (a) => ({ method: 'GET', path: `/orders/${a.order_id}` }),
  }),
  tool({
    name: 'orders_due_next',
    title: 'Orders due next',
    description:
      "For a seller: every store's order due for delivery next (not simply tomorrow's), with totals.",
    input: z.object({}),
    write: false,
    scope: 'orders',
    types: SELLERS,
    call: () => ({ method: 'GET', path: '/orders/due-next' }),
  }),
  tool({
    name: 'delivery_route',
    title: 'Deliveries in driving order',
    description:
      'A day’s deliveries in the order to drive them (straight lines, not roads), with expected times, drivers and distances. Leave date out for the earliest day with something left to deliver; days lists the others. unplaced: stores that have not set their place.',
    input: z.object({ date: date.optional(), driver_id: z.uuid().optional() }),
    write: false,
    scope: 'orders',
    types: SELLERS,
    call: (a) => ({
      method: 'GET',
      path: '/orders/route',
      query: { date: a.date, driver_id: a.driver_id },
    }),
  }),
  tool({
    name: 'arrange_delivery_route',
    title: 'Put a day’s deliveries in your own order',
    description:
      'Saves the order of the stops for a delivery day, first stop first (order ids from delivery_route). order "shortest" forgets it and goes back to the shortest. Changes only where the stops come in the route.',
    input: z.object({
      date,
      order_ids: z.array(id('order')).min(1).max(100),
      order: z.enum(['mine', 'shortest']).default('mine'),
    }),
    write: true,
    scope: 'orders',
    types: SELLERS,
    call: (a) => ({
      method: 'PUT',
      path: '/orders/route',
      body: { date: a.date, orderIds: a.order_ids, order: a.order },
    }),
  }),
  tool({
    name: 'list_deliveries',
    title: 'List deliveries',
    description:
      'Deliveries by date with delivered quantities and status (draft, completed, confirmed, change_requested). Defaults to the last 14 days to 7 days ahead; at most 62 days at a time.',
    input: z.object({
      from: date.optional(),
      to: date.optional(),
      status: z.enum(['draft', 'completed', 'confirmed', 'change_requested']).optional(),
    }),
    write: false,
    scope: 'orders',
    call: (a) => ({
      method: 'GET',
      path: '/deliveries',
      query: { from: a.from ?? seoulDay(-14), to: a.to ?? seoulDay(7), status: a.status },
    }),
  }),
  tool({
    name: 'get_delivery',
    title: 'Get one delivery',
    description: 'One delivery with its lines and status.',
    input: z.object({ delivery_id: id('delivery') }),
    write: false,
    scope: 'orders',
    call: (a) => ({ method: 'GET', path: `/deliveries/${a.delivery_id}` }),
  }),

  // Suppliers and customers
  tool({
    name: 'list_suppliers',
    title: 'List suppliers',
    description: "A store's bakeries and distributors, and whether each approved the store.",
    input: z.object({}),
    write: false,
    scope: 'catalog',
    types: STORES,
    call: () => ({ method: 'GET', path: '/market/suppliers' }),
  }),
  tool({
    name: 'product_offers',
    title: 'Who sells one of our items',
    description:
      "For one of this store's own items (find it with find_product_by_barcode), every approved supplier selling the same product (shared barcode, or a match chosen by hand), cheapest first: the store's price, what is on the truck, and placed orders that can still change. 'manual' lists the store's Manual suppliers (no Haydar account) with the item on their list; quantities and price there are per box or piece as its unit says. Read only; order from 'items' with place_order; an order to a Manual supplier is placed in the app.",
    input: z.object({ product_id: id('product') }),
    write: false,
    scope: 'orders',
    types: STORES,
    call: (a) => ({ method: 'GET', path: `/market/products/${a.product_id}/offers` }),
  }),
  // Decided 2027-01-01 (owner): a store compares its own suppliers' prices.
  tool({
    name: 'compare_supplier_prices',
    title: "Compare our suppliers' prices",
    description:
      "For stores. Products that two or more of this store's suppliers sell (shared barcode, or a match the store chose), at this store's own prices, cheapest per piece first. payMore is the won a piece saved by the cheapest against where the store ordered it last (90 days; 0 when it is the cheapest or not ordered). The largest payMore comes first; total says how many there are in all. unitPrice is per box or piece as unit says; compare with pricePerPiece. supplier_id keeps only what that supplier sells. Read only.",
    input: z.object({
      supplier_id: id('supplier').optional(),
      limit: z.number().int().min(1).max(500).default(100),
    }),
    write: false,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: '/market/price-comparison',
      query: { supplierId: a.supplier_id, limit: a.limit },
    }),
  }),
  // Decided 2026-12-29 (owner, issue 166): sorting a Manual supplier's long list into categories.
  tool({
    name: 'list_manual_suppliers',
    title: 'List Manual suppliers',
    description:
      "A store's Manual suppliers: its own suppliers without a Haydar account, each with how many items are on its list.",
    input: z.object({}),
    write: false,
    scope: 'orders',
    types: STORES,
    call: () => ({ method: 'GET', path: '/market/custom-suppliers' }),
  }),
  tool({
    name: 'manual_supplier_items',
    title: "A Manual supplier's items and categories",
    description:
      "One Manual supplier's own categories, and every item on its list with its id, name, barcode, product code and category. linked is there only when the item is one of the store's own products; the others are ordered all the same. An item without a category shows under Other in the app.",
    input: z.object({ supplier_id: id('Manual supplier') }),
    write: false,
    scope: 'orders',
    types: STORES,
    call: (a) => ({ method: 'GET', path: `/market/custom-suppliers/${a.supplier_id}` }),
    pick: shortSupplierList,
  }),
  tool({
    name: 'add_manual_supplier_category',
    title: 'Add a category to a Manual supplier',
    description:
      "Adds one of the supplier's own categories, last in the list; the answer has its id. A name that is there already is refused. These are not the store's product categories.",
    input: z.object({
      supplier_id: id('Manual supplier'),
      name: z.string().min(1).max(60).describe('Such as Drinks.'),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/market/custom-suppliers/${a.supplier_id}/categories`,
      body: { name: a.name },
    }),
  }),
  tool({
    name: 'sort_manual_supplier_items',
    title: "Put a Manual supplier's items in a category",
    description:
      'Puts up to 1000 items of one Manual supplier in one of its categories, in one call. Leave category_id null to take them out of their category (they then show under Other). Sending the same call again changes nothing. Get the ids from manual_supplier_items.',
    input: z.object({
      supplier_id: id('Manual supplier'),
      category_id: z.string().uuid().nullable().describe('The category id, or null for Other.'),
      item_ids: z.array(z.string().uuid()).min(1).max(1000).describe('The ids of the items.'),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'PUT',
      path: `/market/custom-suppliers/${a.supplier_id}/item-categories`,
      body: { categoryId: a.category_id, itemIds: a.item_ids },
    }),
  }),
  // Decided 2026-12-30 (owner, issue 209): a supplier's catalog is apart from the store's products.
  tool({
    name: 'import_manual_supplier_items',
    title: "Put a Manual supplier's price list on its list",
    description:
      "Adds and updates up to 200 items of one Manual supplier in one call. A row is an item already on the list when it has the same barcode, else the same product code, else the same name: what the row says is changed and the rest stays. Other rows are added. It never makes a product in the store and never changes one; an item is linked by itself when exactly one of the store's products has its barcode. Sending the same rows again changes nothing.",
    input: z.object({
      supplier_id: id('Manual supplier'),
      items: z
        .array(
          z.object({
            name: z.string().min(1).max(200).describe('As the supplier writes it.'),
            barcodes: z
              .array(z.string().min(1).max(64))
              .max(10)
              .optional()
              .describe('Leave out when the price list has none.'),
            product_code: z.string().min(1).max(64).optional().describe("The supplier's own code."),
            category: z.string().min(1).max(60).optional().describe('Made when it is not there.'),
            unit: z.enum(['box', 'piece']).optional().describe('How it is ordered; box if new.'),
            units_per_box: z.number().int().min(1).max(10000).optional(),
            price: z.number().int().min(0).optional().describe('Won for one unit (box or piece).'),
            piece_price: z
              .number()
              .int()
              .min(0)
              .optional()
              .describe('Won for one piece, by the box.'),
            also_by_piece: z.boolean().optional().describe('Sold by the box and by the piece.'),
          }),
        )
        .min(1)
        .max(200),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/market/custom-suppliers/${a.supplier_id}/items/import`,
      body: {
        items: a.items.map((i) => ({
          name: i.name,
          barcodes: i.barcodes?.map((barcode) => ({ barcode })),
          productCode: i.product_code,
          category: i.category,
          unit: i.unit,
          unitsPerBox: i.units_per_box,
          price: i.price,
          piecePrice: i.piece_price,
          alsoByPiece: i.also_by_piece,
        })),
      },
    }),
  }),
  tool({
    name: 'link_manual_supplier_item',
    title: "Say which of the store's products a supplier's item is",
    description:
      "Links one item of a Manual supplier to one of the store's own products, or takes the link off with product_id null. The item keeps the supplier's name and the product is not changed. Items with the same barcode link by themselves; use this for the others, when you are sure. version is from manual_supplier_items.",
    input: z.object({
      supplier_id: id('Manual supplier'),
      item_id: id('Item'),
      version: z.number().int(),
      product_id: z.string().uuid().nullable(),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'PATCH',
      path: `/market/custom-suppliers/${a.supplier_id}/items/${a.item_id}`,
      body: { productId: a.product_id },
      ifMatch: a.version,
    }),
  }),
  tool({
    name: 'unregistered_products',
    title: "What suppliers send that the store's POS has not got",
    description:
      "Products on supplier orders and deliveries that are not registered in the store's POS (pos_name, such as UP Solution), with where each was seen, newest first. The owner registers them in the POS; do not make products for them. An entry goes once the product is registered and synced. Without a POS: what is not one of the store's products.",
    input: z.object({
      days: z.number().int().min(1).max(365).optional().describe('How far back; 60 if left out.'),
    }),
    write: false,
    scope: 'inventory',
    types: STORES,
    call: (a) => ({ method: 'GET', path: '/market/stock/unregistered', query: { days: a.days } }),
  }),
  tool({
    name: 'report_pos_products',
    title: 'Say which products the POS has',
    description:
      "For the POS sync: up to 1000 of the store's products that are registered in its POS, each by product_id or barcode. Send every product the sync read from the POS, after it was added or updated here; sending one again changes nothing. unknown lists what is not one of the store's products. Refused until the POS has a name (set_stock_settings, pos_name). Never send a product that is only on a supplier's list.",
    input: z.object({
      products: z
        .array(
          z.object({
            product_id: z.string().uuid().optional(),
            barcode: z.string().min(1).max(64).optional(),
          }),
        )
        .min(1)
        .max(1000),
    }),
    write: true,
    scope: 'inventory',
    types: STORES,
    call: (a) => ({
      method: 'PUT',
      path: '/market/stock/pos-products',
      body: {
        products: a.products.map((p) => ({ productId: p.product_id, barcode: p.barcode })),
      },
    }),
  }),
  // Decided 2026-12-29 (owner, issue 167): payments, tax invoices and details of suppliers.
  tool({
    name: 'manual_supplier_balances',
    title: 'What the store owes its Manual suppliers',
    description:
      "What the store owes each of its Manual suppliers, by its own record: the starting balance plus orders taken into stock minus payments. owed is null while the store has not set a starting day and balance (it does that in the app, on the supplier's Finance tab); a negative number means it paid ahead.",
    input: z.object({}),
    write: false,
    scope: 'finance',
    types: STORES,
    call: () => ({ method: 'GET', path: '/market/custom-suppliers/balances' }),
  }),
  tool({
    name: 'manual_supplier_payments',
    title: 'Payments and orders of one Manual supplier',
    description:
      'What is owed to one Manual supplier, and its orders taken into stock and payments between two days (the last 90 days when left out), newest first. Each payment has its id and version. Check here before logging a payment, so none is logged twice.',
    input: z.object({
      supplier_id: id('Manual supplier'),
      from: date.optional(),
      to: date.optional(),
    }),
    write: false,
    scope: 'finance',
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: `/market/custom-suppliers/${a.supplier_id}/finance`,
      query: { from: a.from, to: a.to },
    }),
  }),
  tool({
    name: 'log_manual_supplier_payment',
    title: 'Log a payment to a Manual supplier',
    description:
      "Logs a payment the store already made to one of its Manual suppliers, today or on an earlier day (not before the supplier's starting day). It moves no money. Sending the same payment_key again logs nothing new, so a retry is safe.",
    input: z.object({
      supplier_id: id('Manual supplier'),
      amount: z.number().int().min(1).describe('The amount paid, in won.'),
      paid_on: date,
      method: paymentMethod.default('transfer'),
      note: z.string().max(500).optional(),
      payment_key: z
        .string()
        .regex(/^[\w.:-]{8,100}$/)
        .describe(
          'Your own key for this one payment, 8 to 100 letters, digits or - _ . : such as bank-2026-12-03-458000-1. Use the same key when you send it again.',
        ),
    }),
    write: true,
    scope: 'finance',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/market/custom-suppliers/${a.supplier_id}/payments`,
      body: { amount: a.amount, paidOn: a.paid_on, method: a.method, note: a.note },
      idempotencyKey: a.payment_key,
    }),
  }),
  tool({
    name: 'change_manual_supplier_payment',
    title: 'Correct a logged payment',
    description:
      'Corrects a payment logged to a Manual supplier. Only the fields you pass change. Read manual_supplier_payments first and pass its version. A payment logged by mistake is taken out by a person in the app.',
    input: z.object({
      supplier_id: id('Manual supplier'),
      payment_id: id('payment'),
      version,
      amount: z.number().int().min(1).optional().describe('In won.'),
      paid_on: date.optional(),
      method: paymentMethod.optional(),
      note: z.string().max(500).nullable().optional(),
    }),
    write: true,
    scope: 'finance',
    types: STORES,
    call: (a) => ({
      method: 'PATCH',
      path: `/market/custom-suppliers/${a.supplier_id}/payments/${a.payment_id}`,
      body: { amount: a.amount, paidOn: a.paid_on, method: a.method, note: a.note },
      ifMatch: a.version,
    }),
  }),
  tool({
    name: 'tax_invoices',
    title: 'Tax invoices compared with payments',
    description:
      'Between two days, what the store paid each supplier (Manual and connected) and the tax invoices filed for it, with the difference: more than 0 was paid but is not invoiced yet. Lists every supplier with its supplier_kind and supplier_id for add_tax_invoice.',
    input: z.object({ from: date, to: date }),
    write: false,
    scope: 'finance',
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: '/market/tax-invoices',
      query: { from: a.from, to: a.to },
    }),
    pick: shortTaxInvoices,
  }),
  tool({
    name: 'add_tax_invoice',
    title: 'File a tax invoice from a supplier',
    description:
      'Files one tax invoice (세금계산서) a supplier issued to the store. Its Hometax approval number is needed, so the same invoice is never filed twice: one that is there already is refused. The file itself is attached in the app. An invoice without that number is added by a person in the app.',
    input: z.object({
      supplier_kind: z
        .enum(['manual', 'connected'])
        .describe('As tax_invoices shows for this supplier.'),
      supplier_id: id('supplier'),
      issued_on: date,
      supply_amount: z
        .number()
        .int()
        .describe('공급가액: the amount without VAT, in won; negative on a corrected invoice.'),
      vat: z.number().int().describe('세액: the VAT in won; 0 on a VAT-free invoice (계산서).'),
      approval_number: z
        .string()
        .min(24)
        .max(30)
        .describe('승인번호: 24 letters and digits; dashes are fine.'),
      note: z.string().max(500).optional(),
    }),
    write: true,
    scope: 'finance',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: '/market/tax-invoices',
      body: {
        supplierKind: a.supplier_kind,
        supplierId: a.supplier_id,
        issuedOn: a.issued_on,
        supplyAmount: a.supply_amount,
        vat: a.vat,
        approvalNumber: a.approval_number,
        note: a.note,
      },
    }),
  }),
  tool({
    name: 'manual_supplier_details',
    title: "A Manual supplier's business details and documents",
    description:
      "One Manual supplier's business number, representative, address, phone and tax-invoice email, with the version to change them, and which documents (such as the business registration or halal certificate) are kept and until when they are valid. The files are opened in the app.",
    input: z.object({ supplier_id: id('Manual supplier') }),
    write: false,
    scope: 'orders',
    types: STORES,
    call: (a) => ({ method: 'GET', path: `/market/custom-suppliers/${a.supplier_id}/documents` }),
    pick: shortSupplierDocs,
  }),
  tool({
    name: 'set_manual_supplier_details',
    title: "Fill in a Manual supplier's business details",
    description:
      "Saves a Manual supplier's business details, for example read from its business registration (사업자등록증). Only the fields you pass change; an empty text clears one. Read manual_supplier_details first and pass its version.",
    input: z.object({
      supplier_id: id('Manual supplier'),
      version,
      business_number: z.string().max(40).optional().describe('사업자등록번호.'),
      representative: z.string().max(120).optional().describe('대표자.'),
      address: z.string().max(300).optional(),
      phone: z.string().max(40).optional(),
      invoice_email: z.string().max(254).optional().describe('Where it receives tax invoices.'),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'PATCH',
      path: `/market/custom-suppliers/${a.supplier_id}/details`,
      body: {
        businessNumber: a.business_number,
        representative: a.representative,
        address: a.address,
        phone: a.phone,
        invoiceEmail: a.invoice_email,
      },
      ifMatch: a.version,
    }),
  }),
  tool({
    name: 'supplier_catalog',
    title: "A supplier's products and prices",
    description:
      "An approved supplier's visible products at this store's price. Use the product ids to place an order.",
    input: z.object({
      supplier_id: id('supplier organization'),
      query: z.string().max(100).optional().describe('Part of a name, a code or a barcode.'),
    }),
    write: false,
    scope: 'catalog',
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: `/market/suppliers/${a.supplier_id}/catalog`,
      query: { q: a.query },
    }),
  }),
  tool({
    name: 'list_customers',
    title: 'List stores (customers)',
    description: "A seller's stores and their price tiers.",
    input: z.object({}),
    write: false,
    scope: 'catalog',
    types: ['distributor'],
    call: () => ({ method: 'GET', path: '/market/customers' }),
  }),
  // Decided 2026-12-30: how much a store may owe its distributor.
  tool({
    name: 'store_credit',
    title: "A store's credit limit",
    description:
      'What a store may owe this distributor (limit, null when there is none), what it owes now (owed), its orders not delivered yet (onOrder), and what is left. link_id is linkId from list_customers. With block true an order past the limit is not taken; with false it is taken and waits for a person to confirm it.',
    input: z.object({ link_id: id('customer link') }),
    write: false,
    scope: 'finance',
    types: ['distributor'],
    call: (a) => ({ method: 'GET', path: `/market/customers/${a.link_id}/credit` }),
  }),
  tool({
    name: 'suggest_store_credit',
    title: 'Suggest a credit limit for a store',
    description:
      'A credit limit worth considering for one store, from the last 90 days: the most it owed and then paid back (paidBack) plus its usual delivery (usualDelivery), rounded up to 10,000 won. suggested is null while it has fewer than 3 deliveries or 3 payments, or never paid back all it owed. It changes nothing: say how the number was made, and call set_store_credit only when the person agrees.',
    input: z.object({ link_id: id('customer link') }),
    write: false,
    scope: 'finance',
    types: ['distributor'],
    call: (a) => ({ method: 'GET', path: `/market/customers/${a.link_id}/credit/suggestion` }),
  }),
  tool({
    name: 'set_store_credit',
    title: "Set a store's credit limit",
    description:
      'Sets how much a store may owe, open orders counted, in whole won. limit null takes the limit off. block true refuses orders past the limit; false (the usual choice) takes them but leaves them for a person to confirm. Read store_credit first and tell the person what the store owes now. Orders already placed do not change.',
    input: z.object({
      link_id: id('customer link'),
      limit: z.number().int().min(0).nullable(),
      block: z.boolean().default(false),
    }),
    write: true,
    scope: 'finance',
    types: ['distributor'],
    call: (a) => ({
      method: 'PUT',
      path: `/market/customers/${a.link_id}/credit`,
      body: { limit: a.limit, block: a.block },
    }),
  }),

  // Reports
  tool({
    name: 'finance_summary',
    title: 'Money summary',
    description:
      'Delivered value, approved and pending payments and what is still owed, over a date range (default the last 30 days).',
    input: z.object({ from: date.optional(), to: date.optional() }),
    write: false,
    scope: 'finance',
    call: (a) => ({
      method: 'GET',
      path: '/finance/summary',
      query: { from: a.from ?? seoulDay(-30), to: a.to ?? seoulDay(0) },
    }),
  }),
  tool({
    name: 'delivery_trends',
    title: 'What was delivered, by store and product, against the days before',
    description:
      'For distributors and producers. The value and units delivered in the last days (default 30), per store and per product, with the same number of days before (previousTotal) and the change in percent (null when there was nothing before). A store with total 0 and a previousTotal bought before and not now. store_id or product_id for one of them.',
    input: z.object({
      days: z.number().int().min(7).max(180).default(30),
      store_id: id('store').optional(),
      product_id: id('product').optional(),
    }),
    write: false,
    scope: 'finance',
    types: SELLERS,
    call: (a) => ({
      method: 'GET',
      path: '/market/delivery-trends',
      query: { days: a.days, storeId: a.store_id, productId: a.product_id },
    }),
  }),
  tool({
    name: 'get_payment_requests',
    title: 'Payment requests and reminders (distributor)',
    description:
      'The default rule and each store’s rule for asking stores to pay: after each confirmed delivery, and reminders (off, weekly on a weekday at a time, or N days after an unpaid delivery), with what each store owes now and the day it was last reminded.',
    input: z.object({}),
    write: false,
    scope: 'finance',
    types: ['distributor'],
    call: () => ({ method: 'GET', path: '/payment-requests/settings' }),
  }),
  tool({
    name: 'set_payment_requests',
    title: 'Set payment requests (distributor)',
    description:
      'Sets the default rule (store_id null) or one store’s own rule. custom false makes a store follow the default again. Read get_payment_requests first and pass the version shown there (0 when the rule was never saved).',
    input: z.object({
      store_id: id('store organization').nullable(),
      version: z
        .number()
        .int()
        .min(0)
        .describe('The version from get_payment_requests (0 if never saved).'),
      custom: z.boolean().default(true).describe('For a store: false follows the default rule.'),
      after_delivery: z.boolean().describe('Ask for payment once a delivery is confirmed.'),
      reminder: z.enum(['off', 'weekly', 'days_after']),
      weekday: z.number().int().min(0).max(6).default(1).describe('For weekly: 0 = Sunday.'),
      time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .default('10:00')
        .describe('HH:MM in Asia/Seoul.'),
      days: z.number().int().min(1).max(60).default(7).describe('For days_after.'),
    }),
    write: true,
    scope: 'finance',
    types: ['distributor'],
    call: (a) => ({
      method: 'PUT',
      path: '/payment-requests/settings',
      body: {
        contractorId: a.store_id,
        ifMatch: a.version,
        custom: a.custom,
        afterDelivery: a.after_delivery,
        reminder: a.reminder,
        weekday: a.weekday,
        time: a.time,
        days: a.days,
      },
    }),
  }),
  tool({
    name: 'remind_store_to_pay',
    title: 'Remind a store to pay (distributor)',
    description:
      'Sends the store’s admins a reminder of what they owe now. At most once a day per store (scheduled reminders count); nothing is sent when nothing is due.',
    input: z.object({ store_id: id('store organization') }),
    write: true,
    scope: 'finance',
    types: ['distributor'],
    call: (a) => ({
      method: 'POST',
      path: '/payment-requests/remind',
      body: { contractorId: a.store_id },
    }),
  }),
  tool({
    name: 'expenses_report',
    title: 'Expenses',
    description:
      'Expenses in a date range with totals by category (default this month so far). Together with finance_summary this gives a simple profit picture.',
    input: z.object({ from: date.optional(), to: date.optional() }),
    write: false,
    scope: 'expenses',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/expenses',
      query: { from: a.from ?? `${seoulDay(0).slice(0, 8)}01`, to: a.to ?? seoulDay(0) },
    }),
  }),

  tool({
    name: 'sales_report',
    title: 'Sales by hour, day, month or product',
    description:
      'What the store sold, in won and units, with profit where the bought price is known, over a date range: by hour of the day (sales with only a day are counted apart as timeUnknown), by day, by month or by product (with each product’s share, and its margin: profit as a percent of its sales, null when the bought price is not known). Optional product_id for one product. At most a year at a time (five years by month). Default: the last 30 days (by month: the last 12 months).',
    input: z.object({
      by: z.enum(['hour', 'day', 'month', 'product']).optional().describe('Default day.'),
      from: date.optional(),
      to: date.optional(),
      product_id: id('product').optional(),
    }),
    write: false,
    scope: 'inventory',
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: '/market/sales/breakdown',
      query: { by: a.by ?? 'day', from: a.from, to: a.to, productId: a.product_id },
    }),
  }),

  tool({
    name: 'slow_sellers',
    title: 'What hardly sells',
    description:
      'For stores. Items on the shelf that at the pace of the last 90 days last longer than 90 days, or sold nothing, most money first (value: what the store paid for what is left; null when not known). Items first stocked less than 30 days ago and items the store stopped selling are left out.',
    input: z.object({}),
    write: false,
    scope: 'inventory',
    types: STORES,
    call: () => ({ method: 'GET', path: '/market/sales/slow' }),
  }),

  tool({
    name: 'coupon_purchases',
    title: 'Coupon purchases',
    description:
      'Coupons clients bought by bank transfer, apart from purchase transfers (decided 2026-12-24). period day, week (Monday to Sunday) or month around day (default today). filter: all (default), approved or rejected follow the period; to_glance (approved by a bank SMS, not yet looked at), on_hold and waiting (transfer sent, not decided) list every open one whatever the period. The summary gives coupons bought, money received, coupon value given, coupon money used in the period and still unused now.',
    input: z.object({
      period: z.enum(['day', 'week', 'month']).optional(),
      day: date.optional(),
      filter: z.enum(['all', 'to_glance', 'on_hold', 'waiting', 'approved', 'rejected']).optional(),
    }),
    write: false,
    types: STORES,
    call: (a) => ({
      method: 'GET',
      path: '/checkout/coupon-orders',
      query: { period: a.period, day: a.day, filter: a.filter },
    }),
  }),

  tool({
    name: 'pickup_orders',
    title: 'Orders for pickup',
    description:
      'What clients ordered ahead in HayPay for pickup: open (default: placed or ready, earliest pickup first) or done. Each has the client, pickup time, note, products and total at the prices when ordered. Nothing is paid ahead. enabled says whether the store takes them.',
    input: z.object({ filter: z.enum(['open', 'done']).optional() }),
    write: false,
    types: STORES,
    call: (a) => ({ method: 'GET', path: '/checkout/pickup-orders', query: { filter: a.filter } }),
  }),

  tool({
    name: 'item_requests',
    title: 'What clients asked the store to bring in',
    description:
      'Things clients asked for in HayPay, the most wanted first: open (default) or done. Each has the text, how many clients asked, ids to answer them together, productId and inStock when the store knows the product. enabled says whether clients can ask.',
    input: z.object({ filter: z.enum(['open', 'done']).optional() }),
    write: false,
    types: STORES,
    call: (a) => ({ method: 'GET', path: '/checkout/item-requests', query: { filter: a.filter } }),
  }),

  tool({
    name: 'pay_later',
    title: 'Who still owes for Pay later',
    description:
      'Purchases HayPay clients took to pay later (decided 2026-12-30), the earliest day first: the client, the amount in won, the last day to pay, whether it is overdue, and sentAt when the client says the transfer is sent (then it waits in the store’s To check). Admins only.',
    input: z.object({}),
    write: false,
    types: STORES,
    call: () => ({ method: 'GET', path: '/checkout/pay-later' }),
  }),

  // Write tools: create and change only, never delete.
  tool({
    name: 'answer_pickup_order',
    title: 'Answer an order for pickup',
    description:
      'For an open order in pickup_orders: ready tells the client to come, declined needs a reason the client sees, collected closes it once handed over. It records no sale and moves no stock. Audited.',
    input: z.object({
      pickup_order_id: id('pickup order'),
      status: z.enum(['ready', 'collected', 'declined']),
      reason: z.string().max(300).optional().describe('Required for declined.'),
    }),
    write: true,
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/checkout/pickup-orders/${a.pickup_order_id}/answer`,
      body: { status: a.status, ...(a.reason ? { reason: a.reason } : {}) },
    }),
  }),
  tool({
    name: 'answer_item_requests',
    title: 'Answer what clients asked for',
    description:
      'For open requests in item_requests (their ids): arrived tells those clients it is in the store now, declined that it will not come, with an optional note they see. Say arrived only when it is on the shelf. It changes no stock. Audited.',
    input: z.object({
      request_ids: z.array(id('request')).min(1).max(200).describe('ids from item_requests.'),
      status: z.enum(['arrived', 'declined']),
      note: z.string().max(200).optional(),
    }),
    write: true,
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: '/checkout/item-requests/answer',
      body: { ids: a.request_ids, status: a.status, ...(a.note ? { note: a.note } : {}) },
    }),
  }),
  tool({
    name: 'settle_pay_later',
    title: 'Mark a Pay later purchase paid or returned',
    description:
      'For a purchase in pay_later without sentAt. paid: the money came another way, for example cash. returned: the items came back and nothing is owed; needs a note. Ask the person first: the client is told, and it cannot be undone here. Audited.',
    input: z.object({
      purchase_id: id('purchase'),
      result: z.enum(['paid', 'returned']),
      note: z.string().max(300).optional().describe('What happened. Required for returned.'),
    }),
    write: true,
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/checkout/pay-later/${a.purchase_id}/settle`,
      body: { result: a.result, ...(a.note ? { note: a.note } : {}) },
    }),
  }),

  tool({
    name: 'glance_coupon',
    title: 'Mark a coupon a bank SMS approved as looked at',
    description:
      'For a coupon in coupon_purchases with state to_glance or on_hold: looks_right ends the glance (and a hold); something_wrong puts it on hold with a note (required). Neither takes coupon money back or adds any; a wrong coupon is fixed with a coupon adjustment by an admin. Audited.',
    input: z.object({
      coupon_order_id: id('coupon order'),
      result: z.enum(['looks_right', 'something_wrong']),
      note: z
        .string()
        .max(300)
        .optional()
        .describe('What looks wrong. Required for something_wrong.'),
    }),
    write: true,
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/checkout/coupon-orders/${a.coupon_order_id}/glance`,
      body: { result: a.result, ...(a.note ? { note: a.note } : {}) },
    }),
  }),

  tool({
    name: 'create_product',
    title: 'Create a product',
    description:
      'Adds a product to the organization’s own catalog. Only `name` is required. Prices are in Korean won. A store: only what it sells. Never use this for a supplier’s catalog or price list; import_manual_supplier_items keeps those apart from the store’s stock.',
    input: z.object({
      name: z.string().min(1).max(200),
      product_code: z.string().max(64).optional(),
      barcodes: z.array(z.string().min(4).max(64)).max(20).optional(),
      price: z.number().int().min(0).optional().describe('Selling price in won.'),
      pack_quantity: z.number().positive().optional(),
      pack_unit: z
        .enum(['g', 'kg', 'pc', 'L', 'mL'])
        .optional()
        .describe('The unit of pack_quantity: g, kg, pc (pieces), L or mL.'),
      case_quantity: z
        .number()
        .int()
        .min(1)
        .max(10000)
        .optional()
        .describe('Packs in one case or box: 12 for "12 x 630 g". Prices stay per pack.'),
      sell_unit: z
        .enum(['box', 'item', 'both'])
        .optional()
        .describe(
          'How stores order it when it has a case_quantity: box (whole boxes only, the default), item (single packs only) or both.',
        ),
      halal_status: z.enum(['halal', 'not_halal', 'unknown']).optional(),
      shelf_life_days: z.number().int().min(1).max(3650).optional(),
      expiry_date: date
        .nullable()
        .optional()
        .describe('The expiry date shown in the catalog (YYYY-MM-DD); null clears it.'),
    }),
    write: true,
    scope: 'catalog',
    call: (a) => ({
      method: 'POST',
      path: '/market/products',
      body: {
        name: a.name,
        productCode: a.product_code,
        barcodes: a.barcodes?.map((barcode) => ({ barcode })),
        anchorPrice: a.price,
        packQuantity: a.pack_quantity,
        packUnit: a.pack_unit,
        caseQuantity: a.case_quantity,
        sellUnit: a.sell_unit,
        halalStatus: a.halal_status,
        shelfLifeDays: a.shelf_life_days,
        expiryDate: a.expiry_date,
      },
    }),
  }),
  tool({
    name: 'update_product',
    title: 'Update a product',
    description:
      'Changes fields of a product. Read it first with get_product and pass its `version`. Hiding a product is allowed; deleting is not.',
    input: z.object({
      product_id: id('product'),
      version,
      name: z.string().min(1).max(200).optional(),
      product_code: z.string().max(64).optional(),
      pack_quantity: z.number().positive().optional(),
      pack_unit: z
        .enum(['g', 'kg', 'pc', 'L', 'mL'])
        .optional()
        .describe('The unit of pack_quantity: g, kg, pc (pieces), L or mL.'),
      case_quantity: z
        .number()
        .int()
        .min(1)
        .max(10000)
        .optional()
        .describe('Packs in one case or box: 12 for "12 x 630 g". Prices stay per pack.'),
      sell_unit: z
        .enum(['box', 'item', 'both'])
        .optional()
        .describe(
          'How stores order it when it has a case_quantity: box (whole boxes only, the default), item (single packs only) or both.',
        ),
      halal_status: z.enum(['halal', 'not_halal', 'unknown']).optional(),
      available: z.boolean().optional().describe('False when out of stock for ordering.'),
      hidden: z.boolean().optional().describe('True hides it from customers.'),
      shelf_life_days: z.number().int().min(1).max(3650).optional(),
      expiry_date: date
        .nullable()
        .optional()
        .describe('The expiry date shown in the catalog (YYYY-MM-DD); null clears it.'),
    }),
    write: true,
    scope: 'catalog',
    call: (a) => ({
      method: 'PATCH',
      path: `/market/products/${a.product_id}`,
      ifMatch: a.version,
      body: {
        name: a.name,
        productCode: a.product_code,
        packQuantity: a.pack_quantity,
        packUnit: a.pack_unit,
        caseQuantity: a.case_quantity,
        sellUnit: a.sell_unit,
        halalStatus: a.halal_status,
        available: a.available,
        hidden: a.hidden,
        shelfLifeDays: a.shelf_life_days,
        expiryDate: a.expiry_date,
      },
    }),
  }),
  tool({
    name: 'update_products_bulk',
    title: 'Change many products at once',
    description:
      'Decided 2026-12-16 (owner): sets the same halal status, category, ordering or visibility on up to 500 products in one step, like select mode on the Products page. Only the fields you pass change. Products that already have the values are left alone, so a retry is safe. Find ids with list_products.',
    input: z.object({
      product_ids: z.array(id('product')).min(1).max(500),
      halal_status: z.enum(['halal', 'not_halal', 'unknown']).optional(),
      category_id: z
        .string()
        .uuid()
        .nullable()
        .optional()
        .describe(
          'A category id: the type.id of a product in list_products results. null takes them out of any category.',
        ),
      available: z.boolean().optional().describe('False: stores cannot order them.'),
      hidden: z.boolean().optional().describe('True hides them from stores.'),
    }),
    write: true,
    scope: 'catalog',
    call: (a) => ({
      method: 'POST',
      path: '/market/products/bulk-update',
      body: {
        ids: a.product_ids,
        changes: {
          halalStatus: a.halal_status,
          typeId: a.category_id,
          available: a.available,
          hidden: a.hidden,
        },
      },
    }),
  }),
  tool({
    name: 'set_product_sale',
    title: 'Put a product on sale',
    description:
      'Decided 2026-12-10 (owner): puts a product on sale or changes its sale. Customers see the regular price struck through and sale_price beside it. `until` is the last sale day (YYYY-MM-DD, Seoul); leave it out for no end. Setting it again replaces the sale, so a retry is safe.',
    input: z.object({
      product_id: id('product'),
      sale_price: z
        .number()
        .int()
        .min(0)
        .describe('The sale price in won, below the regular price.'),
      until: date.optional().describe('Last day of the sale; leave out for no end.'),
    }),
    write: true,
    scope: 'catalog',
    call: (a) => ({
      method: 'PUT',
      path: `/market/products/${a.product_id}/sale`,
      body: { salePrice: a.sale_price, until: a.until ?? null },
    }),
  }),
  tool({
    name: 'end_product_sale',
    title: 'End a product sale now',
    description: 'Ends the running sale now. Nothing is deleted: the sale keeps its end time.',
    input: z.object({ product_id: id('product') }),
    write: true,
    scope: 'catalog',
    call: (a) => ({ method: 'POST', path: `/market/products/${a.product_id}/sale/end` }),
  }),
  // Decided 2026-12-30: the next orders from what is running out; the person places them.
  tool({
    name: 'suggested_orders',
    title: 'What to order next, by supplier',
    description:
      'For stores. What is running out, as orders by supplier: from where the store last ordered each item, else the cheapest; less what is coming or on the truck already. cover is how many days of sales the orders should last. quantity is what to save (boxes when unit is box, else pieces, in steps of step). noSupplier lists items no supplier sells. Nothing is saved.',
    input: z.object({ cover: z.number().int().min(1).max(90).default(14) }),
    write: false,
    scope: 'orders',
    types: ['contractor'],
    call: (a) => ({
      method: 'GET',
      path: '/market/order-drafts/suggested',
      query: { cover: a.cover },
    }),
  }),
  tool({
    name: 'truck_orders',
    title: 'Orders waiting on the truck',
    description:
      'For stores. The orders this person saved to finish later, one per supplier, with their lines.',
    input: z.object({}),
    write: false,
    scope: 'orders',
    types: ['contractor'],
    call: () => ({ method: 'GET', path: '/market/order-drafts' }),
  }),
  tool({
    name: 'save_truck_order',
    title: 'Save an order on the truck',
    description:
      'For stores. Saves the whole order for one supplier on the truck, replacing its lines there: read truck_orders first and send the lines that should stay too. It is not placed: the person opens it in HAYDAR, checks it and places it. Show the lines and wait for a yes before you call it.',
    input: z.object({
      supplier_id: id('supplier'),
      lines: z
        .array(
          z.object({
            product_id: id('supplier product (productId in suggested_orders)'),
            name: z.string().min(1).max(200),
            quantity: z.number().int().min(1).max(100_000),
            unit_price: z.number().int().min(0).nullable().default(null),
            unit: z
              .enum(['box', 'piece'])
              .optional()
              .describe('Only for a Manual supplier, as suggested_orders gave it.'),
          }),
        )
        .min(1)
        .max(500),
    }),
    write: true,
    scope: 'orders',
    types: ['contractor'],
    call: (a) => ({
      method: 'PUT',
      path: `/market/order-drafts/${a.supplier_id}`,
      body: {
        lines: a.lines.map((l) => ({
          productId: l.product_id,
          name: l.name,
          quantity: l.quantity,
          unitPrice: l.unit_price,
          ...(l.unit ? { unit: l.unit } : {}),
        })),
      },
    }),
  }),
  tool({
    name: 'set_product_selling',
    title: 'Stop selling a product, or sell it again',
    description:
      'For stores. selling false takes a product the store no longer sells out of its stock lists (to order, running out, out of stock, needs count); true brings it back. Its stock, price and history stay, and it can still be scanned. Stocking it in, or counting some on the shelf, brings it back by itself. See the stopped ones with stock_status and only: stopped.',
    input: z.object({ product_id: id('product'), selling: z.boolean() }),
    write: true,
    scope: 'catalog',
    types: ['contractor'],
    call: (a) => ({
      method: 'PUT',
      path: `/market/products/${a.product_id}/selling`,
      body: { selling: a.selling },
    }),
  }),
  tool({
    name: 'get_catalog_link',
    title: 'Get the public catalog link',
    description:
      'The public catalog link that works now (path /c/<token>, relative to the store app), whether it shows prices, and its views, link requests and orders in the last 30 days. link is null when it is off.',
    input: z.object({}),
    write: false,
    scope: 'catalog',
    types: ['distributor', 'provider'],
    call: () => ({ method: 'GET', path: '/market/catalog-link' }),
  }),
  tool({
    name: 'set_catalog_link',
    title: 'Turn the public catalog link on, off or new',
    description:
      'action on: keeps the working link or makes one. new: makes a new link; the old one stops working. off: turns the link off (nothing is deleted). show_prices or hide_prices: whether anyone with the link sees prices.',
    input: z.object({ action: z.enum(['on', 'off', 'new', 'show_prices', 'hide_prices']) }),
    write: true,
    scope: 'catalog',
    types: ['distributor', 'provider'],
    call: (a) =>
      a.action === 'show_prices' || a.action === 'hide_prices'
        ? {
            method: 'PATCH',
            path: '/market/catalog-link',
            body: { showPrices: a.action === 'show_prices' },
          }
        : {
            method: 'POST',
            path: a.action === 'new' ? '/market/catalog-link' : `/market/catalog-link/${a.action}`,
          },
  }),
  tool({
    name: 'list_promotions',
    title: 'List promotions and store groups',
    description:
      'Promotions newest first: title, note, products in order, audience (all_stores, public_visitors, group and tier ids), start and end days, state (scheduled, running, paused, ended), results (stores that saw it, items added, boxes ordered) and version. Also the store groups (with their store ids) and price tiers, for audiences.',
    input: z.object({}),
    write: false,
    scope: 'catalog',
    types: SELLERS,
    call: () => ({ method: 'GET', path: '/market/promotions' }),
  }),
  tool({
    name: 'create_promotion',
    title: 'Create a promotion',
    description:
      "Promotes products to chosen stores: they show first in those stores' catalog between the start and end days (Seoul, both included). It never changes a price. Give at least one audience: all_stores, public_visitors (the public catalog page), group_ids or tier_ids (from list_promotions). Up to 20 products from your own catalog.",
    input: z.object({
      title: z.string().min(1).max(80),
      note: z.string().max(200).optional().describe('A short line shown to the store.'),
      product_ids: z.array(id('product')).min(1).max(20),
      all_stores: z.boolean().optional(),
      public_visitors: z.boolean().optional(),
      group_ids: z.array(id('store group')).max(50).optional(),
      tier_ids: z.array(id('price tier')).max(50).optional(),
      starts_on: date,
      ends_on: date,
    }),
    write: true,
    scope: 'catalog',
    types: SELLERS,
    call: (a) => ({
      method: 'POST',
      path: '/market/promotions',
      body: {
        title: a.title,
        note: a.note ?? null,
        productIds: a.product_ids,
        audience: {
          allStores: a.all_stores ?? false,
          publicVisitors: a.public_visitors ?? false,
          groupIds: a.group_ids ?? [],
          tierIds: a.tier_ids ?? [],
        },
        startsOn: a.starts_on,
        endsOn: a.ends_on,
      },
    }),
  }),
  tool({
    name: 'update_promotion',
    title: 'Change, pause or resume a promotion',
    description:
      'Changes only the fields given. status paused hides it; active shows it again. Products replace the list (in order). An audience, when given, is the whole audience. Ended promotions cannot change.',
    input: z.object({
      promotion_id: id('promotion'),
      version,
      title: z.string().min(1).max(80).optional(),
      note: z.string().max(200).optional(),
      product_ids: z.array(id('product')).min(1).max(20).optional(),
      audience: z
        .object({
          all_stores: z.boolean().optional(),
          public_visitors: z.boolean().optional(),
          group_ids: z.array(id('store group')).max(50).optional(),
          tier_ids: z.array(id('price tier')).max(50).optional(),
        })
        .strict()
        .optional(),
      starts_on: date.optional(),
      ends_on: date.optional(),
      status: z.enum(['active', 'paused']).optional(),
    }),
    write: true,
    scope: 'catalog',
    types: SELLERS,
    call: (a) => ({
      method: 'PATCH',
      path: `/market/promotions/${a.promotion_id}`,
      ifMatch: a.version,
      body: {
        ...(a.title !== undefined ? { title: a.title } : {}),
        ...(a.note !== undefined ? { note: a.note } : {}),
        ...(a.product_ids ? { productIds: a.product_ids } : {}),
        ...(a.audience
          ? {
              audience: {
                allStores: a.audience.all_stores ?? false,
                publicVisitors: a.audience.public_visitors ?? false,
                groupIds: a.audience.group_ids ?? [],
                tierIds: a.audience.tier_ids ?? [],
              },
            }
          : {}),
        ...(a.starts_on ? { startsOn: a.starts_on } : {}),
        ...(a.ends_on ? { endsOn: a.ends_on } : {}),
        ...(a.status ? { status: a.status } : {}),
      },
    }),
  }),
  tool({
    name: 'end_promotion',
    title: 'End a promotion now',
    description: 'Ends it now. Nothing is deleted: it stays in the list with its results.',
    input: z.object({ promotion_id: id('promotion') }),
    write: true,
    scope: 'catalog',
    types: SELLERS,
    call: (a) => ({ method: 'POST', path: `/market/promotions/${a.promotion_id}/end` }),
  }),
  tool({
    name: 'set_store_groups',
    title: 'Put stores in a store group',
    description:
      'Sets exactly which of your stores are in the group with this name (made when new). Stores not listed are taken out of it; nothing is deleted. Store ids are the organization ids from list_customers. Stores never see group names.',
    input: z.object({
      name: z.string().min(1).max(60),
      store_ids: z.array(id('store')).max(1000),
    }),
    write: true,
    scope: 'catalog',
    types: SELLERS,
    call: (a) => ({
      method: 'PUT',
      path: '/market/store-groups/by-name',
      body: { name: a.name, storeIds: a.store_ids },
    }),
  }),
  tool({
    name: 'receive_stock',
    title: 'Receive stock',
    description: 'Adds goods into stock, each line with a quantity and an optional expiry date.',
    input: z.object({
      lines: z
        .array(
          z.object({
            product_id: id('product'),
            quantity: z.number().int().min(1),
            expires_on: date.optional(),
          }),
        )
        .min(1)
        .max(100),
      note: z.string().max(500).optional(),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/stock/receive',
      body: {
        note: a.note,
        lines: a.lines.map((l) => ({
          productId: l.product_id,
          quantity: l.quantity,
          expiresOn: l.expires_on,
        })),
      },
    }),
  }),
  tool({
    name: 'count_stock',
    title: 'Set stock to a counted amount',
    description:
      'Sets stock on hand to the counted number (an absolute count, not an addition and not a delivery). Use this when someone says how many are on the shelf ("we have N" or a shelf count). An admin’s count applies at once; an employee’s count waits for an admin. receive_stock is only for goods that arrived. Leave expires_on out to set the whole amount on hand at the location: a lower count is taken from the soonest-expiring lot first (lots with no date last) and no lot goes below 0; a higher count adds the extra to the lot with no expiry date. Optional expires_on (YYYY-MM-DD, or null for no expiry date) means the counted number is the whole amount on the shelf, all with that expiry: the total becomes the counted number on that lot and every other lot goes to 0 (decided 2026-12-20). Logging a count clears Needs count.',
    input: z.object({
      lines: z
        .array(
          z.object({
            product_id: id('product'),
            counted: z.number().int().min(0).max(1_000_000),
            expires_on: date
              .nullable()
              .optional()
              .describe(
                'YYYY-MM-DD: the whole counted amount has this expiry, and other lots go to 0. Null: the whole amount has no expiry date. Leave it out to set the whole amount on hand and keep the existing dates (soonest expiry first when the count is lower).',
              ),
          }),
        )
        .min(1)
        .max(500),
      note: z.string().max(200).optional().describe('Where it was counted, e.g. aisle 3.'),
      location_id: id('location').optional(),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/stock/count',
      body: {
        ...(a.note ? { note: a.note } : {}),
        ...(a.location_id ? { locationId: a.location_id } : {}),
        lines: a.lines.map((l) => ({
          productId: l.product_id,
          counted: l.counted,
          ...(l.expires_on !== undefined ? { expiresOn: l.expires_on } : {}),
        })),
      },
    }),
  }),
  tool({
    name: 'record_stock_out',
    title: 'Record sales or a write-off (also for earlier days)',
    description: [
      'Takes goods out of stock as sales or a write-off. With no lot_id, the soonest expiry is taken first and lots with no expiry date last. A lot_id takes that batch only.',
      'Name each product by product_id, barcode (box and scale-label barcodes work) or product_code, whatever the POS export has.',
      'For sales from the POS (history or each night): give sold_at for the day or time they happened, unit_price as charged, and an import_key unique to that batch (e.g. "pos-2026-12-01"); sending the same import_key again records nothing, so a retry never counts twice.',
      'sold_at is YYYY-MM-DD (day only: counts on that day, not in the by-hour report), "YYYY-MM-DD HH:MM" in Seoul time, or an ISO time; per line it overrides the whole batch, e.g. one line per hour from an hourly POS report.',
      'Back-dating and import keys need an admin connection. Stock always moves now; only the sale time is earlier. Up to 1000 lines per call.',
    ].join(' '),
    input: z.object({
      kind: z.enum(['sale', 'waste']).describe('sale, or waste for a write-off.'),
      reason: z.string().max(300).optional().describe('Needed for a write-off; a note otherwise.'),
      sold_at: z
        .string()
        .max(40)
        .optional()
        .describe('When these sales happened: YYYY-MM-DD, "YYYY-MM-DD HH:MM" (Seoul) or ISO.'),
      import_key: z
        .string()
        .max(120)
        .optional()
        .describe('A key for this batch; the same key again records nothing.'),
      lines: z
        .array(
          z.object({
            product_id: id('product').optional(),
            barcode: z.string().max(64).optional().describe('Instead of product_id.'),
            product_code: z.string().max(64).optional().describe('Instead of product_id.'),
            quantity: z
              .number()
              .int()
              .min(1)
              .describe('Units sold (a box barcode counts its units).'),
            unit_price: z
              .number()
              .int()
              .min(0)
              .optional()
              .describe('Price charged for one unit in won (from the POS); else the shelf price.'),
            sold_at: z.string().max(40).optional().describe('This line’s own time, if different.'),
            lot_id: id('lot')
              .optional()
              .describe(
                'Take this lot only (a write-off of one batch). Leave out to take the soonest expiry first, undated lots last.',
              ),
          }),
        )
        .min(1)
        .max(1000),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/stock/out',
      body: {
        kind: a.kind,
        reason: a.reason,
        soldAt: a.sold_at,
        importKey: a.import_key,
        lines: a.lines.map((l) => ({
          productId: l.product_id,
          barcode: l.barcode,
          productCode: l.product_code,
          quantity: l.quantity,
          unitPrice: l.unit_price,
          soldAt: l.sold_at,
          lotId: l.lot_id,
        })),
      },
    }),
  }),
  tool({
    name: 'check_pos_sales',
    title: 'Check a POS sales file before recording it',
    description:
      'Reads only. Give the items in a kiosk or POS sales file (barcode, code or name, as the file has them) and its days. For each item, in the same order: the product it is and how many units one barcode counts, or why not (unknown, several). For each day: parts (how many imports it has under keys "pos-YYYY-MM-DD", then "-2", "-3"), the product_ids already in them, other_units recorded in another way, so perhaps the same sales (ask before adding to them), and app_units sold in the client app, which the POS never saw. Then record with record_stock_out, leaving out products a day already has, with import_key "pos-YYYY-MM-DD", or "pos-YYYY-MM-DD-N" with N = parts + 1. Leave today out until it is over. Admin only.',
    input: z.object({
      items: z
        .array(
          z.object({
            barcode: z.string().max(64).optional(),
            code: z.string().max(64).optional(),
            name: z.string().max(200).optional(),
          }),
        )
        .max(2000),
      days: z.array(date).max(400),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/sales/pos-check',
      body: { items: a.items, days: a.days },
    }),
  }),
  tool({
    name: 'list_sale_entries',
    title: 'List recorded sales by entry',
    description:
      'Sales and write-offs one entry at a time (one recording or one import), with products, units, when it was recorded and the day it counts as sold. Use recorded_on to find what was recorded on a day (e.g. history that landed on today by mistake), or sold_on for what counts on a day. Each entry has an entry_id to use with move_sales_to_date.',
    input: z.object({
      recorded_on: date.optional().describe('The day it was recorded (default today).'),
      sold_on: date.optional().describe('Or: the day it counts as sold.'),
    }),
    write: false,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'GET',
      path: '/market/sales/entries',
      query: { recordedOn: a.recorded_on, soldOn: a.sold_on },
    }),
  }),
  tool({
    name: 'move_sales_to_date',
    title: 'Move sales to the day they happened',
    description:
      'Moves whole entries (entry_ids from list_sale_entries) or single movements to the day or time they really happened. Stock does not change and nothing is deleted; the old times are kept in the audit log. Admin only. Purchases made in the client app cannot be moved.',
    input: z.object({
      entry_ids: z.array(z.string().max(120)).max(100).optional(),
      movement_ids: z.array(z.string().uuid()).max(5000).optional(),
      sold_at: z.string().max(40).describe('YYYY-MM-DD, "YYYY-MM-DD HH:MM" (Seoul) or ISO.'),
      reason: z.string().min(1).max(300).describe('Why, for the audit log.'),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/sales/redate',
      body: {
        entryIds: a.entry_ids,
        movementIds: a.movement_ids,
        soldAt: a.sold_at,
        reason: a.reason,
      },
    }),
  }),
  tool({
    name: 'adjust_stock',
    title: 'Correct stock',
    description:
      'Corrects stock by a number up or down (for example -2 after finding 2 fewer than recorded), with a reason. An admin correction; audited.',
    input: z.object({
      product_id: id('product'),
      change: z
        .number()
        .int()
        .refine((n) => n !== 0, 'Not 0.')
        .describe('How many to add (positive) or take away (negative); not 0.'),
      reason: z.string().min(1).max(500),
    }),
    write: true,
    scope: 'inventory',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/stock/adjust',
      body: { productId: a.product_id, quantity: a.change, reason: a.reason },
    }),
  }),
  tool({
    name: 'place_order',
    title: 'Place an order',
    description:
      'A store orders from an approved supplier for a delivery date. Get product ids from supplier_catalog.',
    input: z.object({
      supplier_id: id('supplier organization'),
      delivery_date: date,
      lines: z
        .array(z.object({ product_id: id('product'), quantity: z.number().int().min(1) }))
        .min(1)
        .max(200),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: '/orders',
      body: {
        providerId: a.supplier_id,
        deliveryDate: a.delivery_date,
        lines: a.lines.map((l) => ({ productId: l.product_id, quantity: l.quantity })),
      },
    }),
  }),
  tool({
    name: 'list_standing_orders',
    title: 'Standing orders (store)',
    description:
      'Each distributor this store buys from, with its delivery weekdays and the store’s standing order: on or off, the delivery weekdays it repeats on, and its lines. A standing order becomes a saved order to confirm before each matching delivery day; it is never placed on its own.',
    input: z.object({}),
    write: false,
    scope: 'orders',
    types: STORES,
    call: () => ({ method: 'GET', path: '/standing-orders' }),
  }),
  tool({
    name: 'set_standing_order',
    title: 'Set a standing order (store)',
    description:
      'Saves the store’s repeating order from one distributor: the delivery weekdays (0 = Sunday, only days the distributor delivers) and the products with quantities. Read list_standing_orders first and pass the version shown there (0 when there is none). enabled false keeps it but stops it.',
    input: z.object({
      supplier_id: id('distributor organization'),
      version: z
        .number()
        .int()
        .min(0)
        .describe('The version from list_standing_orders (0 if none).'),
      enabled: z.boolean(),
      weekdays: z.array(z.number().int().min(0).max(6)).max(7),
      lines: z
        .array(z.object({ product_id: id('product'), quantity: z.number().int().min(1) }))
        .max(300),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'PUT',
      path: `/standing-orders/${a.supplier_id}`,
      body: {
        ifMatch: a.version,
        enabled: a.enabled,
        weekdays: a.weekdays,
        lines: a.lines.map((l) => ({ productId: l.product_id, quantity: l.quantity })),
      },
    }),
  }),
  tool({
    name: 'request_order_change',
    title: 'Ask to change an order',
    description:
      'A store asks its supplier to change an order: give every line as it should be (leave a product out to remove it). The supplier accepts or rejects each line.',
    input: z.object({
      order_id: id('order'),
      lines: z
        .array(z.object({ product_id: id('product'), quantity: z.number().int().min(1) }))
        .max(200),
      note: z.string().max(500).optional(),
    }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({
      method: 'POST',
      path: `/orders/${a.order_id}/change-requests`,
      body: {
        lines: a.lines.map((l) => ({ productId: l.product_id, quantity: l.quantity })),
        note: a.note,
      },
    }),
  }),
  tool({
    name: 'set_order_lines',
    title: 'Correct an order (seller)',
    description:
      "A seller corrects a store's order, for example when short of stock. Read the order first and pass its `version`.",
    input: z.object({
      order_id: id('order'),
      version,
      lines: z
        .array(z.object({ product_id: id('product'), quantity: z.number().int().min(1) }))
        .min(1)
        .max(200),
    }),
    write: true,
    scope: 'orders',
    types: SELLERS,
    call: (a) => ({
      method: 'PUT',
      path: `/orders/${a.order_id}/lines`,
      ifMatch: a.version,
      body: { lines: a.lines.map((l) => ({ productId: l.product_id, quantity: l.quantity })) },
    }),
  }),
  tool({
    name: 'confirm_order',
    title: 'Confirm an order (seller)',
    description: 'A seller confirms a store’s order, with an optional note the store sees.',
    input: z.object({ order_id: id('order'), note: z.string().max(500).optional() }),
    write: true,
    scope: 'orders',
    types: SELLERS,
    call: (a) => ({
      method: 'POST',
      path: `/orders/${a.order_id}/confirm`,
      body: a.note ? { note: a.note } : {},
    }),
  }),
  tool({
    name: 'process_order',
    title: 'Start processing an order (distributor)',
    description:
      'Moves a store’s new order to Open orders (being processed). Safe to repeat: the first time counts.',
    input: z.object({ order_id: id('order') }),
    write: true,
    scope: 'orders',
    types: ['distributor'],
    call: (a) => ({ method: 'POST', path: `/orders/${a.order_id}/process` }),
  }),
  tool({
    name: 'set_order_handling',
    title: 'Set expected time, driver and loader (distributor)',
    description:
      'Sets an order’s expected delivery time (HH:MM, null clears it) and its driver and loader (user ids of active members, null clears). Read the order first and pass its version.',
    input: z.object({
      order_id: id('order'),
      version: z.number().int().min(1),
      expected_time: z
        .string()
        .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
        .nullable()
        .optional(),
      driver_id: z.uuid().nullable().optional(),
      loader_id: z.uuid().nullable().optional(),
    }),
    write: true,
    scope: 'orders',
    types: ['distributor'],
    call: (a) => ({
      method: 'PATCH',
      path: `/orders/${a.order_id}/handling`,
      body: {
        ifMatch: a.version,
        ...(a.expected_time !== undefined ? { expectedTime: a.expected_time } : {}),
        ...(a.driver_id !== undefined ? { driverId: a.driver_id } : {}),
        ...(a.loader_id !== undefined ? { loaderId: a.loader_id } : {}),
      },
    }),
  }),
  tool({
    name: 'order_pick_list',
    title: 'Pick list for an order (distributor)',
    description:
      'Product codes, unit barcodes and amounts (in units) to pick for one order, with boxes and loose units.',
    input: z.object({ order_id: id('order') }),
    write: false,
    scope: 'orders',
    types: ['distributor'],
    call: (a) => ({ method: 'GET', path: `/orders/${a.order_id}/pick-list` }),
  }),
  tool({
    name: 'confirm_delivery',
    title: 'Approve a delivery (store)',
    description: 'A store approves a completed delivery it received.',
    input: z.object({ delivery_id: id('delivery') }),
    write: true,
    scope: 'orders',
    types: STORES,
    call: (a) => ({ method: 'POST', path: `/deliveries/${a.delivery_id}/confirm` }),
  }),
  tool({
    name: 'record_expense',
    title: 'Record an expense',
    description: 'Records a one-off expense in won.',
    input: z.object({
      spent_on: date,
      category: z.string().min(1).max(60),
      amount: z.number().int().min(1).describe('Amount in won.'),
      description: z.string().max(500).optional(),
      paid_to: z.string().max(200).optional(),
    }),
    write: true,
    scope: 'expenses',
    types: MARKET,
    call: (a) => ({
      method: 'POST',
      path: '/market/expenses',
      body: {
        spentOn: a.spent_on,
        category: a.category,
        amount: a.amount,
        description: a.description,
        paidTo: a.paid_to,
      },
    }),
  }),
];

/** The tools a connection sees: its access level, its areas and its organization type. */
export function visibleTools(
  access: 'read' | 'write',
  scopes: readonly string[],
  type: OrgType,
): Tool[] {
  return TOOLS.filter(
    (t) =>
      (!t.write || access === 'write') &&
      (!t.scope || !scopes.length || scopes.includes(t.scope)) &&
      (!t.types || t.types.includes(type)),
  );
}

/** MCP's description of a tool (JSON Schema for its input, and hints for the AI). */
export function describeTool(t: Tool) {
  const schema = z.toJSONSchema(t.input, { target: 'draft-7' }) as Record<string, unknown>;
  delete schema.$schema;
  return {
    name: t.name,
    title: t.title,
    description: t.description,
    inputSchema: { type: 'object', properties: {}, ...schema },
    annotations: {
      title: t.title,
      readOnlyHint: !t.write,
      destructiveHint: false,
      idempotentHint: !t.write,
      openWorldHint: false,
    },
  };
}
