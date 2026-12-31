# Orders on their way and invoices in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws a store's Invoices page and a supplier's Invoices tab.

- Orders on their way come first, with Request a change. Invoices follow, one per delivery: approve the delivery, take it into stock or back out, ask for a correction, answer one.
- The PDF opens the phone's share sheet, to save or send it.
- The last invoices and orders read show without a signal, with their time. Every change here needs a connection.
- The invoice number is inside the opened invoice, not in the list, where it broke across two lines.
- Who may do what is decided by the server, as on the website: a Manager sees no paid or owed amounts.
- On the website too: Paid, Unpaid, Sent, Confirmed and the other states now follow the chosen language (they were always English), a changed order line says Increase or Decrease, and an invoice says Supplier where Korean said "start" and Uzbek "from".

**Why.** The owner approved the native app plan: suppliers and ordering inside the app, with lists that open as at the last sync.

**Where.** `apps/systems/src/pages/invoices.tsx`, `apps/systems/src/parts/invoices/`; rules shared with the website in `apps/market-web/src/lib/invoice-rules.ts`, `delivery-rules.ts` and `take-in.ts`.
