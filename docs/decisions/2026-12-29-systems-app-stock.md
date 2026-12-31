# Stock in the HAYDAR SYSTEMS phone app (owner, 2026-12-29)

**Decision.** The app draws Stock for stores and Warehouse for distributors itself, with the website's lists, tiles, buttons and rules: Stock, Near expiry, Count and To approve.

- The lists open as at the last sync when there is no signal, with the time shown.
- A write-off and a count are kept on the phone without a signal and sent once each. In a count, missing units booked as Write off or Sold are sent before the count itself, so the count then matches; if the count is refused they are not booked a second time.
- Approving a count, a correction, the right expiry date of a batch, and Stop selling / Sell again need a connection.
- An admin's Save count asks once, showing how many items were counted and how many differ, because the button sits over the list.
- "Order enough for" opens on what the person usually picks (`stock.cover`), the same record as on the website, and stays off when Smart defaults are off.
- Expiry alert settings are set once, so they open on the website, already signed in.

**Why.** The owner approved the native app plan: Stock opens as at the last sync with the time shown, and Stock in, Sold, Write off and Log Count are sent later, once each; rare office pages open the website signed in at first.

**Where.** `apps/systems/src/pages/stock.tsx`, `apps/systems/src/parts/stock/`, `apps/systems/src/lib/habit.ts`; rules shared with the website in `apps/market-web/src/lib/stock-lists.ts`.
