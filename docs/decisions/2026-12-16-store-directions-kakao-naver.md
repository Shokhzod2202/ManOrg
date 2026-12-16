# Directions to a store in KakaoMap or Naver Map (owner, 2026-12-16)

**Decision.** In HayPay, a store with a saved location shows **Directions: KakaoMap | Naver Map**:

- on the store's page, under Shop here and Message
- on the card of a store the client has not joined, when its pin is tapped on the map

On a phone, the button opens the app with directions to the store (public transport, which the app lets the person switch). If the app does not open within 1.5 s (not installed), the website opens instead:

- KakaoMap: Kakao's documented directions link `map.kakao.com/link/to/name,lat,lng`
- Naver Map: a search for the store's address

On a computer, the website opens in a new tab. HayPay's own map stays OpenFreeMap; KakaoMap as the map itself is for later.

**Why.** Customers in Korea navigate with KakaoMap or Naver Map. Handing the trip to their own app gives full turn-by-turn guidance for free, with no key and no account, and leaves HayPay's map as it is.

**Where.**

- `apps/client-web/src/lib/directions.ts` (links, with tests)
- `apps/client-web/src/components/directions.tsx`
- `apps/client-web/src/app/app/stores/[storeId]/page.tsx`
- `apps/client-web/src/app/app/stores/page.tsx`
