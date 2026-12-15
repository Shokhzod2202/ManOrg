# Messages and the basket share the Scan bar (owner, 2026-12-15)

**Decision.** The store chat and the basket use the same top bar as Scan: the store logo (the HayPay lockup when the store has none), “Hello, {name}”, the store name, and the message and cart buttons. The button for the page you are on is green with a gold ring. A green back chevron sits to the left of the logo (basket returns to Scan, chat returns to that store). Both pages light the Scan tab, because that is the store you are shopping. A store’s own page stays under Stores.

**Why.** Those two screens had a separate header: an empty square, a back mark and the store name, and they lit different tabs.

**Where.** `apps/client-web` `AppBar`, `src/lib/tabs.ts`, the store chat and the basket.
