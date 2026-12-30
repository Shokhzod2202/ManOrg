# Items of a shared list are linked to the supplier's own products (owner, 2026-12-29)

**Decision.** When a supplier looks after a store's list, each item is linked to its own product.

- The same barcode, counting the same number of pieces, links by itself. Nothing is stored for it,
  so items added later link too.
- What is left is under To check. A close name of the same size is asked about (Same item / Not
  this) and never linked by itself. Otherwise the supplier picks one of its products (Link) or adds
  the item to them (Add as new).
- What a person said wins over the barcode, and can be changed.
- Add as new makes a hidden product with no price, so the price agreed with this store is not shown
  to other stores by accident.
- A linked item offers the supplier's own price. It fills the box; Save is still a tap.
- The links are the supplier's own rows. The store's page does not change and the store never sees
  them.

**Why.** From the approved plan (issue 167): "Each item is linked to their product by barcode. One
they do not have yet stays on your list, and they are asked to link or add it."

**Where.** `apps/api/src/market/item-match.ts`, `supplier-access.service.ts`, table
`shared_item_links`, `apps/market-web/src/app/app/customers/shared/[id]/page.tsx`.
