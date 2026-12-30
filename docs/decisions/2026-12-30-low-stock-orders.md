# Low stock: a notice, and the next orders prepared (owner, 2026-12-30)

**Decision.** The base version of "Auto reorder with low-stock alerts" from the roadmap.

- A store's admins and managers get a notice when items start to run out: once a day at most, between
  8:00 and 20:00 in the store, and only when something new is on the list since the last notice
  (after a week it may say the same items again). It opens Stock → To order. It can be turned off
  like every other notice. A store that never stocked anything in gets none.
- **Prepare the orders** on To order shows the whole list as orders by supplier. Each item comes from
  the supplier it was last ordered from in the last 90 days; else from the cheapest per piece. The
  screen says which of the two it was. Connected and Manual suppliers both count.
- What is already on this person's truck, or in an order that has not arrived, is taken off first.
  An order more than 7 days past its day no longer counts as coming.
- Every amount can be changed or left out. **Put on the truck** adds them to what is waiting there and
  lists the orders to open, check and place. Nothing is ordered by itself.
- The owner's assistant can do the same: `suggested_orders`, `truck_orders`, `save_truck_order`. It
  cannot place the order.

**Why.** The roadmap: "shops notice empty shelves too late". The owner's standing rule: a guess "never
saves on its own".

**Where.** `apps/api/src/market/order-suggestions.ts`, `order-suggestions.service.ts` (job
`stock-low`), `GET /market/order-drafts/suggested`, `apps/market-web/src/components/prepare-orders.tsx`,
screenshots in `docs/low-stock/`.
