# HayPay: + on scanned items (owner, 2026-12-31)

**Decision.**

1. On HayPay's Scan tab each item under **Scanned** has − and + around its amount, as in the
   basket. + adds one more without scanning the item again. The website and the phone app do the
   same.
2. Quick taps count up one by one: each asks for one more than the newest basket holds, so a tap
   sent again after a lost answer never adds twice.
3. A weighed pack still has only −, as decided on 2026-12-10: each pack has its own weight and
   price, so the next one is scanned.
4. One item can go up to 999, the server's limit, as in the basket.

**Why.** The owner asked for "plus button for scanned products(added products) so that user can
just add instead of scanning again. Now it has only minus button".

**Where.** `apps/client-web/src/lib/one-more.ts` (the rule both apps read),
`apps/client-web/src/app/app/scan/page.tsx`, `apps/client-web/src/app/client.css`,
`apps/haypay/app/(tabs)/scan.tsx`. Tests in `apps/client-web/src/lib/one-more.test.ts` and
`apps/client-web/e2e/flow.cjs`. The API did not change.
