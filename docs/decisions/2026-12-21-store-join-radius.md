# Clients connect to a store by being inside it, within 40 m (owner, 2026-12-21)

**Decision.** A HayPay client is connected to a store automatically when HayPay finds them inside
it. "Inside" now means within the store's own radius of its pin: **40 m by default**. Each store's
admin can change it in Checkout → Setup → "Connect clients within (metres)", from 20 to 500 m.
The change is audited as `checkout_settings.update`.

The location is checked:

- **when the client opens the Map tab** (new);
- **when the client opens Scan** (as before).

It is read once on each open, never in the background. In a store that uses HayPay:

- the client is connected by themselves (audited as `store_client.join`, source "location");
- the store becomes their current store;
- the Map tab says "You are at {store}. You are now connected to it, so you can scan here."

The same radius decides "inside the store" for stores that let clients scan only inside.
Before this, both used a fixed 100 m. When stores' radii overlap, the nearest store the client is
inside wins. Guests are not connected: HayPay has no account for them yet.

**Why.** Owner: "I want users clients to be connected to the store automatically when they are
inside the store by geolocation. For that connection, make the radius 40m (and make it editable by
store)".

**Where.**

- **Migration** `20270214100000_client_join_radius` (additive): `checkout_settings.join_radius_m`
  INTEGER NOT NULL DEFAULT 40.
- **API:**
  - `apps/api/src/checkout/{core,checkout.schemas,checkout.service}.ts`: `joinRadiusM`.
  - `apps/api/src/client/client.service.ts` (`here`): each store's own radius.
- **Store app:** `apps/market-web/src/app/app/checkout/page.tsx` (Setup).
- **HayPay:** `apps/client-web/src/app/app/stores/page.tsx` (`useJoinHere`), with texts in Scan.
- **Contract:** `packages/contracts/openapi.yaml`.
- **Tests:** `apps/api/test/api/haypay-here.test.ts`, `apps/market-web/e2e/join-radius.pw.ts`.
- **Screenshot:** `docs/store-join-radius/setup-radius.png`.

**Note.** Indoors a phone's location can be 20–50 m off. If clients standing in a store are not
connected, the store can raise its radius.
