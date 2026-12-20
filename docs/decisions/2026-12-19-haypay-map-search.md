# HayPay map: search places by name (owner, 2026-12-19)

**Decision.**

- A very small round search button (magnifier) sits beside the Near me count ("15 stores within
  5 km"), or in the Near me row when no list shows. It opens a search field in that row's place,
  so the card keeps its size and layout.
- Search matches the business's name anywhere in it, ignoring case, accents, apostrophes and extra
  spaces (o'zbek = ozbek), across HayPay stores, halal shops, Russian/Uzbek shops, restaurants and
  mosques, at any distance. Names that start with the words come first, then the closest (when the
  phone's place is known), else A to Z; at most 30 rows. With no match it says "No place with that
  name."
- Tapping a result works as in Near me: the place's card with **‹ Back to the list** (back to the
  results), and the map flies to it. ✕ closes the search and the Near me list comes back.
- Near me's distances (stores 5 km, restaurants 20 km) apply to Near me only; every place is on the
  map, found by moving it with two fingers or by this search.

**Why.** Owner: people should find a business by its name, wherever it is.

**Where.** `apps/client-web/src/components/near-me.tsx`, `apps/client-web/src/lib/halal-places.ts`
(`searchPlaces`, `nameKey`, `SEARCH_LIMIT`), `apps/client-web/src/app/app/stores/page.tsx`
(`fromList`), `apps/client-web/src/app/client.css`. Screenshot `docs/haypay-map/search-by-name.png`.
