# Pre-order and pickup in HayPay (owner, 2026-12-30)

**Decision.** The base version of "Pre-order and pickup, then delivery" on the roadmap. Pickup only.

- A store turns it on in Handheld checkout → Payments → **Pickup** (`checkout.manage`). It is off until
  then, and nothing about it shows to clients.
- On the store's page in HayPay a client taps **Order for pickup**, chooses products and how many, a day
  and a time (15 minutes to 7 days ahead) and may add a note. Only what the store already shows to
  clients can be ordered: the Menu, New products and App prices.
- No money moves when ordering. At the store the client taps **I'm at the store, pay**: the order goes
  into the basket and is paid as any other basket, at the prices of that moment.
- The store marks an order **Ready**, then **Handed over**, or declines it with a reason. The client
  gets a message each time, and can cancel before picking it up.
- A client has at most 5 open orders at a store. An order does not hold or change stock.
- Every answer and change of the switch is in the audit log.
- The owner's assistant has `pickup_orders` and `answer_pickup_order`.

**Why.** The owner asked for "the base version of systems that we planned in the future development
plans". Paying at pickup uses the checkout that is already there, so no refund is needed when something
is sold out.

**Where.** `apps/api/src/checkout/pickup-orders.service.ts`, `/client/pickup-orders`,
`/checkout/pickup-orders`, `pickup_orders`, `pickup_order_lines`, `checkout_settings.pickup_enabled`,
`apps/client-web/src/app/app/stores/[storeId]/pickup/`, `apps/market-web/src/components/pickup-orders.tsx`,
screenshots in `docs/pickup-orders/`. Delivery is not built.
