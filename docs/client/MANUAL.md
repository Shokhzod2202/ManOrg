# Haydar Client and Handheld Checkout: development manual

**Status: approved with the owner's answers of 2026-12-09 (section 12); sign-in by email for now, text codes later.** Written 2026-12-09 from the owner's notes ("Haydar.store/Client", "Handheld Checkout", 4 pages) and the earlier outline in [docs/store/DESIGN.md](../store/DESIGN.md) section 7a, which this manual replaces as the POS spec (store platform milestone M6). It adds to `docs/SPEC.md`; it changes nothing already built.

Items marked _default_ are my proposals where neither the notes nor the answers decide. Record each one relied on in `docs/DECISIONS.md` when it is built.

## 1. What this is

A new kind of account, the **client**: a person who buys from stores (a retail customer, an individual). In the store, the client scans products with their own phone, pays from the phone, and shows a **QR code** as proof that the purchase is paid. Later a camera at the store's exit reads that QR code and lights green; until then store staff check it with the store app.

Two sides, one API:

| Side                  | Who                  | Where                                                     |
| --------------------- | -------------------- | --------------------------------------------------------- |
| **Client app**        | Clients              | `haydar.store/client` (new app, phone first)              |
| **Handheld Checkout** | Store admins + staff | The store app, More → Handheld checkout (`/app/checkout`) |

Everything about selling through clients' phones (the store's "POS") is managed in Handheld Checkout.

## 2. Requirements

IDs: `AUTH-` for client sign-in, `CL-` for the client app, `HC-` for the store's Handheld Checkout, `PASS-` for the purchase QR code.

### 2.0 Client sign-up and sign-in (owner, 2026-12-09)

**Now:** email and password, like the store app, with a **phone number that is required**. **Soon:** the phone number is confirmed by text code (the owner is setting up the SMS provider); the rows marked _later_ are built then.

| ID     | Requirement                                                      | Acceptance criteria                                                                                                                                                                                                                                                          |
| ------ | ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUTH-1 | A client signs up with name, email, password and phone number.   | All four are required. The phone must be a Korean mobile number (010…), stored as +82; one client account per number and per email. The account is a normal user with a client profile.                                                                                      |
| AUTH-2 | A client signs in with email and password.                       | The same sign-in as the store app; a wrong email or password gives one answer for both.                                                                                                                                                                                      |
| AUTH-3 | Forgot password works by email for now.                          | The existing reset link by email. _Later:_ by text code.                                                                                                                                                                                                                     |
| AUTH-4 | The client can change their phone number in Settings.            | Audited (old and new number). _Later:_ needs codes to the old and the new number.                                                                                                                                                                                            |
| AUTH-5 | _Later:_ text codes confirm sign-up, sign-in and password reset. | 6 digits, valid 3 minutes, used once, 5 wrong tries end a code, at most one a minute and 5 an hour per number and per network address, stored only as hashes; the same answer for unknown numbers. A Korean SMS provider with a registered sender number, set on the server. |
| AUTH-6 | _Later:_ security events.                                        | Sign-ins, failed tries, resets and number changes are logged; the client sees recent sign-ins and can sign out all devices.                                                                                                                                                  |

### 2.1 Client accounts and stores (owner notes: Client 1 to 3)

| ID   | Requirement                                                          | Acceptance criteria                                                                                                                                                                 |
| ---- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-1 | A client is a new account type: a person who buys from stores.       | A client signs up with email, password and a required phone number (section 2.0). A client has no membership, so they never see staff screens, stock, other clients or store money. |
| CL-2 | A client connects to a store with a link or QR code the store makes. | Opening the link or scanning the QR code adds the store to the client's list (signing up first if needed). A store can turn a link off; an old link then says so.                   |
| CL-3 | Stores are saved in the client's store list.                         | The Stores tab lists every connected store, newest visit first. The client can leave a store; the store keeps its sales records.                                                    |
| CL-4 | The client picks the store they are shopping in before scanning.     | The Scan tab shows which store it is for; with one store it is chosen already. Scans only find that store's products.                                                               |

### 2.2 Shopping (Client 4, Handheld Checkout 3)

| ID    | Requirement                                                                            | Acceptance criteria                                                                                                                                                                                                                                                                 |
| ----- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-5  | The client scans a product's barcode with the phone camera and taps **Add to basket**. | The scan shows the product's name, picture and price before adding. The basket list at the bottom of the Scan view shows each line's name, quantity and price, and the total.                                                                                                       |
| CL-6  | Scale labels work.                                                                     | A weighed item's label (`2 00007 011900 6`) adds one pack at the printed price, using the same rule as the store app (`apps/api/src/market/scale-barcode.ts`). Each pack is its own line (decided 2026-12-10): it is never merged with another pack and can only be lowered with −. |
| CL-7  | Items without barcodes are added from the **menu**.                                    | Menu items (samsa, pastries, anything without a barcode) show as a grid of picture, name and price above the scanner; tapping one adds it. The store chooses which items are on the menu.                                                                                           |
| CL-8  | Prices come from the server, never from the phone.                                     | The basket lives on the server. Each line's price is the store's price when added (app price first, then a running sale, then the shelf price); the client cannot change it.                                                                                                        |
| CL-9  | An item with no price cannot be added.                                                 | Scanning it says "Ask staff for this item" and adds nothing. A scale label always has a price.                                                                                                                                                                                      |
| CL-10 | The client can change quantities and remove lines before paying.                       | The basket total updates at once. An empty basket cannot be paid.                                                                                                                                                                                                                   |
| CL-11 | The basket is kept if the app is closed.                                               | Reopening the app shows the same basket. _Default:_ a basket untouched for 12 hours is emptied.                                                                                                                                                                                     |

### 2.3 Paying (Client 5 to 7)

| ID    | Requirement                                                                                                                                                                                                             | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CL-12 | **Pay** offers **Pay by bank transfer**, **Pay with coupon**, or both together.                                                                                                                                         | Pay freezes the basket into a purchase with its lines and total. Pay with coupon is offered when the client has any balance usable at this store; if it does not cover the total, the rest is paid by transfer (mixed payment, owner 2026-12-09).                                                                                                                                            |
| CL-13 | Pay by bank transfer shows the store's bank account with a **Copy** button.                                                                                                                                             | Copy puts "Bank name + space + account number" on the clipboard in one tap (for example `KB국민은행 123456-01-234567`). The screen also shows the account holder's name and the exact amount, with its own Copy button.                                                                                                                                                                      |
| CL-14 | After transferring, the client types the **name on the transfer** (as their bank shows it; opens on the one used last) and adds a **screenshot of the transfer** (Paste, Choose or drop), then taps **I have sent it**. | Decided 2026-12-10 (owner): the button stays off until a proof is added (JPEG, PNG, WebP or PDF, up to 10 MB) and the server refuses "sent" without one. The purchase waits for the store (`pending_payment`) and the client sees "Waiting for the store to confirm". The store sees it in Transfers with the screenshot, to approve (HC-6).                                                 |
| CL-15 | Pay with coupon takes the amount from the client's coupon balance at once.                                                                                                                                              | Balance and purchase change in one transaction; when the coupon covers the whole total the purchase is paid immediately. In a mixed payment the coupon part is held, the rest is paid by transfer, and the purchase is paid when the transfer is approved; if the transfer is rejected or the purchase cancelled, the held amount goes back to the balance. A balance never goes below zero. |
| CL-16 | Coupons are bought from the store in advance at a bonus, e.g. a 12,000 won coupon for 10,000 won.                                                                                                                       | The client picks a coupon offer, transfers its price to the store's account (as CL-13), adds the transfer screenshot and taps I have sent it (the proof is required, as CL-14). The coupon's value is added to the balance when the store confirms (HC-9).                                                                                                                                   |
| CL-17 | A coupon balance can be spent at every store with the same owner, never at another owner's store (owner 2026-12-09).                                                                                                    | Stores share coupons through a **coupon group** that an owner of all of them sets up (HC-13); a store in no group has its own balance. A balance can be spent in parts, does not expire and is not paid back in cash. The Coupons tab shows each balance with the stores it works in and every top-up and spend.                                                                             |

| CL-18 | Purchase history (owner 2026-12-09). | The client sees every purchase at every store: date, store, lines, prices, total, how it was paid and its status, and can open each as a receipt. No cash receipt (현금영수증) or tax invoice is issued. |

### 2.4 The purchase QR code (owner, 2026-12-09)

| ID     | Requirement                                                                 | Acceptance criteria                                                                                                                                                                                                                             |
| ------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PASS-1 | When a purchase is paid, the client's phone shows a QR code that proves it. | The pass screen shows the QR code large, a green "Paid" mark, the store, the item count, the total and the paid time, plus a moving element (a live clock) so a screenshot is easy to tell apart.                                               |
| PASS-2 | The QR code carries only a one-time token, not the purchase details.        | The token is random (32 bytes); the server stores only its hash. Nothing in the QR code can be changed to make another valid pass.                                                                                                              |
| PASS-3 | A pass is used once.                                                        | Checking a pass marks it used. A second check answers "Already used at 14:32" and does not turn green. _Default:_ a pass expires 30 minutes after payment if not checked; the client can show a fresh one from the purchase while it is unused. |
| PASS-4 | **Works now:** store staff check a pass with the store app's Scan tab.      | Scanning a pass in the store app shows a full-screen green "Paid · 5 items · ₩23,400" for a valid pass of this store, red with the reason otherwise (used, expired, not paid, another store). Each check is recorded.                           |
| PASS-5 | **Future:** a camera at the exit checks passes and lights green.            | The camera calls the same check with its own device key (scope `pos:verify`) and gets only valid or invalid plus the item count. Not built now; the endpoint is designed for it (section 7).                                                    |

### 2.5 Handheld Checkout, the store side (Handheld Checkout 1 to 6)

| ID    | Requirement                                                                     | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HC-1  | Handheld Checkout replaces the "Later" entry in More.                           | Store admins see it; staff see only Transfers to approve and pass checks (section 3).                                                                                                                                                                                                                                                                                                     |
| HC-2  | Setup: the bank account for transfers ("Mobile checkout" in the owner's notes). | Bank name, account number and holder's name; required before clients can pay by transfer. Changing it is audited.                                                                                                                                                                                                                                                                         |
| HC-3  | Join link and QR code.                                                          | The store makes a link and a printable QR code poster; it can turn it off and make a new one.                                                                                                                                                                                                                                                                                             |
| HC-4  | The menu.                                                                       | The admin chooses which products show on the client menu and their order. A menu item needs a picture and a price.                                                                                                                                                                                                                                                                        |
| HC-5  | Clients list.                                                                   | Every client of the store with join date, last purchase, total spent and coupon balance. Opening one shows their purchases and transfers.                                                                                                                                                                                                                                                 |
| HC-6  | Transfers to approve, manually or automatically.                                | Each waiting purchase or coupon purchase shows the client, amount and time, with Approve and Reject (reject needs a reason). _Default:_ manual. A store setting "Approve transfers automatically" approves at once and marks them "not checked" until staff tick them off later. Every approval is audited.                                                                               |
| HC-7  | Special sales for app users.                                                    | The admin sets an app price for a product with start and end dates, like the existing sale price. Only clients see and pay it.                                                                                                                                                                                                                                                            |
| HC-8  | New products section.                                                           | The admin marks products as new (with an end date); the client app shows them in a New products row on the store's page.                                                                                                                                                                                                                                                                  |
| HC-9  | Coupon offers and manual grants.                                                | The admin creates offers (pay 10,000, get 12,000). Coupons are given manually for now: approving a coupon purchase (HC-6) adds the value; an admin can also add or remove balance by hand with a reason. All audited. AI checking or a bank connection replace this later.                                                                                                                |
| HC-10 | Purchase history.                                                               | Every client purchase with status, lines, payment (coupon part, transfer part), pass status (used, when, by whom), filterable by day, client and status. Kept for good; nothing is deleted.                                                                                                                                                                                               |
| HC-11 | Paid purchases count as sales.                                                  | A paid purchase writes `sale` stock movements with each line's price (`stock_movements.unit_price`) and the purchase as reference, so Stock, Today's sales card and profit include them.                                                                                                                                                                                                  |
| HC-12 | A paid purchase can be refunded by an admin; a client can ask for one.          | _Default:_ full refund only, with a reason; it puts the stock back, returns coupon money to the balance (a transfer is paid back by hand, outside the app), cancels an unused pass, and is audited. _Decided 2026-12-10:_ the client asks from the purchase (reason, and the account for the money back when a transfer was used); admins approve or decline with a reason under Refunds. |
| HC-13 | Coupon groups: one balance across stores with the same owner.                   | An owner of two or more stores can put them in one coupon group (each store can be in one group). Balances bought at any of them work at all of them. Only someone who is an owner of every store in the group can create or change it; changes are audited, and a store leaving keeps no one's money from them (balances stay with the group).                                           |

## 3. Roles and permissions

Checked on the server (CLAUDE.md rule 2). New permissions in `apps/api/src/permissions/permissions.ts`:

| Permission                                                               | Client | Store employee | Store admin                        |
| ------------------------------------------------------------------------ | ------ | -------------- | ---------------------------------- |
| `client.shop` (own basket, purchases, coupons, passes)                   | own    | –              | –                                  |
| `checkout.passes.check`                                                  | –      | ✓              | ✓                                  |
| `checkout.transfers.review`                                              | –      | ✓              | ✓                                  |
| `checkout.purchases.read`                                                | –      | ✓              | ✓                                  |
| `checkout.clients.read`                                                  | –      | –              | ✓                                  |
| `checkout.manage` (setup, menu, app prices, new products, offers, links) | –      | –              | ✓                                  |
| `checkout.coupons.adjust`                                                | –      | –              | ✓                                  |
| `checkout.refund`                                                        | –      | –              | ✓                                  |
| `checkout.transfers.reapprove` (approve a rejected transfer, 2026-12-10) | –      | –              | ✓                                  |
| `checkout.chat` (messages with clients, 2026-12-10)                      | –      | ✓              | ✓                                  |
| `checkout.points.adjust` (add or use a client's points, 2026-12-10)      | –      | –              | ✓                                  |
| `checkout.coupon_groups.manage`                                          | –      | –              | owners of every store in the group |

A client is not a `Membership`. Client endpoints run with the client's own user id and the chosen store; they can read only that store's public catalog (menu, prices, pictures) and their own rows.

## 4. Business rules

1. Server time only (CLAUDE.md rule 3): added, paid, approved and checked times all come from the server.
2. A purchase's lines and prices are frozen when the client taps Pay. A price change after that does not change it.
3. Statuses: `open` (basket) → `pending_payment` (transfer, or the transfer part of a mixed payment, sent and waiting) → `paid` → `checked` (pass used). Side exits: `rejected` (transfer not found; the client can pay again), `cancelled` (client gave up before paying), `refunded`.
4. The pass exists only while the purchase is `paid`. Rejecting or refunding cancels it.
5. Stock and sales move only when a purchase becomes `paid` (HC-11), never earlier.
6. Coupon balance: append-only ledger per client and coupon group (or single store); the balance is the sum. Spend, hold and purchase are one transaction (no double spend from two phones). A held amount is released if the purchase is rejected or cancelled.
7. Every manual action by store staff (approve, reject, coupon adjust, refund, bank account change, menu and price changes) writes an `audit_log` row with old value, new value, actor and time (CLAUDE.md rule 4).
8. Money is whole won. VAT is inside the price, as on the shelf.

## 5. Data model (additive only)

New tables; nothing existing changes. Client sign-in uses the existing `users` table plus new tables (below). Every table has `organization_id` (the store) with RLS (CLAUDE.md rule 1); client-owned rows also carry `user_id`, and a second RLS policy lets a client read and write only their own rows (`app.user_id`).

| Table                   | Holds                                                                                                                                                                                                     |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client_profiles`       | user (one row per client), phone (+82, unique), phone_verified_at (empty until text codes exist), created_at                                                                                              |
| `phone_codes`           | _later:_ phone, purpose, code_hash, expires_at, tries, used_at, ip, created_at                                                                                                                            |
| `coupon_groups`         | id, name, created_by, created_at                                                                                                                                                                          |
| `coupon_group_stores`   | group, org, added_by, added_at, removed_at                                                                                                                                                                |
| `client_join_links`     | org, token (random), created_by, last_used_at, revoked_at                                                                                                                                                 |
| `store_clients`         | org, user, joined_at, source (`link`/`qr`), left_at                                                                                                                                                       |
| `checkout_settings`     | org, bank_name, account_number, account_holder, auto_approve_transfers, pass_minutes, version                                                                                                             |
| `menu_items`            | org, product, sort_order                                                                                                                                                                                  |
| `app_prices`            | org, product, price, starts_at, ends_at (same shape as `product_sales`)                                                                                                                                   |
| `new_products`          | org, product, until                                                                                                                                                                                       |
| `client_purchases`      | org, user, status, total, item_count, created_at, paid_at, coupon_amount, transfer_amount, reviewed_by, reviewed_at, reject_reason, version                                                               |
| `client_purchase_lines` | org, purchase, product, quantity, unit_price (frozen), scale_label                                                                                                                                        |
| `coupon_offers`         | org, price, value, active                                                                                                                                                                                 |
| `coupon_orders`         | org, user, offer, price, value, status (`pending_payment`/`approved`/`rejected`), reviewed_by, reviewed_at                                                                                                |
| `coupon_ledger`         | org (where it happened), coupon group or null, user, amount (signed), kind (`top_up`/`hold`/`release`/`spend`/`refund`/`adjust`), ref (purchase or coupon order), reason, actor, created_at — append-only |
| `purchase_passes`       | org, purchase, token_hash, expires_at, used_at, used_by (staff user or device key), created_at                                                                                                            |

The basket is a `client_purchases` row in `open` status, so a basket and a purchase are one record.

## 6. API

REST under `/api/v1`, documented in `packages/contracts/openapi.yaml`, every body validated with a schema (CLAUDE.md rule 9).

Client sign-in:

- `POST /client/auth/sign-up` `{ name, email, password, phone }` → tokens, like `POST /auth/register`
- Sign-in, refresh, sign-out and forgot password use the existing `/auth/...` endpoints
- `GET /client/me`, `PATCH /client/me` `{ name?, phone? }`
- _Later:_ `POST /client/auth/code`, `POST /client/auth/sign-in/confirm`, `POST /client/auth/reset`

Client (`/client/...`, signed in as the client):

- `POST /client/join/{code}`, `GET /client/stores`, `DELETE /client/stores/{orgId}`
- `GET /client/stores/{orgId}` (name, menu, new products, app sales, coupon offers, bank account)
- `GET /client/stores/{orgId}/barcodes/{code}` (product, picture, price; scale labels)
- `GET /client/stores/{orgId}/scan-catalog` (the store's barcodes and client prices, for matching scans on the phone)
- `GET|PUT /client/stores/{orgId}/basket`, `POST|DELETE .../basket/lines` (POST takes an `Idempotency-Key`; DELETE: Cancel all), `PATCH|DELETE .../basket/lines/{id}`
- `POST /client/stores/{orgId}/basket/pay` `{ couponAmount }` → purchase (the rest, if any, is paid by transfer)
- `POST /client/purchases/{id}/sent` (I have sent it; multipart with the required `proof` file), `POST /client/purchases/{id}/cancel`
- `GET /client/purchases`, `GET /client/purchases/{id}`, `POST /client/purchases/{id}/pass` (a fresh token while unused)
- `GET /client/coupons`, `POST /client/stores/{orgId}/coupon-orders`, `POST /client/coupon-orders/{id}/sent` (multipart, `proof` required)

Store (`/checkout/...`, signed-in staff, `@RequireOrg`):

- `GET|PUT /checkout/settings`, `GET|POST /checkout/links`, `PATCH /checkout/links/{id}`
- `GET|PUT /checkout/menu`, `GET|POST /checkout/app-prices`, `GET|POST /checkout/new-products`
- `GET /checkout/clients`, `GET /checkout/clients/{userId}`
- `GET /checkout/transfers` (purchases and coupon orders waiting), `POST /checkout/purchases/{id}/review`, `POST /checkout/coupon-orders/{id}/review`
- `GET /checkout/purchases`, `POST /checkout/purchases/{id}/refund`
- `GET /checkout/refund-requests?status=`, `POST /checkout/refund-requests/{id}/decide` (decided 2026-12-10)
- Client: `POST /client/purchases/{id}/refund-request`, `POST /client/purchases/{id}/refund-request/cancel`
- Points (decided 2026-12-10): settings `pointsEnabled`, `pointsRate`; `POST /checkout/clients/{userId}/points-adjust`; the client's `GET /client/stores/{storeId}` has `points`
- Messages (decided 2026-12-10): `GET /checkout/chats`, `GET|POST /checkout/chats/{userId}/messages`, `POST /checkout/chats/{userId}/read`; client: `GET /client/chats`, `GET|POST /client/stores/{storeId}/messages`, `POST /client/stores/{storeId}/messages/read`
- `GET|POST /checkout/coupon-offers`, `POST /checkout/clients/{userId}/coupon-adjust`
- `GET|POST /checkout/coupon-groups`, `PATCH /checkout/coupon-groups/{id}` (owners of every store in it)
- `POST /checkout/passes/check` `{ token }` → `{ valid, reason?, itemCount, total, paidAt, client }`

Camera (future, PASS-5): `POST /checkout/passes/verify` with a device key (`agent_keys`, scope `pos:verify`) → `{ valid, itemCount }` only.

## 7. The purchase QR code

- **Content:** `HP1.<token>`, where `token` is 32 random bytes in base64url. `HP1` marks the format version so the store app and a future camera can tell a pass from a product barcode. No purchase id or amount is in the code.
- **Storage:** `purchase_passes.token_hash` = SHA-256 of the token. The plain token exists only on the client's phone.
- **Check:** look up the hash; it is valid if the pass belongs to the checking store, is unused, unexpired, and its purchase is `paid`. A valid check sets `used_at` and `used_by` and moves the purchase to `checked`, in one transaction, so two checks at once cannot both pass.
- **Screen:** QR code at least 240 px with a white border, the green Paid mark, the totals and a live clock; the screen keeps the phone awake and turns brightness up where the browser allows.
- **Store app now (PASS-4):** the store app's Scan tab recognises `HP1.` codes and calls the check instead of a product lookup, then shows green or red full screen with a sound.
- **Camera later (PASS-5):** same check, device key, minimal answer. Nothing in the client app changes.

## 8. Screens

### 8.1 Client app (`haydar.store/client`)

Bottom tabs, from the owner's sketch: **Stores | Coupons | Scan | Transfers | Settings**, with Scan as the large middle button.

| Screen    | Content                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Stores    | Connected stores; a store page with its New products row, app-only sales and coupon offers.                                                                                                                              |
| Scan      | Store name on top; **cart button top right** with the count; camera; the **menu grid** (picture, name, price); the **basket list** at the bottom with total and Pay. Add to basket after each scan.                      |
| Pay       | Pay by bank transfer, Pay with coupon (with the balance usable here); when the balance is short, "Use ₩8,000 coupon + transfer ₩4,500".                                                                                  |
| Transfer  | Bank name, account number, holder, amount, each with Copy, plus "Copy all" (bank + space + number); the transfer screenshot (Paste, Choose); I have sent it (off until the screenshot is added); then the waiting state. |
| Pass      | The QR code (section 7).                                                                                                                                                                                                 |
| Coupons   | Balance per store, offers to buy, history.                                                                                                                                                                               |
| Transfers | Purchase history (CL-18) and coupon orders with status (waiting, paid, rejected with reason, refunded); a paid one opens its pass.                                                                                       |
| Settings  | Name, email, phone number, language (en, ko, uz), sign out; _later:_ recent sign-ins and sign out of all devices.                                                                                                        |

### 8.2 Store app, More → Handheld checkout

Setup (bank account, auto-approve), Join link and QR poster, Menu, App prices, New products, Coupon offers, Clients, Transfers to approve (with a count badge, also on Today), Purchases, and Check a pass (opens Scan).

Unknown barcodes (admins, added 2026-12-12): barcodes clients scanned that are not in the store's products, reported by the client's phone by itself with a photo of the barcode and what it read. One report per barcode with a count; Register product opens New product with the barcode filled in, Dismiss closes it. See `docs/DECISIONS.md`.

Every screen follows `docs/design/UX-PRINCIPLES.md` and has empty, loading and error states.

## 9. Where the code goes

| Part          | Location                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Client app    | New `apps/client-web` (Next.js, same stack and look as `apps/market-web`, base path `/client`, PWA manifest)                               |
| Store screens | `apps/market-web/src/app/app/checkout/…`                                                                                                   |
| API           | `apps/api/src/checkout/` (store side) and `apps/api/src/client/` (client side), services hold the logic                                    |
| Shared        | Scale label rule `apps/api/src/market/scale-barcode.ts`; stock ledger `apps/api/src/market/stock-ledger.ts` (`takeStock` with `unitPrice`) |
| Contract      | `packages/contracts/openapi.yaml`                                                                                                          |
| Migrations    | `apps/api/prisma/migrations/…` (additive only, CLAUDE.md rule 10)                                                                          |

## 10. Build order

Each step ships on its own, with tests, OpenAPI and decisions recorded.

| Step | Delivers                                                                                                                                                                             |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| C1   | Client account type, sign-up with email, password and phone, sign-in and forgot password (section 2.0), `apps/client-web` shell with the five tabs, join by link or QR, Stores list. |
| C2   | Handheld checkout setup in the store app: bank account, join link and QR poster, menu.                                                                                               |
| C3   | Scan and basket: barcode and scale-label lookup, menu grid, basket on the server.                                                                                                    |
| C4   | Pay by bank transfer, Transfers to approve (manual and automatic), stock and sales on payment, **the purchase QR code and the staff check in the store app's Scan tab**.             |
| C5   | Coupons: offers, coupon orders, manual grants and adjustments, coupon groups across one owner's stores, pay with coupon and mixed payment, Coupons tab.                              |
| C6   | App-only sales, New products section, Clients list, Purchases list and refunds.                                                                                                      |
| C7   | Later: exit camera verify endpoint and device keys; automatic transfer checking (bank connection or AI).                                                                             |

C1 to C4 make the main flow work end to end: join, scan, pay by transfer, show the QR code, staff check it.

## 11. Tests

- **Sign-up:** name, email, password and phone required; Korean mobile format; one account per phone and per email; a client has no membership and cannot call store endpoints.
- **Isolation:** a client never reads another client's basket, purchase, coupons or pass; a store never reads another store's clients or purchases; staff of store A cannot check store B's pass.
- **Permissions:** each row of section 3, including that a client cannot call `/checkout/...` and staff cannot shop as a client.
- **Prices:** the phone cannot set a price; app price, then running sale, then shelf price; frozen at Pay; scale labels at the printed price; no-price items refused.
- **Transfer:** pending until approved; rejected needs a reason; automatic approval; stock and sales move only on paid; audit rows for each review.
- **Coupons:** top-up only on approval; spend and purchase in one transaction; two phones paying at once cannot overspend; balance never negative; a group balance works in every store of the group and in no other owner's store; only an owner of every store can make a group; a mixed payment's held part comes back when the transfer is rejected.
- **Pass:** valid once; second check says already used; expired; unpaid; wrong store; a refund cancels it; the token is never stored in plain text.
- **Refund:** stock back, coupon money back, pass cancelled, audited.
- **End to end (Playwright):** a client joins by link, scans a barcode and a scale label, adds a menu item, pays by transfer; staff approve; the client's phone shows the QR code; staff scan it in the store app and see green; scanning it again shows used.

## 12. Owner's answers (2026-12-09)

| #   | Question                 | Answer                                                                                                                                                |
| --- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Client sign-in           | Phone number, with text confirmation codes for sign-up, sign-in and forgot password; must be more secure because it covers payments (section 2.0).    |
| 2   | QR after a bank transfer | Shown once the store approves the transfer; at once when the store approves transfers automatically.                                                  |
| 3   | Coupons                  | A balance works at every store with the same owner, never at another owner's store (coupon groups, HC-13). Spend in parts, no expiry, no cash refund. |
| 4   | Mixed payment            | Allowed: coupon balance plus a transfer for the rest (CL-12, CL-15).                                                                                  |
| 5   | The pass                 | Used once, expires 30 minutes after payment if not checked; staff check it now with the store app's Scan tab.                                         |
| 6   | Address                  | `haydar.store/client` as its own app. The server side (the `/client` path, like `/store`) is set up by the owner's server bot (Grok).                 |
| 7   | Receipts                 | No cash receipt or tax invoice; clients and stores keep a full purchase history (CL-18, HC-10).                                                       |
| 8   | Anti-theft spot checks   | Not now.                                                                                                                                              |

Still open:

- **Privacy notice:** the owner writes the client section later.
- **SMS provider:** the owner is setting it up; then AUTH-5 and AUTH-6 are built.
