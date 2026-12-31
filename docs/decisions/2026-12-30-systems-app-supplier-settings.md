# The phone app's supplier page follows the website's (owner, 2026-12-30)

**Decision.** On a connected supplier's page in the Haydar Systems app the first tab is called Order, and a gear next to the name opens Supplier settings: Standing orders, Manage this supplier myself, and Disconnect. Those two left the Documents tab. The website's settings page also repeats links to the tabs; on the phone they are one step back, so they are left out.

**Why.** The approved plan promises "The tab bar, colours and button places match what your people use today", and the website moved these behind the gear on 2026-12-29.

**Where.** `apps/systems/src/pages/supplier.tsx` (`SupplierSettings`), `apps/systems/src/lib/pages.ts`.
