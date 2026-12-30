# What is owed carries over once both sides confirm it (owner, 2026-12-29)

**Decision.** When a supplier looks after a store's page, both can agree on what was owed at the end
of a day.

- Either side names the amount. The other confirms it or answers with another amount, which takes
  the place of the first. Nobody can confirm their own amount.
- Until both said the same, nothing changes in any record.
- Then the store's own record starts from that amount the next morning, unless it already comes to
  it. Its orders, payments and receipts all stay.
- The store starts from its own number, marked as such, and sends it by a tap. When the supplier's
  amount is different from its own record, the store sees both before it confirms.
- The supplier sees only the amounts named here, never the store's payments or its own count.
- Admins only on both sides, not a store's Managers. Every step is audited.

**Why.** From the approved plan (issue 167): "What you owe carries over only after both of you
confirm the amount."

**Where.** `apps/api/src/market/supplier-balance.service.ts`, table `supplier_balance_agreements`,
`apps/market-web/src/components/balance-agreement.tsx`.
