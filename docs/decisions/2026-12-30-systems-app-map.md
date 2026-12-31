# The phone app's Map for distributors (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws the distributor's Map tab itself, with the same map as the HayPay app.

- Every halal shop, Russian/Uzbek shop, restaurant and mosque, Near me within 5 km, search by name, a place's card with directions in KakaoMap or Naver Map, and Find me.
- It opens where the person is when the phone already allows location, and asks only when they press Near me or Find me. The place is read once and not kept.
- HayPay's own stores are not on it, as on the website.
- The map is one piece of code in `packages/app-native`; HayPay adds its stores to it.

**Why.** Decided 2026-12-20 (`2026-12-20-distributor-map-is-haypay-map.md`): the Map tab "shows HayPay's map, the same in every way". With one piece of code it stays so.

**Where.** `packages/app-native/src/near-map.tsx`, `stores-map.tsx`, `directions.tsx`, `use-places.ts`; `apps/systems/src/pages/map.tsx`; `apps/haypay/app/(tabs)/stores.tsx`.
