# A supplier's chat and documents in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** All five tabs of a supplier's page are now drawn by the app.

- Chat sends words and photos, as on the website. The supplier's name and the tabs step aside while the keyboard is up.
- Documents shows the supplier's details and papers, the store's own details at that supplier, and the store's own papers. A phone number calls, a picture opens in the app, a PDF in the phone's reader.
- "Manage this supplier myself" and "Disconnect this supplier" are at the end of Documents; each asks once more. The website keeps them under every tab.
- A disconnected supplier opens for its old invoices and payments, with "Connect again".

**Why.** The owner approved the native app plan: suppliers and ordering inside the app.

**Where.** `apps/systems/src/parts/partner/`, `apps/systems/src/pages/supplier.tsx`; lists and rules shared with the website in `apps/market-web/src/lib/partner-docs.ts`.
