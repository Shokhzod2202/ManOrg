# App-only prices take turns with the greeting in HayPay's top bar (owner, 2027-01-01)

**Decision.** On Scan and on a store's page, HayPay's top bar shows the greeting and the store's
name first. After 6 seconds it changes to one product at an app-only price, with a SALE tag, how
much is off and the old price, then to the next one every 6 seconds. The greeting comes back after
every four products. Tapping a product opens a page with every app-only price of that store: price,
old price, percent off, the amount saved, and that these prices hold only when paying with HayPay.
Guests see both. The website and the phone app work the same way.

- The products are the app-only prices the store already sets in Checkout; there is no new setting.
  A product appears only when its app price is really below the shelf price, and the percent is
  rounded down. The biggest cut comes first.
- No app-only price below the shelf price: the top bar stays as it was.
- The bar keeps its height and its buttons, so nothing below it moves. It waits while it is touched
  and stops in the background. A phone set to reduce motion gets a plain fade.

**Why.** Owner: "after 5-7 seconds, it should update and show promoted app only price of certain
products with "SALE" tag", "one product at a time", and "Animations should be very pleasant to the
eyes."

**Where.** `apps/client-web/src/lib/deals.ts` (shared with the phone app),
`apps/client-web/src/components/deal-rotor.tsx`,
`apps/client-web/src/app/app/stores/[storeId]/deals/page.tsx`,
`apps/haypay/src/parts/deal-rotor.tsx`, `apps/haypay/app/store/[storeId]/deals.tsx`
