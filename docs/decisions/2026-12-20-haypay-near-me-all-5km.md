# HayPay Near me: every kind within 5 km (owner, 2026-12-20)

**Decision.** Near me → Stores, Restaurants and Mosques each list every place of that kind
within 5 km of the phone, closest first, however many ("{n} mosques within 5 km"; none: "No
mosques within 5 km."). This replaces restaurants within 20 km and the 25 closest mosques
(2026-12-19). The 5 km applies to Near me only: the map still shows every place, and search by
name still finds places at any distance.

**Why.** Owner: Near me should mean near, the same for every kind.

**Where.** `apps/client-web/src/lib/halal-places.ts` (`NEAR_M`), `apps/client-web/src/components/near-me.tsx`,
`apps/client-web/src/lib/i18n/{ko,uz,ru}.ts`. Screenshots `docs/haypay-map/near-mosques-5km.png`,
`docs/haypay-map/near-restaurants-5km.png`.
