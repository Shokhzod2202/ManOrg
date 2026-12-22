# Turn a connected supplier into a Manual supplier (owner, 2026-12-22)

**Decision.** At the end of a connected supplier's page, a store admin can tap **Manage this
supplier myself**. After a confirm, a Manual supplier is made in one step:

- its name and phone are the supplier's;
- its list holds every supplier item the store already matched to one of its own items, by hand
  (remembered matches) or by the same barcode;
- each line keeps how the supplier sells it: by the box of N, or by the piece;
- each line takes the store's regular price there now (the store's tier, not a sale price), per
  box or per piece.

Then the supplier is disconnected exactly as with Disconnect:

- it is refused while an order is open, and nothing is made;
- old invoices and money stay readable for both sides;
- the supplier's admins are told.

If an active Manual supplier already has that name, the store is asked to pick another
(409 NAME_TAKEN). The Manual supplier remembers the Haydar supplier it was made from
(`custom_suppliers.source_org_id`). It is audited as `custom_supplier.from_supplier` and
`contractor_link.disconnect`. The store lands on the new Manual supplier with a note saying how
many items came along.

**Why.** The owner asked: "Turning Connected Suppliers to manual suppliers so that I can manage my
suppliers if they stop supporting our system. So that I can control their products and catalog as
a manual supplier." Copying only items the store already sells keeps the list small and correct:
Manual supplier items must be the store's own items.

**Where.** Migration `20270222120000_custom_supplier_source`.
`apps/api/src/market/supplier-links.service.ts` (`toManual`, and `openLink` and `close`, now
shared with `disconnect`). `POST /market/suppliers/{id}/to-manual`. On the web,
`apps/market-web/src/app/app/distributors/[id]/page.tsx` (`Disconnect`) and
`app/app/suppliers/own/[id]/page.tsx` (`?copied=` notice). Tests:
`apps/api/test/api/market/supplier-to-manual.test.ts` and
`apps/market-web/e2e/supplier-to-manual.pw.ts`.
