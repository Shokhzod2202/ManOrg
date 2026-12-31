# The phone app's Today for producers (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws a producer's Today, with the same parts as the website.

- Admins: six small tiles (who is on shift, and what waits: applications, punch, order and delivery changes, ingredient orders with a red mark for those still to buy). A tap on "On shift now" opens the list in place; the others open their page. Then punches that need a look, the orders due next, today's deliveries, today's output and the tasks.
- Employees: the punch card first, then the ingredients that arrived, those on the way and a button to order one, the orders due next (when the admin lets employees see them), their own and their teams' output, tasks and hours.
- Numbers are read again every half minute while the app is in front.

**Why.** The approved plan lists "Today" first among the producer's pages, and says that "the tab bar, colours and button places match what your people use today".

**Where.** `apps/systems/src/parts/today/producer.tsx`; what waits, the delivery states and the ingredients are shared with the website in `apps/web/src/lib/producer-today.ts`.
