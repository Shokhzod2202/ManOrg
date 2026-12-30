# The phone app's Output for admins (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws Output for a producer's admins too, so Output no longer opens the website.

- Without a person chosen: everyone's latest day, or one day with who worked, what was made and what each team made. With a person: their output day by day, or what their work brought in by day and by month.
- An admin logs or corrects a person's day in the app. The boxes open only on what the server has at that moment, because saving replaces the day; saving needs a connection.
- Who sees labor cost is decided by the server as before.

**Why.** The approved plan lists "output" among the producer's pages, and names only office pages (bulk imports, price tiers, AI keys) as opening the website.

**Where.** `apps/systems/src/parts/making/admin-output.tsx`, `day-editor.tsx`, `efficiency.tsx`; the rules are shared with the website in `apps/web/src/lib/my-output.ts` and `output-days.ts`.
