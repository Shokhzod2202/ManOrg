# HayPay Near me: stores within 5 km, no rings on the map, names under pins (owner, 2026-12-19)

**Decision.**

- Near me → **Stores** lists every store within **5 km**, closest first (HayPay stores, halal and
  Russian/Uzbek shops), however many that is, instead of always the 20 closest. With none it says
  "No stores within 5 km." Near me → **Restaurants** likewise lists every restaurant within **20 km** ("No restaurants within 20 km." when none). Mosques stay the 25 closest. The distances apply to Near me only; every place is on the map, found by moving it.
- The results are no longer ringed and named again on the map. The map still fits the person and
  the results so they are in view, with their usual pins; the person picks from the list, and the
  chosen place's card and green ring show as before.
- Place names sit centred **under** their pin, as in KakaoMap, not beside it (map places and the
  letter marks of stores the client has not joined).

**Why.** Owner: the gold rings and repeated names piled up on each other and hid the map; people
choose from the list.

**Where.** `apps/client-web/src/lib/halal-places.ts` (`within`, `NEAR_STORES_M`),
`apps/client-web/src/components/near-me.tsx`, `apps/client-web/src/components/stores-map.tsx`
(`drawNear` removed), `apps/client-web/src/app/app/stores/page.tsx`. `apps/client-web/src/app/client.css`. Screenshots `docs/haypay-map/near-stores-5km.png`,
`docs/haypay-map/names-under-pins.png`.
