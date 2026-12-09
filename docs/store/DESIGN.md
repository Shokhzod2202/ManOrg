# Design: stores and distributors platform (store.haydar.store)

Status: approved by the product owner on 2026-12-04 ("Go", then "Finish all phases"). M0 to M5 are built (see [README.md](README.md)); the handheld POS (M6) and sales analytics (M7) wait for the POS spec. Decisions are recorded in [DECISIONS.md](DECISIONS.md).
Based on: the Bakery repo (`Shokhzod2202/ManOrg`, branch `claude/artifact-session-ac7k5h`, commit 5175d2b), `docs/SPEC.md`, `docs/F-001.md`, `apps/api/prisma/schema.prisma`.

## 1. The idea in one paragraph

One platform, one database, one account per person. Three kinds of organization: **Producer** (today's bakery, `provider`), **Store** (today's `contractor`) and the new **Distributor**. Producers and distributors sell; stores buy. The Bakery app stays as it is for producers. A new app, with its own landing page and sign-up, targets stores and distributors. Both apps talk to the same API, so an order a store places with a bakery and an order it places with a distributor are the same kind of record, and one person can run several organizations of any type from one login.

## 2. What we already have and will reuse

| Need                       | Already in the Bakery app                                                                                               | Plan                                                                                              |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| One account, several orgs  | `User`, `Membership` (decided 2026-11-24: a person may belong to several orgs; switcher exists)                         | Reuse as is                                                                                       |
| Org types                  | `Organization.type` = `provider` \| `contractor`                                                                        | Add enum value `distributor` (additive). Keep `contractor` in the database and show it as "Store" |
| Supplier to buyer link     | `ContractorLink` (supplier org, buyer org, pending/approved)                                                            | Reuse for distributor to store; add a nullable `price_tier_id`                                    |
| Products and price history | `Product`, `ProductType`, `ProductPrice`                                                                                | Reuse, with new nullable columns (section 5)                                                      |
| Orders and deliveries      | `Order`/`OrderLine`, `OrderChangeRequest`, `Delivery`/`DeliveryLine` (ordered vs delivered, price frozen at completion) | Reuse unchanged for store to distributor orders                                                   |
| Payments and balances      | F-001: `Payment`, `PaymentAllocation`, `SettlementPeriod`, `BalanceAdjustment`                                          | Reuse unchanged                                                                                   |
| Staff                      | Shifts, punch cards, tasks with camera photos, teams, hourly rates, salary advances                                     | Reuse unchanged; these are already org-scoped                                                     |
| AI tokens                  | `AgentKey` (per org, hashed token, `read`/`write`, revocable)                                                           | Reuse; add scopes (section 8)                                                                     |
| Audit                      | `audit_log` with actor `user`/`bot`                                                                                     | Reuse for every manual edit                                                                       |

All database changes are **additive only** (new enum values, new tables, new nullable columns or columns with defaults). Nothing is renamed, dropped or retyped, per rule 10.

## 3. Where the code lives

The new app is kept in its own folders so the Bakery code is not cluttered:

```
apps/
  api/                      shared NestJS API (existing)
    src/market/             NEW: all store/distributor modules
      catalog/  price-tiers/  inventory/  expiry-alerts/
      manuals/  expenses/  pos/ (placeholder)  directory/
    src/platform-admin/     NEW: system admin endpoints
  web/                      Bakery web app (unchanged)
  mobile/                   Bakery mobile app (unchanged)
  market-web/               NEW: store.haydar.store landing, sign-up, store + distributor web
  market-mobile/            NEW: Expo app for stores and distributors (barcode camera, handheld POS later)
  admin-web/                NEW: system admin console (you only)
packages/
  contracts/                shared OpenAPI + types (store endpoints under /market/*)
  ui/                       shared components (reuse the recipe step editor for manuals)
```

Why one API and one database rather than a separate backend: orders, deliveries, payments, RLS isolation, auth and audit already exist and are tested. A second backend on the same database would mean two migration histories fighting over one schema. Keeping the new API code under `src/market/` gives the separation you asked for without duplicating the core.

## 4. Accounts, landing and sign-up

- `market-web` landing at store.haydar.store speaks to stores and distributors only.
- Sign-up asks one question: "I run a store" or "I'm a distributor", then creates the user and the organization (creator becomes owner/admin), same as the Bakery flow.
- Same `users` table: someone with a Bakery login signs in with the same email and sees all their organizations in one switcher, each labelled Producer, Store or Distributor.
- The navigation changes with the selected organization's type. Store and distributor screens live in the new app. Producer organizations appear in the switcher and open the Bakery app for now; their screens move into the new app later (decided 2026-12-04, Q1).

## 5. Distributor: products, pricing tiers, catalog

### Product fields (added to `products`, all nullable or with defaults)

| Field        | Column                                                                                            | Notes                                                  |
| ------------ | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Name         | existing `name`                                                                                   |                                                        |
| Product code | `product_code` text                                                                               | unique per org when set                                |
| Barcode(s)   | new table `product_barcodes` (org, product, barcode, units_per_scan)                              | a product can have a unit barcode and a box barcode    |
| Pack size    | `pack_quantity` decimal + `pack_unit` (reuse `PackUnit` enum: g, kg, pc, L, mL)                   | e.g. 12 pc, 1 kg                                       |
| Halal        | `halal_status` enum `halal` \| `not_halal` \| `unknown`, default `unknown`                        | plus optional `halal_cert_no`, `halal_cert_expires_on` |
| Available    | existing `available`                                                                              | shown in catalog, can be ordered                       |
| Hidden       | `hidden` boolean default false                                                                    | not shown in catalog at all                            |
| Anchor price | existing `ProductPrice` history                                                                   | the base price everything else is computed from        |
| Expiry       | `shelf_life_days` int (optional) on the product; real expiry dates live on stock lots (section 6) |                                                        |
| Image        | existing `image_url` gets a default of '' so a distributor product needs no photo                 |                                                        |
| Bakery-only  | `minutes_per_10` gets a default of 0; ignored outside producers                                   |                                                        |

### Pricing tiers

- `price_tiers` (org, name, discount_percent, sort_order). The distributor names them freely, e.g. "Regular 0%", "VIP 10%", "VVIP 20%".
- Each linked store gets a tier: `contractor_links.price_tier_id` (null = anchor price).
- Optional per-product override: `product_tier_prices` (org, product, tier, price, effective_from) for products where a flat percentage is wrong.
- Price a store sees = override if present, else anchor × (1 − tier discount), rounded to whole won.
- The unit price is copied onto the order line when ordered and frozen on the delivery line at completion, exactly as F-001 does now. Changing a tier never rewrites past orders.

### Catalog and discovery

- A linked store sees the distributor's catalog: non-hidden products, its own tier price, availability, halal badge, pack size.
- Distributor directory: distributors that opt in (`organizations.settings.directoryListed`) appear in a searchable list. A store taps "Request to order" → a pending `ContractorLink` → the distributor approves and picks a tier.

## 6. Inventory (stores and distributors)

New tables, all with `organization_id` and RLS:

| Table                                | Purpose                                                                                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `stock_locations`                    | Warehouse, shop floor, van. One default per org is created automatically                                                                                                        |
| `stock_lots`                         | Product + location + expiry date + lot code + quantity on hand (cached)                                                                                                         |
| `stock_movements`                    | Append-only ledger: `receive`, `sale`, `delivery_out`, `adjust`, `waste`, `transfer`, `count`. Signed quantity, server time, actor, and a reference (delivery, order, POS sale) |
| `stock_counts` / `stock_count_lines` | Periodic counting sessions; differences become `count` movements                                                                                                                |

Rules:

- Stock on hand is the sum of movements; lots cache it for speed. Movements are never edited; corrections are new movements, and every manual adjustment writes `audit_log`.
- Distributor: completing a delivery writes `delivery_out` movements (oldest expiry first by default).
- Store: when a delivery is completed, the store taps "Receive", optionally scans each item and enters expiry dates, and `receive` movements are created from the actual delivered quantities.
- A store's items are its own products (a store also sells things it buys elsewhere). When receiving from a distributor, the line is matched to the store's product by barcode; first time, the store confirms the match once and it is remembered (`supplier_product_map`).

Expiry notifications:

- Daily BullMQ job per org at 08:00 org time. Alerts for lots expiring within the org's thresholds (default 7, 3 and 1 days, editable), plus "expired, still in stock".
- Sent to org admins and staff with inventory access, through the existing notifications (push, Telegram).

Barcode scanning:

- Mobile: Expo camera barcode scanning (EAN-13, EAN-8, UPC, Code 128, QR).
- Web: the browser's BarcodeDetector where available, with a library fallback.
- Scan opens the product (or offers to create it) for receive, count, adjust or (later) sell.

## 7. Store features

1. **Everything a contractor does today**: link to producers, place orders, see deliveries, payments and balances.
2. **Inventory**: section 6.
3. **Ordering from distributors**: same order flow, using catalog and tier price. Order cut-off and delivery day are per supplier link. "Next order" rules (TOD-1 to TOD-7) apply unchanged.
4. **Staff**: shifts, punch cards, tasks, operation manuals, enabled for store orgs.
5. **Sales reports, diagnostics, statistics, forecast**: built on sales movements. Until the POS exists there is little sales data, so this comes after POS. First forecast is simple: average sales by weekday over recent weeks, adjusted for trend, suggesting reorder quantities from stock on hand and lead time. Smarter models later.
6. **Handheld POS (self-checkout by customers)**: future phase, see section 7a. Not built now, but the data model below leaves room for it.
7. **AI token**: section 8.

## 7a. Handheld POS: customer self-checkout (future phase, M6)

> **Superseded 2026-12-09:** the owner's POS spec is written up in [docs/client/MANUAL.md](../client/MANUAL.md) (client accounts, Handheld Checkout, the purchase QR code). The outline below is kept for history.

Your description (4 Dec): store customers create an account and link to a store automatically, by scanning the store's QR code or opening its link. In the store they scan products with their own phone camera, pay with pre-bought coupons or by bank transfer, and when the purchase completes the app shows a QR confirmation that the store's camera system verifies at the exit.

Flow:

1. **Join**: the customer opens the store's link or scans its QR code (`store_join_codes`: org, code, active). Signing up creates a normal `User` and a `store_customers` row (org, user, status, joined_at, source `qr`/`link`). A customer is **not** a `Membership`, so they never see staff screens or store data, only their own cart, receipts and balance.
2. **Shop**: scanning a barcode looks up the store's product through `product_barcodes` and shows the shelf price and halal badge. The cart lives on the server (`pos_carts`, `pos_cart_lines`), so prices and stock come from the server, never from the phone.
3. **Pay**:
   - **Coupons**: the customer buys prepaid coupons or credit beforehand (`coupon_products` define what a store sells, `customer_wallets` hold the balance, `wallet_entries` is an append-only ledger of top-ups, spends and refunds). Paying deducts from the wallet in one transaction with the sale.
   - **Bank transfer**: the sale waits in `pending_payment` until the transfer is confirmed, either by store staff or later by a bank or payment-provider callback. The provider is to be chosen.
   - Store-issued discount coupons (codes, percent or amount off) go in `coupons` + `coupon_redemptions`.
4. **Complete**: `pos_sales` (org, customer, status `open`→`pending_payment`→`paid`→`verified`/`flagged`, totals, server times) + `pos_sale_lines` (product, quantity, unit price frozen) + `pos_payments`. A paid sale writes `sale` stock movements, which also feed sales reports and the forecast.
5. **Exit check**: the app shows a QR code from `pos_exit_passes` (sale, one-time token stored hashed, expires within minutes, used_at). The store's camera system calls a verify endpoint with its own scoped device key (an `agent_keys` scope such as `pos:verify`). The endpoint answers only valid/invalid plus the item count, and marks the pass used, so a screenshot can't be reused.

Things to settle when you write the POS spec:

- Anti-theft: random staff spot checks, weight checks, or trust plus camera.
- Can coupons be refunded, do they expire, and can one wallet be used in several stores of the same owner?
- Which bank-transfer method and provider.
- Receipts and tax invoices for customers.
- Privacy: customers are a new group of personal data (purchase history), so the privacy notice and consent must cover them.

Why the model is ready now: `User` is already a global person, products will have barcodes, and stock movements already have a `sale` type with a reference field. None of the POS tables change anything built earlier; they are new tables added in M6.

## 8. Distributor features

1. Inventory: section 6.
2. Products and pricing tiers: section 5.
3. Catalog: section 5.
4. Order management: all Bakery order and delivery functions, minus cooking (recipes, output, ingredients-in-products).
   - **Operation manuals** (Bakery "recipes"): new table `operation_manuals` with the same step/rule/media structure as `recipes` but no product link and no batch fields, e.g. "Opening the warehouse", "Loading the van". Reuses the recipe step editor UI. A new table is cleaner than loosening `recipes.product_id`, which the Bakery app relies on.
   - **Expenses** (Bakery "ingredients"): see question Q4.
5. Staff: same as stores.
6. AI token: below.

## 9. AI bot connection tokens

- Reuse `agent_keys`. Add `scopes` (JSON list, e.g. `inventory:read`, `orders:write`, `catalog:write`) and `expires_at`. Existing `access` stays for old keys.
- Created by org admins in Settings → AI connections; shown once, stored hashed, revocable, last-used shown.
- The person's own AI calls the same REST API (OpenAPI published) with `Authorization: Bearer <key>`. Later we can also offer an MCP endpoint so tools like Claude or ChatGPT connect directly.
- Same permission checks as a person. No delete operations through keys (rule 7). Every write is audited with actor `bot` and the key's name. Rate-limited per key.

## 10. System admin (you)

- New table `platform_admins` (user_id, role `owner` \| `support`, created_at). Not an org membership, so it never shows up inside customer orgs.
- Separate `admin-web` console, sign-in with your normal account plus mandatory two-factor.
- What you can see: every organization (type, address, contacts, owner, members and roles, links between orgs, subscription), every account (orgs, sign-in methods, last sign-in, devices), usage and errors.
- What you can do: change subscription plan/status/trial, suspend or reactivate an org, fix account problems (resend verification, reset sign-in, merge a duplicate Telegram account, transfer ownership), view an org "as support" in read-only mode.
- How RLS allows it: a separate database role for platform admin with read policies; every request records who looked at which org and why in `platform_access_log`. Writes go through named support actions that also write `audit_log` in the customer org, so the org can see that support changed something.
- Subscriptions: `plans`, `subscriptions` (org, plan, status, trial_ends_at, current_period_end). Payment provider to be chosen later.
- Never visible even to you: passwords (hashed), AI keys (hashed).

### Announcements and ads (Q3, decided 2026-12-04)

You can send notices and advertisements to users and manage them from the admin console.

- `platform_announcements`: title, body, optional image and link, kind `notice` (service news, maintenance) or `ad` (promotion), audience (everyone, or filtered by org type such as stores only or distributors only, by role such as owners/admins, or by specific orgs), channels (in-app banner, in-app inbox, push, Telegram), start and end time, status `draft` → `scheduled` → `live` → `ended`/`withdrawn`.
- `announcement_receipts`: per user delivered, seen, clicked and dismissed, so you get reach and click counts per announcement.
- Users manage it in Settings → Notifications: service notices are always on; ads are opt-in, stored in `user_marketing_consents` (user, channel, consented_at, withdrawn_at).
- Sending is a BullMQ job in batches, at the time you schedule it, through the existing notification and push code. Every create, edit, send and withdraw is logged.
- Korean rules for advertising messages (confirm with the advisor): ads need prior opt-in consent, must be labelled as ads ("(광고)"), need an easy opt-out, and ads sent between 21:00 and 08:00 need separate consent. So by default ads only go to people who opted in, only by daytime, and always carry the label. Service notices are not ads and don't need this.
- Later: stores and distributors may want to send promotions to their own customers or linked stores. The same tables can take an `organization_id` for that, but it's not planned now.

### Data collection for improvement and troubleshooting: privacy notes

"See everything" is technically easy; the risk is legal and trust. Recommended guardrails (not legal advice; confirm with a Korean privacy advisor, as `SPEC.md` section 12 already says):

- State it in the Terms and Privacy Policy at sign-up: the platform operator can access organization data to run the service and fix problems.
- Separate **optional** consent per organization for "help improve the product" analytics (screens used, errors, timings). Off unless the owner turns it on, or on with a clear opt-out, depending on the advisor's answer.
- Analytics events are pseudonymous and exclude names, phone numbers, task photos and free text.
- Support access is logged and visible to the org owner ("Support viewed your organization on 4 Dec"). Employees' personal data (hours, photos) belongs to the org; the platform processes it on the org's behalf.
- Keep retention limits (logs 90 days, analytics 13 months) and the existing anonymization on account deletion.

## 11. Build order

| Step                              | What                                                                                                                                                                                                       | Notes                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| M0 Foundations                    | Add `distributor` org type; scaffold `market-web`, `market-mobile`, `admin-web`; landing and sign-up; org switcher shows all types; `platform_admins` with read-only org and account lists plus access log | Smallest useful slice; nothing breaks for the bakery |
| M1 Distributor catalog            | Product fields, barcodes, pricing tiers, catalog, directory, link requests with tier                                                                                                                       |                                                      |
| M2 Store orders from distributors | Reuse orders/deliveries with tier prices; F-001 payments                                                                                                                                                   | Stores can now trade with distributors               |
| M3 Inventory                      | Locations, lots, movements, receiving, delivery_out, counts, expiry alerts, barcode scan                                                                                                                   | Biggest new piece                                    |
| M4 Staff and manuals              | Turn on shifts, punches, tasks for new types; operation manuals; expenses                                                                                                                                  | Mostly reuse                                         |
| M5 AI tokens and admin tools      | Key scopes and expiry, API docs; subscriptions, support actions, consent settings; announcements and ads                                                                                                   |                                                      |
| M6 Handheld POS                   | Customer accounts linked by QR or link, phone scanning, coupon wallet, bank transfer, exit QR verification (section 7a)                                                                                    | After you confirm the open points in 7a              |
| M7 Sales analytics and forecast   | Needs POS sales data                                                                                                                                                                                       |                                                      |

Each step: own branch, tests including cross-org RLS tests for every new table, OpenAPI updated, additive migrations only.

## 12. Open questions (defaults I'd use)

| #   | Question                                                                                                                                                                                      | Default                                                                                                                                                 |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Where does a producer org (bakery) open in the new app?                                                                                                                                       | **Decided 2026-12-04:** the switcher lists it and opens the Bakery app for now; bakery screens move into the new app after stores and distributors work |
| Q2  | Can a distributor also buy from a producer (bakery sells to distributor), and can a store buy from both producers and distributors?                                                           | Yes to both; any seller type can link to any buyer type                                                                                                 |
| Q3  | "adds towards in system"                                                                                                                                                                      | **Decided 2026-12-04:** system admin sends and manages ads and notifications to all users; see section 10 "Announcements and ads"                       |
| Q4  | "Ingredients → Expenses": do you mean recurring supplies the distributor buys (packaging, fuel), like Bakery ingredient ordering, or all business expenses including one-off costs like rent? | Reuse ingredient ordering as "Expenses" for recurring supplies, and add one-off expense entries in M4                                                   |
| Q5  | Tier discount: one percentage for all products, or per-product prices too?                                                                                                                    | Percentage by default, per-product override allowed                                                                                                     |
| Q6  | Currency and country: stores in Korea in won, like the bakery?                                                                                                                                | Won, whole numbers, Asia/Seoul                                                                                                                          |
| Q7  | Should store staff use the app beyond admins? (Bakery open question 10 limited contractors to admins.)                                                                                        | Yes: stores and distributors have admins and employees                                                                                                  |
| Q8  | Subscriptions: plans, prices, free trial, payment provider?                                                                                                                                   | Free during beta; plan table ready, provider later                                                                                                      |
