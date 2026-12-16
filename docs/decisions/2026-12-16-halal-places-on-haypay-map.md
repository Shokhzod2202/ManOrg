# Halal shops and restaurants on HayPay's map (owner, 2026-12-16)

**Decision.** HayPay's Stores map also shows every place from the owner's halal-shops-map list, as data only:

- 562 places: halal shops, halal restaurants and Russian/Uzbek shops, each a small dot coloured by kind (dots group into a count when zoomed out)
- tapping a dot opens a card: name, kind, address, opening hours, Call, Instagram/Telegram/menu links when known, **Directions: KakaoMap | Naver Map**, and "Doesn’t use HayPay yet"
- three chips at the top of the map panel turn each kind on and off; the row stays in reach while the panel scrolls
- a place within 40 m of a HayPay store is not drawn, so a store that uses HayPay shows once, as its HayPay pin
- members and guests see the same places

Only the data is taken: names, coordinates, addresses, phones, hours, links. No photos, colours, icons, layout or code from that site.

The data is a static file, `apps/client-web/public/halal-places.json` (145 KB, 39 KB gzipped), loaded once when the map opens. It is refreshed by hand: `node apps/client-web/scripts/import-halal-places.mjs` reads the site's latest data from GitHub (or a local copy given as an argument), keeps places inside Korea and refuses to write fewer than 100. A weekly automatic refresh is possible later.

The map panel's background is 99% opaque instead of solid. With a solid background, Chrome skipped drawing the map under the panel whenever the panel scrolled, leaving a grey block.

**Why.** The owner asked for every store's location to be public on HayPay. The halal-shops-map list is the owner's own, kept up to date, and covers the places HayPay's customers shop and eat. Showing them, with directions, makes the map useful before those stores join HayPay, and "Doesn’t use HayPay yet" separates them from HayPay stores.

**Where.**

- `apps/client-web/scripts/import-halal-places.mjs` (the refresh), `apps/client-web/public/halal-places.json` (the data)
- `apps/client-web/src/lib/halal-places.ts` (loading, de-duplication, phone), with tests
- `apps/client-web/src/components/stores-map.tsx` (the dots and groups), `apps/client-web/src/components/place-card.tsx` (card and chips)
- `apps/client-web/src/app/app/stores/page.tsx`, `apps/client-web/src/app/client.css`
