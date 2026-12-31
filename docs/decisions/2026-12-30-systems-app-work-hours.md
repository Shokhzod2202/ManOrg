# The phone app's Work hours for a producer (owner, 2026-12-30)

**Decision.** Work hours in the Haydar Systems app is the same part a store has under Shifts: finished shifts by month, each person's days, the advances, and hourly pay for owners only.

**Why.** The approved plan promises "The tab bar, colours and button places match what your people use today": a producer's menu has Work hours as its own page, so the app has it too. One part for both kinds of organization keeps the money rules in one place.

**Where.** `apps/systems/src/pages/hours.tsx`, using `apps/systems/src/parts/shifts/hours.tsx`.
