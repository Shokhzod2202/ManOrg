# A store disconnects a supplier; old records stay (owner, 2026-12-22)

**Decision.**

- **Who and where.** A store admin can disconnect a connected supplier from the bottom of that supplier's page.
- **What stops.** The link gets the new status `disconnected`. Everything that needs an approved link stops for it: the catalog, ordering, reminders, order prompts and chat.
- **What stays.** The supplier leaves the Suppliers tab. On **Find suppliers → Disconnected** a tap opens a read-only page with its Invoices and Finance tabs, plus **Connect again**, which sends a normal application.
- **Money keeps working.** The money screens accept a disconnected link for both sides, so what is owed is still visible and can be settled.
- **Refused while an order is open.** Disconnect returns 409 while an order for today or later is placed and not delivered.
- **Recorded and told.** The change is audited, and the supplier's admins get `supplier.disconnected` (Settings → Notifications, Partners).

**Why.** Owner: "Disconnecting Suppliers, so that they don't show in Suppliers tab, but still be accessible for old records in Find Suppliers page."

- A new status is fail-safe: every flow that checks for an approved link stops on its own, so no new order or reminder goes out by mistake.
- Only the screens that show old records were opened up to it.
- Orders, deliveries and invoices belong to the store–supplier pair, not to the link, so nothing has to move.

**Where.**

- Migration `20270222100000_supplier_disconnect`: additive. It adds the enum value and the `disconnected_at` / `disconnected_by` columns.
- API: `apps/api/src/market/supplier-links.*` and `apps/api/src/finance/finance.service.ts` (`pair`, `contractorsOf`).
- Notice: `apps/api/src/notifications/catalog.ts`.
- Store app: `apps/market-web/src/app/app/distributors/[id]/page.tsx` and `apps/market-web/src/app/app/suppliers/page.tsx`.
- Tests: `apps/api/test/api/market/supplier-disconnect.test.ts`.
