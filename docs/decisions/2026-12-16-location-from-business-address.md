# Workplace place from the business address (owner, 2026-12-16)

**Decision.** Workplace location no longer asks for latitude and longitude. It shows the
business address (the same field as Business details) and places it on the map with Kakao's
address search (Kakao Local API, chosen by the owner for Korean road addresses). Saving a new
address there looks it up first: an address that cannot be found is refused and nothing changes,
and when the lookup is off (no `KAKAO_REST_API_KEY`) or Kakao does not answer, the API answers
503 `ADDRESS_LOOKUP_UNAVAILABLE`. Changing the address in Business details also moves the place
when Kakao finds it; when it does not, the address is still saved and the place stays as it
was. "Use this device’s location" stays as a backup: its coordinates are saved as given, with the
address. The one place feeds the arrival reminder, Start shift only at the store, and the HayPay
stores map. The store app (market-web) shows the new form; the Bakery app's screen is unchanged
for now, and the API still takes coordinates for it.

**Why.** Store owners know their address, not their coordinates, and one address in one place
keeps Business details, documents and the map in agreement. The lookup runs before the database
transaction so a slow answer never holds a row lock. The Kakao key is a server secret: it is
read once at start-up, sent only in the Authorization header, and never logged. Every change is
audited (`organization.location`, and `organization.profile` now records the place too).

**Where.** `apps/api/src/organizations/geocode.ts`, `apps/api/src/organizations/settings.service.ts`,
`apps/api/src/market/catalog.service.ts`, `apps/api/src/config/env.ts`, `.env.example`,
`apps/market-web/src/components/settings-sections.tsx`, `packages/contracts/openapi.yaml`,
`apps/api/test/api/location-address.test.ts`
