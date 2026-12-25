# Shift buttons on Today in the store app (owner, 2026-12-26)

**Decision.** In a store or distributor, staff start, pause, resume and end their shift on Today as well as on My shift, with the Bakery app's punch card: the time worked, today's plan, and only the buttons the server allows. End shift asks first. The labels are Pause and Resume, as in the Bakery app. Pause, Resume and End go ahead when the phone cannot give a location (recorded as away from the workplace); only Start needs it. The Bakery rule "log your output before ending the shift" does not apply, because stores have no production.

**Why.** Today only said "On shift" or "Not on shift", so people had to find the buttons under More. A phone without location could also not end a shift. This is the first step of the store shift plan: store Managers, who log their hours like staff, come next; store admins do not log hours.

**Where.** `apps/market-web/src/components/punch-card.tsx`, `apps/market-web/src/lib/position.ts`, `apps/market-web/src/app/app/page.tsx`, `apps/market-web/src/app/app/shifts/page.tsx`. No change to the API.
