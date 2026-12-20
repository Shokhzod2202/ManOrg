# Fix a batch's expiry date (owner, 2026-12-19)

**Decision.** A batch (stock lot) whose expiry date was logged by mistake can have its date fixed.
Each batch on Stock → Near expiry, and each batch in a stock item's details, has a **Fix date**
button. It opens a date field filled with the current date. Save shows old → new and saves only the
date: the quantity and the stock movements stay. Expiry alerts for the batch start again from the
new date. Anyone who can move stock (`market.stock.move`: employees and admins) may fix it, because
they are the people who log the date when goods come in. Every fix is audited
(`stock_lot.expiry`, with the old date, the new date, who and the reason). The request sends the date the
person saw; if someone changed the batch in between, the fix is refused (409 `LOT_CHANGED`). The
owner's assistant can do the same with the MCP tool `fix_batch_expiry`. No migration.

**Why.** The owner: "Sometimes workers log expiry date with mistake and it shows expired even
though item has more expiry days." Writing the batch off and taking it in again would have
falsified the stock history; changing only the date keeps it true. The audit row keeps a record,
so a fix cannot quietly hide goods that really expired. If the owner wants fixes to be admin-only,
the permission can change to `market.stock.adjust`.

**Where.** `PUT /market/stock/lots/{id}/expiry` (`apps/api/src/market/inventory.*`),
`apps/api/src/mcp/tools.ts`, `apps/market-web/src/components/near-expiry.tsx` (`FixExpiry`),
`apps/market-web/src/app/app/inventory/page.tsx`, tests in
`apps/api/test/api/market/near-expiry.test.ts` and `apps/market-web/e2e/near-expiry.pw.ts`.
