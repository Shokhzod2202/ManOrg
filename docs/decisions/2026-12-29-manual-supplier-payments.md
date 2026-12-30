# What a store owes its Manual suppliers (owner, 2026-12-29)

**Decision.** Issue 167, second step. A Manual supplier has a Finance tab, for store admins only (not
Managers, like payments to a connected supplier). It shows what the store owes:

    starting balance + orders taken into stock − payments logged

- **Starting balance.** The store picks a day and what was owed that morning (or what the supplier
  owed the store). Nothing is worked out before that, so old orders that were paid long ago never
  show as a debt. It can be changed later.
- **Orders** count on the day they are taken into stock, for the pieces that really came at the
  order's price. An order never taken in adds nothing. Correcting the invoice's quantity or price
  afterwards changes what is owed; the stock stays. Items without a price are not counted, and the
  screen says how many.
- **Payments** are logged by the store: amount, day (also in the past, back to the start), bank
  transfer, cash, card or another way, a note and a receipt. They count at once. A payment can be
  edited or removed; a removed one stays in the list, marked, and can be put back.
- The Suppliers list shows "Owe" for Manual suppliers too, and the Payments page includes them in the
  total and logs payments to them.
- How the store usually pays is learned as a smart default and stays visible and changeable.

**Why.** The owner approved the plan on 2026-12-29, with "Yes" to counting a delivery as owed when it
is taken into stock, and said: "I will add my every payment and at the end log their Hometax invoices
and see the difference at the end of the tax period." Comparing with tax invoices is the next step.

**Where.** `apps/api/src/market/custom-supplier-money.*`, table `custom_supplier_payments`,
`custom_suppliers.money_from` and `opening_balance`, `custom_supplier_order_lines.billed_pieces`,
permission `market.customSuppliers.money`, `apps/market-web/src/components/own-supplier-money.tsx`.
