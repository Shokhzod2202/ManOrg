# The phone app's Deliveries for producers (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws a producer's Deliveries.

- It opens on the day of the delivery due next, with earlier and later days beside the date and a calendar behind it. Corrections waiting for an answer are on top, whatever day they are for.
- A tap on a store opens its delivery as its own page, so the phone's Back returns to the day. The numbers start at what was ordered; the person changes only what differs, adds what was not ordered, and presses "Delivery completed" or "Save draft".
- After that an admin can ask the store for a correction. The usual delivery time and "approves each delivery" are at the end of the store's page, for admins.

**Why.** The approved plan lists "deliveries" among the producer's pages, and says that "the tab bar, colours and button places match what your people use today".

**Where.** `apps/systems/src/pages/deliveries.tsx`, `parts/making/delivery.tsx`; corrections use the parts distributors already have (`parts/invoices/corrections.tsx`).
