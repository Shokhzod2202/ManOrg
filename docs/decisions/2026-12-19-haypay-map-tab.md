# HayPay: the Stores tab is the Map tab (owner, 2026-12-19)

**Decision.** The first bottom tab of the HayPay client app reads **Map** with a folded-map icon,
instead of Stores with a shop icon. It opens the same screen at the same address (`/app/stores`,
test id `tab-stores`), so links, bookmarks and tests keep working. Labels: ko 지도, uz Xarita,
ru Карта.

**Why.** Owner: the tab is the map of stores, restaurants and mosques, not only stores.

**Where.** `apps/client-web/src/app/app/layout.tsx` (TABS), `apps/client-web/src/components/icons.tsx`
(`map`, same drawing as market-web), `apps/client-web/src/lib/i18n/{ko,uz,ru}.ts`. Screenshot
`docs/haypay-map/map-tab.png`.
