# HayPay map: names on dots, a smaller store panel, Near me, turning the map (owner, 2026-12-17)

**Decision.**

- Places on the map (halal shops, restaurants, Russian/Uzbek shops) and stores the client has not
  joined are small dots with their name beside them, without logos. Place names show once the map
  is zoomed in close enough to read them; names that would overlap wait for a closer zoom. Only
  the client's own stores keep their logo pin.
- The panel on the map is small: **Your current store** (the store last used on this phone, else
  the first joined) with its logo, then **Your connected stores (N)**, folded by default. It opens
  a list of the stores with their logos that scrolls on its own.
- **Near me** opens **Stores**, **Restaurants** and **Mosques**. Each asks for the phone's place
  (only then; it is not sent anywhere) and shows the closest ones, closest first, as a list with
  distances and as gold rings with names on the map, which fits them: 20 stores (HayPay stores
  plus halal and Russian/Uzbek shops), 20 restaurants, 25 mosques. Tapping a row or a ring opens
  the store or the place's card.
- Mosques come from `apps/client-web/public/mosques.json`, in the same shape as
  `halal-places.json`. It is empty until the owner sends the list; Near me → Mosques says the list
  is coming soon.
- A shop on the halal shops map with the same name as a HayPay store within 500 m shows once, as
  the HayPay store (before, only within 40 m).
- The map turns with two fingers; the compass button turns it back to north. It never tilts.

**Why.** The owner asked for names instead of bare dots, a panel that does not cover the map for
someone connected to 10 to 15 stores, a way to find the nearest stores, restaurants and mosques,
and a map that can be turned.

**Where.** `apps/client-web/src/app/app/stores/page.tsx`, `src/components/near-me.tsx`,
`src/components/stores-map.tsx`, `src/lib/halal-places.ts` (+ test), `src/app/client.css`,
`public/mosques.json`; screenshots in `docs/haypay-map-nearby/`.
