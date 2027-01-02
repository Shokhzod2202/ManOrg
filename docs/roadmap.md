# Roadmap: future features and ideas

Decided 2026-12-16 (owner): every future feature and idea the owner has discussed is recorded
here, so any agent can read it, understand the problem it solves and build it when asked. This
page is a record, not a plan of work.

**For agents**

- Do not build anything on this page unless the owner asks for it. When he does, move it into
  `docs/SPEC.md` or a decision file first, as usual.
- When you discuss or think of a new feature, add it under the right heading with the same shape:
  the problem, the idea, status, and where related code already lives.
- Status is one of **idea** (talked about, nothing decided), **open question** (options
  recorded, owner has not chosen), **partly built** (something related exists; say what) or
  **decided** (owner chose it; link the decision file).
- Anything that touches the buttons in [`critical-flows.md`](critical-flows.md) follows that
  page's rules.

## Reliability (first)

- **Test critical buttons on a cheap phone before every update.** Problem: one hidden or stuck
  button (like Place order under the tab bar, #82) makes a distributor stop trusting the system.
  Idea: a 360x640 and Russian run of the tier 1 checks, and a full order-loop browser test. Status:
  **partly built**: one order now runs from the store to the distributor and back at 360x640 in all
  four languages before every update (`apps/market-web/e2e/order-loop.pw.ts`); tier 2 is next. See
  [`critical-flows.md`](critical-flows.md) and its Ideas.
- **Move hosting off the Bakery PC.** Problem: the live app ran on one shop PC (with the
  Shop PC as standby), so a power cut or Windows update can take every organization down. Idea:
  managed hosting with backups and an hourly health check that places and cancels a test order.
  Status: **partly built**: a daily backup that is proved by restoring it
  ([decision](decisions/2026-12-30-db-backup.md)) is ready to turn on, and the hourly check is
  ready and waits for its test account ([decision](decisions/2026-12-30-health-check.md)).
  The owner moved the hosting to Oracle Cloud (2027-01-01).

## The network

- **One app for every distributor.** Problem: a store buying from 7 to 15 distributors needs that
  many chats or systems, and orders get lost in Telegram groups. Idea: distributors join first and
  bring their stores; every store orders from all its suppliers in one app. Each distributor's
  data and customers stay its own (see the isolation rules in `CLAUDE.md`). Status: **partly
  built** (catalogs, join links, ordering, own suppliers).

## Premium for stores

- **Expiry and waste alerts with markdown suggestions.** Problem: stock expires on the shelf and
  is thrown away. Idea: warn before expiry and suggest a price cut to sell it in time. Status:
  **partly built** (near-expiry list and a suggested price cut per batch:
  [`decisions/2026-12-30-price-cut-near-expiry.md`](decisions/2026-12-30-price-cut-near-expiry.md));
  learning from how past cuts sold is an idea.
- **Auto reorder with low-stock alerts.** Problem: shops notice empty shelves too late. Idea:
  alert on low stock and prepare the next order from sales speed. Status: **built,
  base version** ([decision](decisions/2026-12-30-low-stock-orders.md)): a notice when items start to
  run out, and the next orders prepared by supplier for a person to check.
- **Price comparison across suppliers.** Problem: the same product costs differently at each
  distributor. Idea: show the store each supplier's price side by side when ordering. Status:
  **built, base version** ([decision](decisions/2027-01-01-compare-supplier-prices.md)): a store
  sees only its own suppliers' prices for it, and no supplier sees another's. Next: the same line in
  the phone app.
- **Profit reports.** Problem: owners don't know which products make money. Idea: sales, margin
  per product, slow sellers, including kiosk and POS data. Status: **partly built** (sales
  reports; margin per product and slow sellers,
  [decision](decisions/2026-12-30-margin-and-slow-sellers.md)); kiosk sales come in as a file
  (next item).
- **Kiosk data without an API.** Problem: shops using cloud kiosk providers can't get their own
  sales data out. Idea: a safe way to import it. Status: **partly built** (the sales file from the
  back office, checked day by day:
  [`decisions/2026-12-30-pos-sales-file.md`](decisions/2026-12-30-pos-sales-file.md)); fetching it
  without a person is an idea.
- **Loss prevention.** Problem: theft in staffed and unmanned stores. Idea: camera checks and
  unmanned-store security: free Frigate object detection, quiet alerts to the admin, matching
  visits with POS sales and the POS screen, and a store speaker that confirms bank transfers out
  loud. Status: **partly built** (the evening review list and quiet notes,
  [decision](decisions/2026-12-31-store-guard-base.md); nothing is installed in a store yet);
  step-by-step plan and open questions in
  [`unmanned-store-security-plan.md`](unmanned-store-security-plan.md).
- **Coupons and loyalty.** Status: **partly built** (client coupons and points in HayPay).
- **Store AI for shoppers (a store manager in HayPay).** Problem: shoppers ask staff whether the
  store has an item, where it is and what it costs, and an unmanned store has no one to ask. Idea:
  an assistant in the HayPay client app that acts like the store's manager or sales assistant:
  - says whether the store sells a product, whether it is in stock, its price, and where it is
    (where the shop logs shelf locations; see **Shelf locations** below);
  - takes a request for items the shopper wants the store to bring in later;
  - when an item is out or not sold, suggests one that does the same job;
  - suggests items to buy together, from the store's own sales history;
  - later: reports store problems to the admin and recognizes products by camera.

  Key rule: it answers only from the store's real data (catalog, stock, prices, sales) through
  tools, never from its own guesses; when the data has no answer, it says so. Start with text,
  then voice with the browser's own speech-to-text and text-to-speech (free, no server). For
  demos, a free AI tier (for example Gemini or Groq) is an option, not a choice. Related: the AI
  tools in [`mcp/CONNECT-AI.md`](mcp/CONNECT-AI.md) (stock status, products) and store prices in
  `docs/client/MANUAL.md` (CL-8). Status: **base version built** (text, without an AI service;
  [decision](decisions/2026-12-30-ask-the-store.md)); voice and camera are ideas.

- **Shelf locations (optional, per shop).** Problem: the Store AI can only say where an item is if
  the shop records it, and shops will only record it if it is quick. Idea: a switch each shop
  turns on or off. When on, staff stick shelf labels (A1, A2, ...) on the shelves, scan a shelf
  label, then scan the products on it; a whole shelf takes a minute or two. When off, the Store AI
  still answers from stock whether an item is in the store, just not where, so nobody gets a wrong
  answer. Related: stock places already exist as `StockLocation` (warehouse, shop floor, van) in
  `apps/api/prisma/schema.prisma`; shelves would be finer than that. Status: **built (base version)**, [decision](decisions/2026-12-30-shelf-locations.md). Feeds
  **Store AI for shoppers** above.

## Premium for distributors

- **Payment collection and reminders.** Status: **partly built** (payments, payment requests and
  reminders).
- **Credit limits per store.** Problem: a store keeps ordering while unpaid. Idea: a limit per
  store, with a warning or block when it is reached. Status: **built, base
  version** ([decision](decisions/2026-12-30-credit-limits.md)), with a limit suggested from how
  the store pays ([decision](decisions/2026-12-31-suggested-credit-limit.md)).
- **Sales analytics.** Status: **partly built** (sales reports; per-store and per-product trends,
  [decision](decisions/2026-12-30-distributor-trends.md)).
- **Delivery route planning.** Problem: drivers plan routes by memory. Idea: order the day's
  deliveries on the map. Status: **built (base version)**, [decision](decisions/2026-12-30-delivery-route.md).

## Shoppers (HayPay client app)

- **Points or cashback when paying with HayPay.** Status: **partly built** (points).
- **Pre-order and pickup, then delivery.** Status: **pickup built** (base version,
  [decision](decisions/2026-12-30-preorder-pickup.md)); delivery is an idea.
- **Membership with perks** (free delivery, member prices). Shoppers are the hardest to charge, so
  the client app earns through payments and membership. Status: **base version built** for member
  prices, per store and off until a store turns it on
  ([decision](decisions/2026-12-30-membership.md)). Free delivery waits until HayPay has delivery;
  whether HayPay earns a part of it is open.
- **Halal shops map with deeper statistics behind a paywall.** Status: **partly built** (HayPay
  Stores map, #91; area statistics at `/v2/stats/` in the halal-shops-map repository, free for now).
  A real paywall needs the statistics served by HayPay to people who paid, because that site and its
  files are public: **open question** for the owner. Owner, 2027-01-01: no statistics in HayPay
  for now.
- **Pay later.** Problem: a customer in a hurry takes something without paying (common in an
  unmanned store) and has no easy way to settle it. Idea: a Pay later button so they can pay or
  message the store from outside, for example from the car. Status: **base version built**, off
  until a store turns it on ([decision](decisions/2026-12-30-pay-later.md)). Must sit next to
  checkout without hiding or crowding the normal Pay button.
- **Price-scan protection.** Problem: guests can scan any product and see its price (guest mode,
  #86), so a competitor could collect a whole store's prices. Options, not chosen:
  1. The owner's idea: lock scanning and prices to the area around the shop; outside it,
     scanning does not work.
  2. Counter-view: shelf prices are not secret (anyone can walk in), the real risk is bulk
     scraping, so require sign-in to scan and cap scans per account; a location lock may annoy
     real customers (bad GPS indoors, people checking a price from home).

  Status: **open question**.

## Long term

- Hardware and robotics in the stores. Status: **idea**.
