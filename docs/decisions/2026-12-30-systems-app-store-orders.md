# A distributor's store orders in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws a distributor's Orders itself, with the website's rules.

- New orders are on top with Process, then open orders, then the history by store and week. Admins have the same list on Today, under the changes stores asked for.
- An order shows where it is and one large button for the next step: Start processing, Check and confirm, Complete the Delivery. The other tools are equal tiles under it.
- Completing asks once, "Have you completed the delivery?". A changed amount needs a reason when confirming. The invoice uses the delivered amounts.
- Ticks in the pick list stay on the phone; the server does not get them. Copying opens on the kind the person copies most.
- Every step needs a connection. The lists show the last copy without one.

**Why.** The owner approved the native app plan: orders and order processing inside the app for distributors.

**Where.** `apps/systems/src/pages/orders.tsx`, `apps/systems/src/parts/selling/`; stages, next step and history shared with the website in `apps/market-web/src/lib/seller-rules.ts`.
