# Paste a copied picture as the proof of a payment (owner, 2027-01-01)

**Decision.** Where a payment proof, a Manual supplier's receipt or a tax invoice is added, a
**Paste** button beside the file field takes the picture or screenshot that was copied. Ctrl+V
works too. The picture is shown under the field before sending, and choosing a file works as
before. In the store and distributor app and in the Bakery app.

**Why.** Owner: "Enable pasting copied image/ screenshot." HayPay's transfer screenshot and the
phone apps already had it. Text that is pasted is left alone, and a browser that cannot read the
clipboard does not show the button. The server checks the file as before.

**Where.** `apps/market-web/src/components/proof-field.tsx` (used in `payments.tsx`,
`own-supplier-money.tsx`, `tax-invoices.tsx`), `apps/web/src/components/proof-field.tsx`
