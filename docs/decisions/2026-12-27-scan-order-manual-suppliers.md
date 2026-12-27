# Manual suppliers in Scan's Order, and on the truck (owner, 2026-12-27)

**Decision.** Order on the Scan card (and the same sheet in Stock) also lists the store's Manual suppliers that have the item on their list, together with the connected suppliers, cheapest per piece first and those with no price last. Amounts are in what that supplier sells by, boxes or pieces. For each one:

- **Add to truck** keeps the item on the truck, which now holds Manual suppliers' orders too. The truck's Continue and Place order open that supplier's order filled in. Leaving the order page with a changed order keeps it on the truck; placing it takes it off.
- **Add to the order for {date} (#n)** adds it at once to an order already placed for a pickup today or later, the same change as on the order's own page, so a connected Telegram group gets the changed order. What the supplier said about the other lines stands. An order with an item since taken off the list, or one the supplier has none of, is not offered here and is changed on its own page.

Archived suppliers, and those moved to a Haydar account, are not listed.

**Why.** The owner scanned an item that was on a Manual supplier's list and the sheet said no supplier sells it: the lookup of 2026-12-17 read connected suppliers only.

**Where.** `apps/api/src/market/product-offers.service.ts` (`manual` in `GET /market/products/{id}/offers`), `apps/api/src/market/order-drafts.service.ts`, `apps/market-web/src/components/scan-order.tsx`, `apps/market-web/src/app/app/suppliers/own/[id]/order/page.tsx`, `apps/market-web/src/lib/truck.ts`. No migration: a truck order stores the Manual supplier's id in `order_drafts.supplier_org_id`, which has no foreign key. Tests in `product-offers.test.ts` and `e2e/scan-order.pw.ts`; pictures in `docs/scan-order-manual/`.
