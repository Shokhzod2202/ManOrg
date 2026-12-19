# HayPay map: every place always shown, colours by kind (owner, 2026-12-19)

**Decision.**

- The show/hide chips (Halal shops, Restaurants, Russian/Uzbek shops) are gone. Every place shows
  on the map all the time, and mosques do too (they were only in Near me → Mosques).
- Colours: every store is **green** (halal shops, Russian/Uzbek shops, HayPay stores the client
  has not joined, whether they use HayPay or not); restaurants are **red**; mosques are a **gold**
  circle with a white mosque sign (dome and two minarets) instead of a letter. The client's own
  stores keep their logo pin.
- Mosques glow: a soft yellow halo pulses behind each mosque pin (2.4 s per pulse, growing to about
  twice the pin and fading to a faint halo), drawn under pins and names so it never hides the map
  or a label. It stays still when the phone asks for reduced motion.
- Near me's rings are dark instead of gold, so they are not mistaken for mosques.

**Why.** Owner: fewer controls, and the kind of each place readable from its colour alone.

**Where.** `apps/client-web/src/components/stores-map.tsx` (`PLACE_COLOURS`, `addMosqueIcon`),
`apps/client-web/src/components/place-card.tsx` (`useHalalPlaces` loads mosques too),
`apps/client-web/src/app/app/stores/page.tsx`, `apps/client-web/src/app/client.css`. Screenshots in
`docs/haypay-map/colours-*.png` and `docs/haypay-map/mosque-glow.png`.
