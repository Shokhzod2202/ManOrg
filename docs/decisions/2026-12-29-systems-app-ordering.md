# Suppliers and ordering in the HAYDAR SYSTEMS phone app (owner, 2026-12-29)

**Decision.** The app draws the Suppliers list, ordering from a connected supplier's catalog, New order and the Truck itself, with the website's rules and wording.

- An order is kept on the phone as it is built, also without a signal or when the app closes. Leaving asks once: Save on truck, Discard or Keep ordering. Opening another page from it saves it on the truck by itself.
- Without a signal, Save on truck keeps the order on this phone. The Truck page shows it as "On this phone", and it goes on the truck when the person saves it again with a signal. It is never placed by itself.
- Placing an order, changing a placed one and Auto Stock In need a connection.
- Usual quantities show grey and are part of the order only after a tap, as on the website, and stay off when Smart defaults are off.
- A supplier's Invoices, Finance, Chat and Documents, Manual suppliers' own pages, Find suppliers and Standing orders open on the website, already signed in, until the app draws them.

**Why.** The owner approved the native app plan: building an order works offline, and placing it needs a connection.

**Where.** `apps/systems/src/pages/suppliers.tsx`, `supplier.tsx`, `truck.tsx`, `apps/systems/src/parts/order/`, `apps/systems/src/lib/order-draft.ts`; rules shared with the website in `apps/market-web/src/lib/order-lines.ts`, `supplier-sort.ts` and `sell-unit.ts`.
