# Scan in the HAYDAR SYSTEMS phone app (owner, 2026-12-29)

**Decision.** The app draws Scan itself, for stores and distributors, with the website's buttons, wording and rules.

- The phone keeps the organization's items with their barcodes and prices, and the last stock numbers. A scan shows its item from them at once, also without a signal; the server is asked at the same time and its answer replaces the phone's.
- Stock in, Log Count, Write off and Sold are kept on the phone when there is no signal and sent once each, with a key the server remembers (`docs/decisions/2026-12-29-stock-change-once.md`). The item says when changes of it still wait, because the number shown does not have them yet. A count sets the stock at the moment it reaches the server.
- Order needs a connection: prices and what is already ordered must be the latest.
- An expiry date is typed with the number keys, with the dashes put in by themselves, or picked on the phone's own calendar.
- A client's purchase pass fills the screen green or red. It always needs the server's answer.

**Why.** The owner approved the native app plan: scanning a barcode shows product, price and last stock offline, and Stock in, Sold, Write off and Log Count are sent later, once each.

**Where.** `apps/systems/src/pages/scan.tsx`, `apps/systems/src/lib/shelf.ts`, `apps/systems/src/lib/stock.ts`; rules shared with the website in `apps/market-web/src/lib/offers.ts`.
