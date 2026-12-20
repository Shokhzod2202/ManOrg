# Distributor Map tab is HayPay's map (owner, 2026-12-20)

**Decision.** The distributor's Map tab in the store app shows HayPay's map, the same in every way,
instead of the embedded halal shops map page (decided 2026-12-15). That means:

- every halal shop, Russian/Uzbek shop, restaurant and mosque on the map, in the same colours,
  with letter pins, names under the pins and the glowing gold mosques;
- Near me with Stores, Restaurants and Mosques, each listing everything within 5 km;
- search by name, at any distance;
- a place's card with directions in KakaoMap or Naver Map, with Back to the list;
- the folding panel, the find-me button and the compass;
- the map opens on the person, from about 50 m up.

HayPay's own stores are not on this map. Their list (`GET /client/map`) is for HayPay client
accounts only, so this map is the same as HayPay's map for a guest. The one wording change is
"Allow location for this app…" instead of "…for HayPay…". The panel's colours follow the store
app's four themes; the map and its pins look the same in all of them.

**Why.** Owner: "Put the map inside HayPay into Map inside Distributor tab. Everything should be
the same."

**Where.**

- `apps/market-web/src/app/app/map/page.tsx` and `apps/market-web/src/components/haypay-map/`
  (copies of client-web's `stores-map`, `near-me`, `place-card` and `directions`, plus
  `haypay-map.css` with the map rules from `client.css`).
- `apps/market-web/src/lib/halal-places.ts` and `directions.ts`.
- `apps/market-web/public/halal-places.json` and `mosques.json`.
- `apps/client-web/scripts/import-halal-places.mjs` now writes both apps' `halal-places.json`.
- `apps/market-web/src/lib/haypay-map-copy.test.ts` fails when HayPay's map code or data changes
  and the store app's copy does not, so change both together.
- e2e `apps/market-web/e2e/haypay-map.pw.ts` covers all four themes.
- Screenshots are in `docs/distributor-map/`.
