# Order from the Scan screen (owner, 2026-12-17)

**Decision.** The Scan item card has an **Order** button for people who place orders (store
admins, `orders.place`). It opens a sheet that lists every approved supplier selling the scanned
item, cheapest first, with the supplier's name, its product name and the store's own price (tier
and sale applied, the regular price struck through during a sale). A supplier sells the item when
one of its visible products shares a barcode with it in any GTIN form (UPC-A, EAN-13, ...), or
when the store matched that product to the item by hand; a product matched by hand to another item
is left out. For each supplier the person picks a quantity (whole boxes for box products) and:

- **Add to truck** adds it to that supplier's saved order on the truck, keeping its other lines;
- **Add to the order for {date}** adds it to a placed order for that supplier that can still
  change (status placed, delivery today or later, delivery not completed), as a change request
  with the whole new list. The supplier accepts it, or it applies at once when the supplier
  accepts changes automatically.

The sheet also shows what is already on the truck and in each placed order. With no supplier, it
says so. The owner's assistant has the same lookup as the read-only MCP tool `product_offers`.

**Why.** The owner asked to order a scanned item straight from Scan, from each distributor that
sells it, seeing their prices side by side, and to add it to an order that is already placed.

**Where.** `GET /market/products/{id}/offers` (`apps/api/src/market/product-offers.service.ts`),
`apps/market-web/src/components/scan-order.tsx`, `apps/market-web/src/app/app/scan/page.tsx`,
MCP `product_offers`; tests `apps/api/test/api/market/product-offers.test.ts` and
`apps/market-web/e2e/scan-order.pw.ts`; screenshots in `docs/scan-order/`.
