# The assistant can do the supplier paperwork (owner, 2026-12-29)

**Decision.** The owner's own AI assistant gets eight tools for suppliers: what is owed
(`manual_supplier_balances`), payments (`manual_supplier_payments`, `log_manual_supplier_payment`,
`change_manual_supplier_payment`), tax invoices (`tax_invoices`, `add_tax_invoice`) and business
details (`manual_supplier_details`, `set_manual_supplier_details`).

- They use the same endpoints, permission checks and audit as a person. There is no tool that takes
  a payment or a tax invoice away; a person does that in the app.
- Nothing is saved twice: a payment needs its own key, a tax invoice its Hometax approval number.
- The assistant does not set the starting balance, give a supplier access or confirm what is owed.
  Those are statements to someone about money, so a person makes them.
- Files are attached in the app; the connector carries none.
- Money is in the area "Payments and reports". A connection limited to "Orders and deliveries" does
  not see what the store owes, pays or is invoiced.
- Tax invoices and a Manual supplier's Documents each have a ready prompt at the bottom.

**Why.** The owner's standing rule in `CLAUDE.md`: "Every complex or repetitive job should be doable
by the owner's own AI assistant."

**Where.** `apps/api/src/mcp/tools.ts`, `apps/api/src/agents/scopes.ts`,
`apps/market-web/src/lib/ai-prompts.ts`.
