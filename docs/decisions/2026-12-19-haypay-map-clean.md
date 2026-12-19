# HayPay map: chosen place in view, a folding panel, a cleaner map (owner, 2026-12-19)

**Decision.**

- **Stores**, **Restaurants** and **Mosques** sit beside **Near me** in one row, not below it. When
  Near me is on, its button shrinks to the pin icon; the row scrolls sideways on narrow phones.
- The panel folds with the round button at the end of that row, leaving only the Near me row, so
  the map can be seen. Choosing a place opens it again.
- Tapping a row in Near me (or a place on the map) shows that place's card **in place of the
  list**, with **‹ Back to the list**, its details and KakaoMap / Naver Map directions. The map
  flies to it from about 50 m up (zoom 17), centred in the part of the map between the panel and
  the bottom bar, with a green ring. A joined store's card has **Open the store**. Before, the card
  opened below a 20-row list, out of sight, so the app looked like it did nothing.
- The map has no zoom buttons (pinch zooms). It keeps the find-me button and a compass above it;
  two fingers turn the map and the compass turns it back to north.
- **Your current store** and **Your connected stores** left the panel. The store in use is a
  small button at the bottom left of the map with its logo. It opens a small card with the store
  (messages, basket) and, with more than one, the connected stores. Guests see their last store
  there with the sign-in buttons.
- Other stores and places are a circle with the first letter of their name, a little larger than
  before (20 px), with larger names (12.5 px). The client's own store pin is the size of the
  person's blue dot (26 px, was 44 px), so pins no longer cover a district when zoomed out. Groups
  and Near me rings are thinner. Map credits start folded behind their ⓘ.
- The map opens on the person from about 50 m up. This replaces "location only when the person
  taps the locate button" (2026-12-15): the phone asks once; if the person says no, the map stays
  on their stores as before. The place stays on the phone.

**Why.** Owner's review of the map on an iPhone: the chosen place was hidden, the panel could not
be closed, pins covered the map when zoomed out, and the map should feel as clean as KakaoMap.

**Where.** `apps/client-web/src/app/app/stores/page.tsx`, `apps/client-web/src/components/near-me.tsx`,
`apps/client-web/src/components/stores-map.tsx`, `apps/client-web/src/components/place-card.tsx`,
`apps/client-web/src/app/client.css`, `apps/client-web/src/lib/halal-places.ts` (`initial`,
`CLOSE_ZOOM`). Screenshots in `docs/haypay-map/`.
