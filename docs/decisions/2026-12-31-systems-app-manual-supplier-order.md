# Ordering from a Manual supplier in the HAYDAR SYSTEMS phone app (owner, 2026-12-31)

**Decision.** The app draws a Manual supplier's Order tab itself, with the website's rules and wording.

- Tapping a Manual supplier in Suppliers opens ordering, as on the website: search or scan, categories, starred first, box or piece, usual quantities in grey, Repeat last order, and the pill that opens the review.
- The review shows the pickup day, the POS warning on each line, and the total of priced items. "Order and generate" places the order; the sheet then shows its link, with Copy and the phone's own share sheet.
- An order is kept on the phone as it is built and can be saved on the truck, like one to a connected supplier.
- Chat opens in the app while the real supplier looks after the page. Invoices, Finance, Documents, Supplier settings, and changing a placed order open on the website, already signed in, until the app draws them.

**Why.** The owner asked to "finish the Haydar Systems native app too". This was the last page of the daily ordering work the app did not draw.

**Supersedes.** "Manual suppliers' own pages" in the last point of 2026-12-29-systems-app-ordering, for the Order and Chat tabs.

**Where.** `apps/systems/src/pages/own-supplier.tsx`, `apps/systems/src/parts/order/own-catalog.tsx`, `own-row.tsx`, `own-review.tsx`, `bits.tsx`; rules shared with the website in `apps/market-web/src/lib/own-order.ts`.
