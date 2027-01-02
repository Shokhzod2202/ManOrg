# Critical flows: the buttons every organization relies on

Decided 2026-12-16 (owner). Haydar Systems (code name ManOrg) is in daily use by a bakery, stores
and distributors. A handful of buttons carry the business: if one of them is hidden, covered,
broken or slow, an order gets stuck, and one stuck order is enough for a distributor or a store to
stop trusting the system. This page names those buttons, where their code lives, and the rules
for changing anything near them.

**Every coding agent (Claude, Cursor, Grok and others) reads this page before touching a file
listed below, runs the checklist before calling the work ready, and adds what it learned to
[Ideas](#ideas-add-yours-here) at the end.** The test
[`apps/market-web/src/lib/critical-flows.test.ts`](../apps/market-web/src/lib/critical-flows.test.ts)
fails when one of the tier 1 buttons disappears from its file, so a removal is always a
conscious choice that updates this page in the same pull request.

Real incident this page exists for: on an iPhone home screen the tab bar painted over **Place
order** on the store's Review sheet, so stores could not finish an order (fixed in #82, guarded
by `apps/market-web/e2e/cart-place-order.pw.ts`).

## Tier 1: the order loop (every store and distributor, every day)

These are the most important. Treat any change here as high risk.

| #   | Who                     | Button (English label, test id)                                                                                                                                                                                                            | Screens (market-web)                                                                                                                                                               | API                                                                                                                                                                                                                                   |
| --- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Store                   | **Place order** (`place-order`) on the Review sheet (`review-open`, `review`), and **Order and generate** (`order-and-generate`) for a store's own supplier                                                                                | `src/components/order-form.tsx`, `src/components/order-review-sheet.tsx`, pages `app/app/order`, `app/app/distributors/[id]`, `app/app/suppliers/own/[id]/order`                   | `POST /orders` (`apps/api/src/orders/orders.service.ts`), order drafts `apps/api/src/market/order-drafts.*`, own suppliers `custom-supplier-orders.*`                                                                                 |
| 2   | Distributor             | New orders on Today (`today-seller-orders`, `new-order`, `process-order`), then the order page's next step: **Start processing** → **Check and confirm** / **Confirm order** (`order-next`, `confirm-order`)                               | `src/components/seller-orders.tsx`, `src/components/order-detail.tsx`, `src/components/order-process.tsx`, pages `app/app/orders`, `app/app/orders/[id]`, `app/app/customers/[id]` | `POST /orders/:id/process`, `PUT /orders/:id/lines` (with `If-Match` version), `POST /orders/:id/confirm` (`apps/api/src/orders/order-processing.*`, `orders.*`)                                                                      |
| 3   | Distributor, then store | **Complete the Delivery** / **Record delivery** / **Save and complete delivery** (`complete-delivery`, `complete-delivery-yes`, `deliver-order`), then the store's **Approve delivery** (`invoice-approve`) and stock in (`stock-actions`) | `src/components/order-process.tsx`, `src/components/approve.tsx`, `src/components/invoices.tsx`, `src/components/receive.tsx`, `src/components/auto-stock-in.tsx`                  | `PUT /deliveries/:contractorId/:date`, `POST /deliveries/:id/complete`, `POST /deliveries/:id/confirm` (`apps/api/src/deliveries/`), `POST /market/stock/receive-delivery/:id` (`apps/api/src/market/inventory.*`, `auto-receive.ts`) |

Rules that already hold and must keep holding:

- One open order per store, supplier and delivery day. A second **Place order** (double tap,
  second phone, a reminder) answers `ORDER_EXISTS`, and the form shows the order already placed
  instead. Never remove that check.
- Changing an order's lines uses its version (`If-Match`). A stale version is refused, never
  silently overwritten.
- "Next order" is the order due for delivery next, never the order dated tomorrow (CLAUDE.md rule
  8, spec TOD-1 to TOD-7). Today's lists must not change at midnight.
- Money uses the delivered quantities, not the ordered ones (`docs/F-001.md`).

## Tier 2: money and getting in

| #   | Who                   | Button                                                                                                                         | Where                                                                                                                              | API                                                                                                                               |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 4   | Store and distributor | **Send a payment** / **Send payment**, **Confirm received**, payment reminders (**Remind now**)                                | `src/components/payments.tsx`, `app/app/payments/page.tsx`, `app/app/payments/requests/page.tsx`                                   | `apps/api/src/finance/finance.controller.ts` (`/payments`, `/payments/:id/confirm`, `/approve`, `/reverse`), `payment-requests.*` |
| 5   | Everyone              | Sign in (email, Telegram), **Join an organization**, a distributor's **Join link for stores**, the store approval              | `app/login`, `app/signup`, `app/join`, `src/components/join-org.tsx`, `src/components/join-link.tsx`, `app/app/customers/settings` | `apps/api/src/auth/`, `apps/api/src/market/join-links.*`, `apps/api/src/applications/`                                            |
| 6   | Everyone              | The phone tab bar and More menu (how every screen above is reached), and the language switch (English, Korean, Uzbek, Russian) | `src/lib/nav.ts`, `src/components/more-menu.tsx`, `src/lib/i18n.tsx`, `src/lib/i18n/{ko,uz,ru}.ts`                                 | `/me` locale                                                                                                                      |

Money rules (F-001): only approved or confirmed payments change the official balance, closed
settlement periods are never recalculated, and every payment action writes an audit row.

## Tier 3: other apps, same care

| #   | App                | Button                                                                  | Where                                                                                                                                   |
| --- | ------------------ | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 7   | Store, distributor | Stock count and scan (**Save count**, **Send count**, the scan confirm) | `app/app/inventory/page.tsx`, `app/app/scan`, `src/components/scan-stock.tsx`, `src/lib/scan-confirm.ts`                                |
| 8   | Store              | Client transfers: staff **Approve now** at handheld checkout            | `app/app/checkout/page.tsx`; API `apps/api/src/checkout/`                                                                               |
| 9   | HayPay client app  | **Pay {amount}** in the basket (`pay`), transfer proof                  | `apps/client-web/src/app/app/basket/page.tsx`; API `apps/api/src/client/`                                                               |
| 10  | Bakery app         | Punch in and out, Today's orders                                        | `apps/web/src/components/home/punch-card.tsx`, `apps/web/src/lib/punch.ts`, `apps/web/src/app/app/today`, `apps/web/src/app/app/orders` |

## Rules for changing anything above

1. **Never hide, move, rename or restyle a tier 1 or tier 2 button as a side effect.** Changing
   one must be the stated purpose of the pull request, with before and after screenshots in its
   description. Keep existing test ids and English labels (they are the translation keys); add
   new ones beside them instead.
2. **Small, cheap phones first.** Every critical button must be fully on screen, above the tab
   bar and the home indicator, and be the element a tap actually hits, at **360×640** (cheap
   Android) and **390×844** (iPhone), in all four looks (Modern, Classic, Warm, Night). Use the
   pattern in `apps/market-web/e2e/cart-place-order.pw.ts` (`expectOrderAction`:
   `elementFromPoint` hit test, above `nav.tabbar`).
3. **All four languages.** English, Korean, Uzbek and Russian. Russian is the longest: labels
   must wrap, never be cut or push the button off screen. `src/lib/i18n.test.ts` fails on any
   untranslated text.
4. **A button that sends something must not send twice and must say what happened.** Use
   `useAction` (`act.run`, `src/lib/use-load.ts`) so it is disabled while working, show the error in place, and keep the
   server-side guards (one order per day, version checks, idempotency keys for bulk or back-dated
   input).
5. **Each organization's data stays its own.** Every business table has `organization_id` and
   row-level security. A distributor never sees another distributor's stores, prices, orders or
   customers; a store never sees another store's orders or prices. Every new or changed endpoint
   needs an isolation test (`apps/api/test/api/tenant-isolation.test.ts`, `apps/api/test/rls.test.ts`).
6. **Permissions are checked on the server**, from the matrix in `docs/SPEC.md` section 2. The
   menu (`nav.ts`) only hides what a role cannot use.
7. **Additive migrations only** (CLAUDE.md rule 10). An order, delivery or payment row is never
   deleted or rewritten; corrections are new rows with an audit entry.
8. **No surprise logouts or blank screens** on these pages: loading, empty and error states are
   built, and a failed request leaves the person's typed quantities in place.
9. Do not edit `apps/*/src/lib/base-path.ts`.

## Tests that guard these flows

Run them, and add to them when you change a flow.

| Flow                      | Tests                                                                                                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 Place order             | `apps/market-web/e2e/cart-place-order.pw.ts`, `apps/api/test/api/market/catalog-and-ordering.test.ts`, `apps/api/test/api/orders.test.ts`, `apps/api/test/api/market/order-drafts.test.ts`, `apps/api/test/api/market/custom-supplier-orders.test.ts` |
| 2 Process and confirm     | `apps/market-web/src/components/order-detail.test.tsx`, `apps/api/test/api/order-processing.test.ts`, `apps/api/test/api/orders.test.ts`, `apps/api/test/api/due-next-order.test.ts`, `apps/api/test/api/order-change-history.test.ts`                |
| 3 Deliver and receive     | `apps/api/test/api/deliveries.test.ts`, `apps/api/test/api/auto-receive.test.ts`, `apps/api/test/api/market/inventory.test.ts`, `apps/api/test/api/store-approval.test.ts`                                                                            |
| 4 Payments                | `apps/api/test/api/finance.test.ts`, `apps/api/test/api/payment-requests.test.ts`, `apps/market-web/src/components/money.test.ts`                                                                                                                     |
| 5 Getting in              | `apps/api/test/api/auth.test.ts`, `apps/api/test/api/telegram-signin.test.ts`, `apps/api/test/api/join-links.test.ts`, `apps/api/test/api/applications.test.ts`, `apps/market-web/e2e/join-org.cjs`                                                   |
| 6 Navigation and language | `apps/market-web/src/lib/nav.test.ts`, `apps/market-web/src/lib/i18n.test.ts`, `apps/market-web/e2e/pinned-nav.pw.ts`, `apps/market-web/e2e/safe-area.pw.ts`                                                                                          |
| 1 to 3 together           | `apps/market-web/e2e/order-loop.pw.ts` (one order there and back, 360×640, four languages)                                                                                                                                                            |
| 7 to 10                   | `scan-confirm.pw.ts`, `scan-count.pw.ts`, `apps/api/test/api/checkout.test.ts`, `apps/api/test/api/shifts.test.ts`                                                                                                                                    |
| All                       | `apps/market-web/src/lib/critical-flows.test.ts` (tier 1 buttons still exist), `apps/api/test/api/tenant-isolation.test.ts`, `apps/api/test/rls.test.ts`, `apps/api/test/migrations.test.ts`, the full browser run `apps/market-web/e2e/flow.cjs`     |

## Checklist before a pull request touching these files is ready

- [ ] I read this page and named the flow numbers I touched in the pull request description.
- [ ] `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test` and
      `pnpm check:requirements` pass.
- [ ] `pnpm --filter @manorg/market-web test:e2e` passes, or the pull request says why it could
      not run.
- [ ] Each touched button is visible, enabled and tappable at 360×640 and 390×844, in all four
      looks, and in Russian; screenshots are in the description.
- [ ] Test ids and English labels are unchanged, or this page and `critical-flows.test.ts` are
      updated in the same pull request with the reason.
- [ ] New or changed endpoints have permission, validation and organization isolation tests, and
      `packages/contracts/openapi.yaml` is updated.
- [ ] Migrations only add.
- [ ] Main is merged into the branch and CI is green before asking for review.

## Before a deploy

The owner deploys (by his own bot). Before each deploy, someone walks the tier 1 loop once on a
real cheap phone against the new build: a store places an order, the distributor processes,
confirms and completes it, the store approves and receives it, in one non-English language.

## Ideas (add yours here)

Agents: when you work near these flows and see a way to make them safer or easier, add one line
here (date, short idea, file). Do not build an idea from this list without the owner's request.
Feature ideas beyond these flows go in [`roadmap.md`](roadmap.md).

- 2026-12-16: Run the Place order check in `cart-place-order.pw.ts` at 360×640 and in Russian as
  well as 390×844 English, and add the same hit test for `order-next` and `complete-delivery` on
  the distributor's order page.
- 2026-12-16: A browser test for the whole tier 1 loop with the mocked API (place, process,
  confirm, complete, approve) so a broken step fails CI, not a shop.
- 2026-12-16: Alert the distributor and the owner when an order stays placed but unprocessed past
  the supplier's cutoff, so a stuck order is seen before the delivery day.
- 2026-12-16: HayPay (client-web) has no browser tests yet. Add a hit test like
  `cart-place-order.pw.ts` for **Pay {amount}** (`pay`) and for Scan's store notes at 360×640 in
  Russian, so the client's Pay button is guarded too (`apps/client-web/src/app/app/basket/page.tsx`).
- 2026-12-16: After moving hosting from the Bakery PC to AWS, add a health check that places and
  cancels a test order in a demo organization every hour and alerts on failure.
- 2026-12-16: `apps/client-web/e2e/flow.cjs` no longer gets past the first scan since stores default to "scan only inside the store"; set `scanAnywhere: true` in its store setup and run it in CI (`apps/client-web/e2e/flow.cjs`).
- 2026-12-16: Add a Stores-map step to `apps/client-web/e2e/flow.cjs` at 360×640 in Russian that opens a place card and checks the map still draws under the scrolling panel and the place chips stay tappable (`apps/client-web/src/app/client.css`).
- 2026-12-17: Scan's Order sheet adds to the truck or a placed order from the item card; add a live-API step to `apps/market-web/e2e/flow.cjs` that scans a barcode two distributors sell, adds to one truck and one placed order, and checks the change request (`apps/market-web/src/components/scan-order.tsx`).
- 2026-12-17: Add a Stores-map step to `apps/client-web/e2e/flow.cjs` that grants a test location, opens Near me → Stores and checks 20 rows closest first, and opens Your connected stores at 360×640 (`apps/client-web/src/components/near-me.tsx`).
- 2026-12-18: The basket's Pay {amount} now shows the total after the store's transfer discount; add a live-API step to `apps/client-web/e2e/flow.cjs` that sets a 5% discount, pays Transfer and Both at 360×640, and checks the Pay amount equals the purchase's coupon part plus transferAmount (`apps/client-web/src/app/app/basket/page.tsx`).
- 2026-12-18: HayPay signs in with the mobile number or email in one field; add a step to `apps/client-web/e2e/flow.cjs` that signs up without an email at 360×640, signs out, and signs in with the number written without dashes (`apps/client-web/src/app/signin/page.tsx`).
- 2026-12-18: The invoice's Download now uses `saveFile` from `src/lib/save-file.ts` (moved from `invoices.tsx`, same code); add a market-web e2e that opens an invoice at 360×640 and checks Download still saves `invoice-*.pdf` (`apps/market-web/src/components/invoices.tsx`).
- 2026-12-18: Handheld checkout → Set up has a new Transfer speaker card below the bank form (no existing button moved); add a live-API step that approves a transfer at handheld checkout and checks `/public/speaker/<token>/transfers` lists it with the client's first name and locale (`apps/market-web/src/components/speaker-setup.tsx`, `apps/api/src/checkout/speaker.service.ts`).
- 2026-12-19: Near expiry and stock item details have a Fix date button per batch, after Write off (Write off not moved); add a live-API e2e that fixes an expired batch at 360×640 and checks it leaves the Near expiry list and the Expired count drops (`apps/market-web/src/components/near-expiry.tsx`).
- 2026-12-19: HayPay Scan now needs two matching reads per code (as the store app); add a client-web e2e that feeds the camera a fake reader returning one stray valid-check-digit code then the real one, and checks only the real item is added (`apps/client-web/src/components/scanner.tsx`).
- 2026-12-19: Scanning holds a code the store does not have for 1.2 s and reads ITF-14, DataBar and DataMatrix (no button moved); add a fake-camera e2e (Chromium `--use-file-for-fake-video-capture` with a y4m of a barcode) for HayPay Scan that shows an unknown code first and checks only the real item is added (`apps/client-web/src/components/scanner.tsx`).
- 2026-12-19: HayPay Stores map: Near me kinds beside Near me, a folding panel, the chosen place's card replaces the list and the map flies to it, and the current store moved to a bottom-left button (no Tier 1/2 button moved); add a client-web e2e that grants a test location, opens Near me → Restaurants at 360×640, taps a row and checks the card and Back to the list, folds the panel, and opens the current-store button (`apps/client-web/src/app/app/stores/page.tsx`).
- 2026-12-19: HayPay map shows every place and mosque all the time with colours by kind (stores green, restaurants red, mosques gold with a mosque sign) and no show/hide chips (no Tier 1/2 button moved); add a client-web e2e at 360×640 that opens the Stores map near a known mosque and checks a mosque, a restaurant and a shop render and their cards open (`apps/client-web/src/components/stores-map.tsx`).
- 2026-12-19: HayPay Near me → Stores lists every store within 5 km and the map no longer rings Near me results (no Tier 1/2 button moved); add a client-web e2e with a test location that checks every listed store is within 5 km and none outside is listed (`apps/client-web/src/components/near-me.tsx`).
- 2026-12-19: HayPay map has a small search-by-name button beside the Near me count (no Tier 1/2 button moved); add a client-web e2e at 360×640 that searches "samar", opens a result, goes Back to the results and closes the search (`apps/client-web/src/components/near-me.tsx`).
- 2026-12-19: HayPay first tab renamed Stores → Map (same route `/app/stores`, same place, size and 66px bar); the e2e tab test ids are unchanged.
- 2026-12-20: HayPay Near me lists stores, restaurants and mosques within 5 km each (no Tier 1/2 button touched).
- 2026-12-20: Stock → Count takes an expiry date per row and books a shortfall as Write off or Sold before the count; a dated Log Count sets the whole shelf (no Tier 1/2 button moved). Idea: offer the same Write off / Sold choice on the Scan Log Count confirm.
- 2026-12-20: Distributor Map tab is HayPay's map (no Tier 1/2 button moved; the 66px bar and its Map tab are unchanged). Idea: show HayPay stores on the distributor's map once there is a store-app endpoint for them.
- 2026-12-21: HayPay clients are connected to a store automatically within the store's radius (40 m default, Checkout → Setup); the Map tab now checks the location once on open, as Scan does (no Tier 1/2 button moved). Idea: add a client-web e2e that grants a test location 30 m from a HayPay store, opens the Map tab and checks the "now connected" notice and the store in Your current store.
- 2026-12-22: The Expiring tile on Stock now counts expired items too and the Near expiry tab counts items, so both show one number; a count clears negative batches (no Tier 1/2 button moved). Idea: show "{n} expired" under the Expiring tile so expired stock stands out.
- 2026-12-22: Find suppliers also lists other stores' public Manual suppliers under the distributor search, and a Manual supplier's page has a Share card (no Tier 1/2 button moved). Idea: tell the owner when another store adds a copy of their public supplier.
- 2026-12-22: A Manual supplier's page has a Telegram group card; the store bot posts each order for that supplier in the connected group or topic (no Tier 1/2 button moved). Idea: let the supplier tap "Ready" under the post in Telegram, so the store sees it without opening the link.
- 2026-12-22: A store admin can disconnect a supplier (a ghost button at the end of the supplier's page, after every tab's content; no Tier 1/2 button moved); disconnected suppliers are listed under Find suppliers with their old invoices and payments. Idea: let a distributor see a disconnected store's balance on its Customers page too.
- 2026-12-23: Stock → Running out / Out of stock rows get an Add to truck button under the row (no Tier 1/2 button moved). Idea: an "Add all to trucks" button for the whole Running out list.
- 2026-12-22: A connected supplier's page also has "Manage this supplier myself" above Disconnect; it makes a Manual supplier with the matched items and disconnects (no Tier 1/2 button moved). Idea: offer it automatically when a supplier closes its Haydar account.
- 2026-12-24: Bank transfer auto-confirm levels now use name, amount band and time (Low 0%/95%/5 min, Normal 30%/95%/2 min, High 50%/exact/1 min); a person's approval links the waiting SMS (no Tier 1/2 button moved). Idea: show the SMS time next to the transfer time in To check, so the gap is plain.
- 2026-12-24: A client's page in Handheld checkout → Clients shows Bank names we know, each with Forget (no Tier 1/2 button moved). Idea: let an admin add a bank name by hand when a client tells the store.
- 2026-12-24: Handheld checkout → Coupons starts with Coupon purchases (To glance at with Looks right / Something's wrong, day/week/month history); Cancelled transfers are grey (no Tier 1/2 button moved). Idea: a weekly coupon summary to the owner's Telegram.
- 2026-12-24: Admins see a tap-to-call phone link next to a client's name in Handheld checkout (client page, transfers to check, history, coupons, refunds, messages); staff do not (no Tier 1/2 button moved). Idea: log who called whom, if the owner wants a call history.
- 2026-12-24: Handheld checkout has 4 tabs (Today, Payments, Clients, Setup); Approve now stays in the transfers list on the opening tab (Today), unchanged; bank auto-confirm moved from Settings to Setup; old ?tab= links still work. Idea: let a person pick which tab the page opens on, learned per person.
- 2026-12-24: Admins get a notice when a bank SMS auto-confirms a coupon with a name or amount that differs; it opens Payments → Coupons (no Tier 1/2 button moved). Idea: put Looks right on the Telegram message itself, so an admin can glance from the chat.
- 2026-12-24: A payment the bakery logs counts at once; the bakery edits or withdraws it without the store's confirmation, and the store is only told (no Tier 1/2 button moved; market-web's Please confirm keeps older payments only). Idea: show the store a short history of each logged payment's changes on its Payments page.
- 2026-12-25: The client app's Telegram pop-up has ✕ and Not now on top of the tab bar; Not now pauses it 7 days. Idea: use the same body-level sheet for every client pop-up.
- 2026-12-25: The Bakery app's Organization page has Connect ChatGPT or Claude (MCP URL, steps, connected apps with Revoke). Idea: a ready prompt card on Orders for the bakery's assistant.
- 2026-12-26: Store app pop-ups (Complete the Delivery's Yes/No, Leave this order, Make Manual supplier and others) are drawn on the page body with `OnBody`, so the iPhone tab bar cannot cover their buttons (flows 1, 2 and 3; no button moved or renamed). Idea: in browser tests give the scroller `isolation: isolate`, which shows this iPhone fault in Chromium.
- 2026-12-26: Store and distributor staff punch in and out on Today with the Bakery app's card (no Tier 1/2 button moved; staff have none of them on Today). Idea: a gentle "Still working?" on the card when a shift runs well past its planned end.
- 2026-12-26: Each supplier's Telegram group has its own language on the supplier's page (no Tier 1/2 button moved). Idea: show a sample of the message in the chosen language before connecting.
- 2026-12-26: Manual suppliers can have a logo, set under Edit details and shown in the Suppliers list (no Tier 1/2 button moved; the Order button on the supplier's page stays). Idea: show the logo on the supplier's order link.
- 2026-12-26: Stock lists use one short line per item; Add to truck on Running out / Out of stock is now a round truck button at the end of the line (44 px target) and is on To order too (Add to truck in the sheet unchanged). Idea: tick several items in To order and add them all to the cheapest supplier's truck at once.
- 2026-12-26: Stores have a Manager role: the same tabs and Tier 1/2 buttons as an admin, with My shift instead of Sales on Today, and no payments, expenses, reports, people or organization settings (no Tier 1/2 button moved). Idea: tell the owner when a Manager approves an unusually large transfer.
- 2026-12-26: People has "Can start anywhere" per Manager and staff member; Start shift then asks for no location (no Tier 1/2 button moved). Idea: let a Manager pick which place they are starting at, for reading later.
- 2026-12-26: Shifts in the store app has a calendar by day, week and month, correction requests and a punch editor for admins; waiting corrections show in Actions on Today (no Tier 1/2 button moved). Idea: offer the correction already filled in when someone forgot to end a shift.
- 2026-12-26: Hours in the store app opens by month with each day, salary advances and, for the owner, hourly pay (no Tier 1/2 button moved). Idea: a month-end summary per person (hours, pay, advances) the owner can send.
- 2026-12-27: The store and distributor tab bar sits 10px above the screen edge in the iPhone home-screen app, as in the Bakery app; Place order and the order pill come down with it (no Tier 1/2 button hidden or renamed). Idea: give the client app (HayPay) the same lower bar if the owner likes it.
- 2026-12-27: Scan's Order sheet lists Manual suppliers with the item on their list, and their orders can wait on the truck; the sheet's buttons and the truck's are the same as before (no Tier 1/2 button moved). Idea: when nobody sells the scanned item, offer to put it on a Manual supplier's list right there.
- 2026-12-27: HayPay's tab bar sits 10px above the screen edge in the iPhone home-screen app, as in the store app; the Pay bar and the current-store button come down with it (no Tier 1/2 button hidden or renamed). Idea: a browser test of HayPay's bar, as the store app has.
- 2026-12-28: Sign-up in every app takes a password of 8 characters, and HayPay's basket asks someone with no store to join one instead of crashing; Pay {amount} is where it was (no Tier 1/2 button moved). Idea: show how strong a new password is while it is typed.
- 2026-12-29: The Order page of a Manual supplier draws a long list 40 cards at a time, with small photos; Review order (`review-open`), the steppers and Place order are where they were, and orders still count every item (no Tier 1/2 button moved). Idea: open the Order page on the items this store usually buys from that supplier.
- 2026-12-29: A Manual supplier's Order page, review and order use the supplier's own item names, with the store's name in small; Review order, the steppers and Place order are where they were (no Tier 1/2 button moved). Idea: fill the supplier's names from a photo of their price list.
- 2026-12-29: A Manual supplier's items show a price per box and per piece, and one sold both ways has a Box / Piece switch on its Order card and in Scan's Order sheet; Review order, the steppers, Add to truck and Place order are where they were (flows 1 and 3; no Tier 1/2 button moved). Idea: open each switch on the unit this store ordered last time.
- 2026-12-29: Each line of a store's stock lists has a Stop selling button after the truck button, and Stock in or Log Count (Scan, flow 3) sells the product again; Add to truck and the Scan buttons are where they were (no Tier 1/2 button moved). Idea: offer to stop selling what has been out of stock for months, all at once.
- 2026-12-29: A Manual supplier's Order page has category chips above the cards when the supplier has categories; Review order (`review-open`), the steppers and Order and generate are where they were, and the order keeps items of every category (no Tier 1/2 button moved). Idea: open the Order page on the category this store orders from most.
- 2026-12-29: Sign in to the Bakery app opens the bakery for people who also run a store, and going between the two apps needs no second sign-in; the sign-in forms, Join an organization and punch in are where they were (no Tier 1/2 button moved). Idea: show the bakery and the store as two cards on Today for people who run both.
- 2026-12-29: On Handheld checkout → Clients the phone number is a call link and the join date is the Seoul day; Approve, Not received and the tabs are where they were (no Tier 1/2 button moved). Idea: a Message button beside the number that opens the chat with that client.
- 2026-12-29: Checkout → Setup warns when the store has no saved location, and HayPay Scan asks for the barcode catalog only when the store would give it; Scan, Review and pay and the Setup form are where they were (no Tier 1/2 button moved). Idea: show the same warning beside the client join link.
- 2026-12-29: In the Bakery app New order opens only for a store (a bakery owner goes to Orders) and the ingredient form marks required fields; Place order, Add ingredient, the Today bars and the bottom tab bar are where they were. Idea: keep a half-filled new ingredient if the person leaves the page.
- 2026-12-29: Find suppliers lists every public distributor and shared Manual supplier without searching, most products first; Suppliers, Order and Place order are where they were (no Tier 1/2 button moved). Idea: tap a listed supplier to look through its public catalog before asking to buy.
- 2026-12-29: A page someone may not use is no longer shown before it sends them to Today, and staff's Today does not ask for supplier chats; every allowed page, the tab bar and Scan are where they were. Idea: say why on Today when a link led to a page that role cannot open.
- 2026-12-29: Stock in, Sold, Write off and Log Count can be sent again without counting twice (server only); the website's buttons and forms are as they were (no Tier 1/2 button moved). Idea: use the same key for the website's Save, so a double tap on a slow connection also counts once.
- 2026-12-29: A tap on a Manual supplier opens its Order page (it opened the settings page with an Order button); a gear at the top opens the settings, for connected suppliers too, where Disconnect moved. Review order (`review-open`), the steppers, Order and generate and Place order are where they were (no Tier 1/2 button moved). Idea: show on the Invoices tab how many orders wait to be taken into stock.
- 2026-12-29: The preview picture of a shared catalog link shows the distributor's logo (it was a blank circle); the public catalog page and its order button are untouched. Idea: preview the card in the app before sharing the link.
- 2026-12-29: Settings in all three apps ends with Delete my account, below everything else; it asks for the password and says what is lost first (no Tier 1/2 button moved). Idea: let a client move the coupons left at one store to a friend before leaving.
- 2026-12-29: Manual suppliers have a Finance tab (what is owed, Log a payment), an Owe label in the Suppliers list and a row on Payments, where Log a payment stands beside Send a payment. Taking a Manual supplier's order into stock also records the pieces that count as owed; its screen and button are unchanged (no Tier 1/2 button moved). Idea: offer "Paid now" right after an order is taken into stock.
- 2026-12-29: Tax invoices (More → Tax invoices, linked from Payments) compares what a store paid with the invoices its suppliers issued. Idea: remind the admin a week before a VAT period ends which suppliers still owe an invoice (issue 167, step 4).
- 2026-12-29: Manual suppliers have a Documents tab, last in the row (no Tier 1/2 button moved). Idea: list halal certificates that run out within a month on Today.
- 2026-12-29: A Manual supplier's Order page shows usual amounts in grey and a star on each item, as a connected supplier's does. The steppers keep their size and place; below 390 px the gaps between star, stepper buttons and number are smaller so + no longer sticks out of the card (Tier 1 stepper, both kinds of supplier). Idea: offer Add all usual on Today on the store's usual order day.
- 2026-12-29: A supplier's settings have a Reminders card (admins only). Nothing on the Order page changed; Telegram group, items and Disconnect keep their order below it. Idea: show today's reminders on Today next to Actions needed.
- 2026-12-29: A Manual supplier's settings have a card to give the real supplier access; it replaces Joined Haydar Store?. The Order page only adds who looks after the list under the name. A distributor's Stores tab shows Lists you look after above its stores, only when there is one. Idea: tell the store once a month which prices its supplier changed.
- 2026-12-29: The supplier's page of a shared list says how many items are linked to its products, with All and To check. No existing button changed. Idea: when the supplier changes a product's price, offer to change it on the shared lists too.
- 2026-12-29: Finance of a Manual supplier that someone looks after starts with "What is owed, agreed by both"; Log a payment and the rest are below it, unchanged. Without access the card is not there. Idea: agree on the amount again at the end of each tax period, next to the tax invoices.
- 2026-12-29: A Manual supplier that someone looks after has a Chat tab between Finance and Documents; the other tabs stay in their order and all fit at 360. Without access nothing changed. Idea: send a photo of a damaged item to the chat straight from Take into stock.
- 2026-12-30: Stock → Near expiry: a batch that may not sell in time has a suggested price and Cut the price below its Write off and Fix date, which did not move. Idea: a printed price tag for the shelf after a cut.
- 2026-12-30: Sales reports → By product has a second row of choices (Most sales, Most profit, Lowest margin, Slow sellers). By day, hour and month are unchanged. Idea: put a slow seller on a price cut straight from its line.
- 2026-12-29: Tax invoices and the Documents tab of a Manual supplier have a folded AI prompt card at the bottom; no button moved. Idea: a prompt that reads a supplier message and fills in the new prices, after the owner agrees.
- 2026-12-30: The order review shows one line above Place order when the supplier set a credit limit: what is left, or how far over. Place order did not move and stays pressable. A store's settings (distributor) have a Credit limit card below its terms. Idea: suggest a limit from how a store pays.
- 2026-12-30: Stock → To order has Prepare the orders above the list: orders by supplier to check and put on the truck. Add to truck, Hide and the rest of the list are unchanged below it. Idea: remember when a person moves an item to another supplier, and suggest that one next time.
- 2026-12-30: A distributor's menu has Delivery route (admins under Selling, staff under Team), and Orders links to it. The Orders list and its buttons are unchanged. Idea: a Delivered button on each stop, with a photo.
- 2026-12-29: The HayPay website's sign-up and Settings each get one small Privacy policy link under everything a person needs there; Create account, Delete my account and Sign out keep their size and place order (no Tier 1/2 button moved). Idea: show a store's own contact on its page for questions about a purchase.
- 2026-12-29: The HayPay phone app has the website's flows on its own screens: Scan opens first, with Pay above the tab bar on Scan and in the basket, and "I have sent it" and the pass as the main thing on theirs (the website is unchanged). Idea: a phone widget that opens Scan at the last store.
- 2026-12-30: A store's menu has Shelves, off until an admin turns it on. The Scan tab and its buttons are unchanged. Idea: show a product's shelf on Scan when the shop records shelves.
- 2026-12-30: The HAYDAR SYSTEMS phone app has the websites' tabs in the same order, with Scan as the raised middle button, and Start / Pause / End shift on Today; pages it does not draw yet are the websites' own (both websites unchanged). Idea: long-press the app's icon to open Scan or Start shift directly.
- 2026-12-29: The HAYDAR SYSTEMS phone app draws Scan itself: Stock in, Log Count, Write off, Sold and Order keep the website's order and wording, and a stock change without a signal is kept and sent once (the website is unchanged). Idea: a short list of the last scanned items, to go back to one without finding its barcode again.
- 2026-12-29: The HAYDAR SYSTEMS phone app draws Stock (Warehouse for a distributor) itself: the tiles, To order with the truck and Stop selling, near expiry, Count and To approve keep the website's order and wording (the website is unchanged). Idea: a count that was started stays on the phone when the app is closed, so a long count can go on later.
- 2026-12-29: The HAYDAR SYSTEMS phone app draws Suppliers, ordering from a supplier's catalog, Review with Place order, and the Truck itself, with the website's order and wording (on the website only the Russian word for a Manual supplier's label changed). Idea: a reminder shortly before a supplier's order-by time when an order is still on the truck.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Handheld checkout's Today, Purchases, Coupons and Refunds; Money arrived · Approve is a full-width button with Reject under it, and asks for the face or finger first (the website's buttons did not move). Idea: a sound on the store's phone when a new transfer arrives while the list is open.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Clients and Messages of Handheld checkout; no button of the website moved. Idea: answer a client's message straight from the notification.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a store's Invoices: Approve delivery is a full-width button on top of the opened invoice, Take into stock under the totals (the website's buttons did not move; its state labels are now translated). Idea: scan the boxes of a delivery while taking it into stock, to see what is missing.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Payments and a supplier's Finance; Confirm and Confirm received ask for the face or finger first (the website's buttons did not move). Idea: fill the amount of a new payment from the bank's message on the phone.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a supplier's Chat and Documents, with Disconnect at the end of Documents (the website's buttons did not move). Idea: remind an admin a month before a shared certificate expires.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Shifts and hours; Start, Pause and End shift stay on top of it and on Today (the website's buttons did not move; its hours are now written in the person's language). Idea: let a Manager copy one person's week plan to another.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a distributor’s Orders: Process, Check and confirm, Record delivery and Complete the Delivery, also on Today (the website’s buttons did not move). Idea: tick the pick list by scanning each product.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Today for stores (approve a delivery, New order, Clients) and distributors (four tiles, then the orders); the website’s buttons did not move. Idea: a small widget with today’s sales on the phone’s home screen.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a distributor’s Stores and one store’s page with its next order (the website’s buttons did not move; Accept and Save there now follow the language). Idea: call the store from the top of its page.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a distributor’s Map, with the same code as HayPay’s map (no website button moved). Idea: mark the stores that already buy from you on the map.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a producer’s Orders board: mark made, and Correct for admins (the website’s buttons did not move). Idea: a gentle sound when the last product of a store is made.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a producer’s Today for admins and employees: tiles, orders due next, ingredients (the website’s buttons did not move). Idea: a tile turns green for a moment when its last waiting item is answered.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws a producer’s Deliveries: record, complete, correct (the website’s buttons did not move). Idea: after “Delivery completed”, offer the next store of the day.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Output for a producer’s employees: save, correct, end the shift after it (the website’s buttons did not move). Idea: offer yesterday’s products first in the list of boxes.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Output for a producer’s admins, with corrections of a person’s day (the website’s buttons did not move). Idea: show on Today who ended a shift without output.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Ingredient orders: Bought, Arrived and checked, Remind again (the website’s buttons did not move). Idea: one press for “everything from this place is bought”.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Ingredients: Ask to order, Change amount, Edit (the website’s buttons did not move). Idea: offer the amount asked for last time.
- 2026-12-30: The HAYDAR SYSTEMS phone app draws Work hours for a producer: Log advance and hourly pay (the website’s buttons did not move). Idea: a note before logging an advance larger than what was earned so far.
- 2026-12-30: The HAYDAR SYSTEMS phone app’s Tasks has a producer’s voluntary and repeating tasks, Edit, reactions and comments (Take photo and finish did not move). Idea: offer the title of a voluntary task logged before.
- 2026-12-30: In the HAYDAR SYSTEMS phone app a supplier’s first tab is called Order, and Disconnect moved from Documents to the gear, as on the website. Idea: show the next order time on the gear page too.
- 2026-12-30: The HAYDAR SYSTEMS phone app approves a transfer, a payment or a person from the message on the phone, always asking once more; the buttons in the app did not move. Idea: a Reject with a ready reason next to Approve.
- 2026-12-30: haydar.store/app and /join links can open the HAYDAR SYSTEMS phone app once its signing fingerprints are set; until then nothing changes. The website's sign-in, join and Today pages did not change. Idea: after signing in on a phone's browser, one quiet line offering the app once it is in the stores.
- 2026-12-30: Settings in the HAYDAR SYSTEMS phone app can remind a person to start their shift when they arrive; Start shift itself did not move and never happens by itself. Idea: the same reminder at the planned time for people who do not allow location.
- 2026-12-30: Stock has a "Not in UP Solution" button beside Needs count, only while suppliers send something the POS has not got; Scan offers Order for a barcode that is only on a Manual supplier's list. Search, the four stock actions, Order and Take into stock stay where they were. Idea: tap a product in that list to show its barcode big, to scan it straight into the POS.
- 2026-12-30: A distributor's Sales reports open on Delivered to stores; what it had before is under Sold on the spot. A store's reports are unchanged, except that every column in the chart is equally wide. Idea: tell a distributor when a store that ordered every week has not ordered for two.
- 2026-12-30: The store page in HayPay has "Order for pickup" on its own line under Shop here and Message, only when the store turned pickup on; those two and the Scan tab did not move. In the store app Payments has a Pickup part and Today a "Needs you" row; Approve and Reject are unchanged. Idea: print a small slip with the name and time for the bag.
- 2026-12-30: The store page in HayPay has "Ask what the store has" on its own line under Shop here and Message, only when the store turned it on; those two and the Scan tab did not move. In the store app Clients has a Wanted part and Today a "Needs you" row. Idea: put a product of the answer straight into an order for pickup.
- 2026-12-30: HayPay's basket has a quiet Pay later link under the Pay note, only in a store that turned it on (flow 9; Pay {amount} did not move). Idea: let the store send a Pay later link for a missed payment it confirmed.
- 2026-12-30: Sales reports has a new line, Bring in a sales file, above the AI prompt; it opens its own page. No Tier 1/2 button moved. Idea: remind the owner on Today when the kiosk's sales have not come in for some days.
- 2026-12-30: HayPay's store page has a Membership card under the coupon balance, only in a store that offers one (Shop here and Message did not move), and member prices show in scan and basket. Idea: tell a member at Pay how much the membership saved them this time.
- 2026-12-30: an hourly check from outside places and cancels a test order (flows 1, 2 and 5 at the API, `scripts/health-check.mjs`). Idea: also press the real Place order button in a browser once a day.
- 2026-12-30: one order now runs from Place order to Approve delivery at 360×640 in Russian, Uzbek, Korean and English (`order-loop.pw.ts`). It found the Russian invoice sliding sideways with its amounts cut off (flow 3, fixed). Idea: the same run for payments (flow 4).
- 2026-12-31: Ordering from a Manual supplier is now a screen of the HAYDAR SYSTEMS phone app, with the same steps as the website: pick quantities, Review, Order and generate, then send the link. The website's own page looks and works as before. Idea: after an order is placed, offer the phone's share sheet straight in the supplier's own chat app.
- 2026-12-31: HayPay's Scan list has − and + around each amount (flow 9; Review and pay and Pay {amount} did not move). Idea: undo for a few seconds after − takes the last one out.
- 2027-01-01: HayPay's Scan has AI manager and Customer support side by side where "Type a barcode instead" was; the camera, the Scanned list and Review and pay did not move (flow 9). A barcode that will not scan is typed to the AI manager, or on Scan itself when the camera cannot be used. Idea: let the AI manager put a product it found into an order for pickup.
- 2027-01-01: Stock lost its explanatory lines and the AI card; a Stock Statistics button sits beside what the stock is worth (flow 7; Stock in or out, Count, the tiles and the list buttons did not move, the list is higher on the screen). Idea: tap a day in the history to see which products moved that day.
- 2027-01-01: HayPay's top bar shows app-only prices in turn with the greeting, and a tap opens a page with all of them; the bar keeps its height, and Scan, the basket and Review and pay are where they were (flow 9). Idea: let the store pick which app-only prices show in the bar.
- 2027-01-01: The proof field of **Send payment** has a Paste button beside it and shows the picked picture under it; the button, its text and its place under the form are the same (flow 4). Idea: read the amount off the pasted receipt and offer it as a grey guess.
- 2027-01-01: While ordering, an item another supplier sells for less has a "Cheaper at …" line under its price, and Suppliers ends with Compare prices; the steppers, Review, Place order and Order and generate are where they were (flow 1). Idea: let the store move an item on the truck to the cheaper supplier with one tap.
