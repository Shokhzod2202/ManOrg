# Public Manual suppliers that other stores can add (owner, 2026-12-22)

**Decision.** On a Manual supplier's page, a store admin can tap **Make public**, after a confirm.
Being public means:

- any store can find the supplier by name under Find suppliers, in "Manual suppliers shared by
  other stores";
- the result shows the name, phone, note, item count and the owner store's name;
- prices and orders are never shown;
- **Stop sharing** hides it again at once.

**Add to my suppliers** makes the finder's own copy:

- a Manual supplier with the same name, phone and note, plus its items;
- each item becomes one of the finder's own items: one they already have with the same barcode,
  else a new item with the name, barcodes, box size, pack size and a copy of the picture;
- how it is ordered (box of N or piece) comes along, but prices do not (each store has its own);
- the copy is the finder's alone, so later changes on either side never reach the other.

It is refused when the store already added it (409 ALREADY_ADDED) or has a supplier with that name
(409 NAME_TAKEN). It is audited as `custom_supplier.add_public` and `product.create`, and copies at
most 300 items.

**Why.** The owner asked: "Enable making public my manual suppliers so that my other organization
or my friend's organization can set it up easily just by searching and adding that public manual
Supplier to their suppliers tab." The owner confirmed (2026-12-22) that the added supplier is a
copy. This reverses the 2026-12-13 rule "a Manual supplier never shows in search", for suppliers
made public only. Off by default, because sharing is the owner's choice.

**Where.**

- Migration `20270222130000_public_manual_suppliers` adds `is_public`, `public_at` and
  `copied_from_id`, plus the row-level policy `public_listing` (SELECT only, for public and active
  suppliers; writes stay tenant-only). The items are read by the server inside the owner's
  organization only.
- API: `apps/api/src/market/public-suppliers.service.ts` and `.controller.ts`, and
  `custom-suppliers.service.ts` (`public` on PATCH).
- Web: `apps/market-web/src/components/public-suppliers.tsx` (`SharedSuppliers`, `ShareSupplier`).
- Tests: `apps/api/test/api/market/public-suppliers.test.ts` and
  `apps/market-web/e2e/public-suppliers.pw.ts`.
