# The phone app's ingredient orders (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws Ingredient orders for a producer, in the website's three steps: to buy, by where it is bought; bought, to check when it arrives; arrived.

- Admins buy, log the price paid and change the amount. Employees see what arrived and what to check in first, change an amount and remind the admins once an hour.
- A notice or a link from Today opens the page at that order.
- Every press needs a connection, because each one tells other people something.

**Why.** The approved plan promises a producer "Today, orders due next, deliveries, shifts, output, photo tasks and ingredients" in the app.

**Where.** `apps/systems/src/pages/ingredient-orders.tsx`; the grouping and the reminder rule are shared with the website in `apps/web/src/lib/ingredient-orders.ts`.
