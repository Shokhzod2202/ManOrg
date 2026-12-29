# Orders to a Manual supplier use the supplier's own product names (owner, 2026-12-29)

**Decision.** Issue 164. An item on a Manual supplier's list can carry the supplier's own name for it
(`supplierName`, optional). The supplier page and the Order page show that name first, with "Your
name: …" in small under it, and search finds both. New orders keep it on their lines, so the
review, the invoice, the order link and the Telegram posts carry it; the link never shows the
store's name for the item. The store's order page and its receive list show the store's name in small,
so goods go to the right item. Empty means the store's product name, as before. Orders already placed
keep the names they went out with, unless the store changes the order. The store's product, its barcode, stock and selling are not changed.
Turning a connected supplier into a Manual one keeps that supplier's product names, and a copy of
a public Manual supplier takes its names along.

**Why.** The owner: "Use the names of the Supplier's Catalog … otherwise supplier may not recognize
their name."

**Where.** `custom_supplier_items.supplier_name`, `custom-suppliers.service.ts`,
`custom-supplier-orders.service.ts`, `supplier-links.service.ts`, `public-suppliers.service.ts`,
`lib/own-items.ts`, `product-card.tsx`, `suppliers/own/[id]/`.
