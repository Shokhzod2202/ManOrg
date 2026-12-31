# Handheld checkout in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws Handheld checkout's Today (money of the day, Needs you, transfers to check, history), Purchases, Coupons and Refunds, with the website's tabs, rules and wording.

- Approving a transfer, approving one that was rejected, and a refund first ask for the face, finger or phone code. One yes covers the next two minutes, so several transfers in a row ask once. A phone with no screen lock has nothing to ask with; the server checks the person's permission either way.
- Rejecting, ticking "Found it" and "Looks right" do not ask: they move no money.
- All of it needs a connection. Without a signal the last lists show with their time, and nothing is approved later by itself.
- New transfers appear by themselves while the list is open (every 15 seconds).
- Bank SMS, Clients, Messages and Setup open on the website, already signed in, until the app draws them.

**Why.** The owner approved the native app plan: face or fingerprint before approving money, and approving payments, refunds and coupons only with a connection.

**Where.** `apps/systems/src/pages/checkout.tsx`, `apps/systems/src/parts/checkout/`, `prove` in `packages/app-native/src/lock.ts`; lists and wording shared with the website in `apps/market-web/src/lib/checkout-lists.ts` and `coupon-lists.ts`.
