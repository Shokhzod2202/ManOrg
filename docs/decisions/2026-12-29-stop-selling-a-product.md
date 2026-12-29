# A store stops selling a product from the stock lists, and stocking in or counting sells it again (owner, 2026-12-29)

**Decision.** In a store's Stock tab, every line has a small button to stop selling that product. It
then leaves To order, Running out, Out of stock, Not selling, Needs count and the plain list, and the
numbers on the tiles. The line stays where it was tapped, with Sell again, until another list is
opened. "Stopped selling" beside Needs count lists all of them, each with Sell again; a search finds
them too.
Stocking a product in sells it again by itself: from Scan, by hand, from a delivery (Auto Stock In
too) or from a Manual supplier's order. So does logging a count above 0, also when the count still
waits for approval. A count of 0 leaves it stopped, because there is none to sell.
Nothing else about the product changes: its stock, worth, price and history stay, it can still be
scanned and sold, and it still shows as expiring while some is on the shelf. Store admins and managers
can do it, and each change is audited. Distributors do not have it: they hide a product from their
catalog instead.

**Why.** The owner: "put a button for every product to make the product hidden from here for those
that we are no longer selling. When we again want to sell those products, then we turn them on as
selling again later. Plus, when we stock in or log count from scanner, it should automatically be as
"Selling" again."

**Where.** `products.selling_stopped_at`, `PUT /market/products/{id}/selling`, `selling.ts`,
`catalog.service.ts`, `stock-status.service.ts`, `inventory.service.ts`, `auto-receive.ts`,
`custom-supplier-orders.service.ts`, the `set_product_selling` assistant tool,
`app/inventory/page.tsx`, `stock-line.tsx`, `stock-status.tsx`.
