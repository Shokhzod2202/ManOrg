# Suppliers' items stand apart from the store's products (owner, 2026-12-30)

**Decision.** The app never makes a store's products by itself. A Manual supplier's items have their
own name, barcodes, product code, picture, unit, box size, prices and category, and need no product
of the store.

- An item is linked to a product only when exactly one of the store's products has its barcode, or
  when a person links it. No barcode, a barcode shorter than 8 characters, or one that two products
  have: no link. A product added later with that barcode is linked then.
- Adding, importing, changing or linking an item never changes a product. Adding another store's
  public supplier makes no products either.
- An item without a product is on no stock list, count or value. It is listed, ordered, shared,
  scanned to order and received as before. Receiving it counts what is owed and moves no stock.
- A price list goes in with one import, by hand or by the owner's AI assistant. Sent twice, it
  changes nothing.
- The store writes down its POS (Stock, at the bottom), such as UP Solution. What suppliers send that
  the POS has not got then says "This product isn't registered in the POS (UP Solution)" in the order
  review, on the order and where it is received. Stock has a list of them. The warning goes once the
  product is registered and synced.
- What the POS has is what its sync reports. Until the first report, a product counts as registered
  when it has a price, or stock that did not come from a Manual supplier's order.
- With a POS, taking in a connected supplier's delivery makes no new products; what the POS has not
  got is left out of stock.
- Products that were made only for a supplier's list are taken out of stock by a separate script. It
  only reports unless told to write, is never part of a deployment, deletes nothing, and leaves
  alone every product with a sale, a stock movement or any other use. The owner approves each run.

**Why.** The owner's issue 209: "haydar.store must never create store products by itself, and Manual
Supplier catalog items must not add to or change stock products."

**Supersedes.** In `2026-12-22-public-manual-suppliers.md`: "each item becomes one of the finder's own
items". With a POS set, also the choice of 2026-12-09 to add a delivered product as a new item.

**Where.** Migration `20270225445000_supplier_items_without_product` (only adds; two columns may now
be empty), `apps/api/src/market/` (`item-link.ts`, `pos-status.ts`, `pos-products.service.ts`,
`custom-suppliers.service.ts`, `supplier-only-cleanup.ts`), `apps/api/scripts/supplier-only-products.ts`,
`apps/market-web/src/app/app/inventory/unregistered/page.tsx`. Pictures: `docs/supplier-items-alone/`.
