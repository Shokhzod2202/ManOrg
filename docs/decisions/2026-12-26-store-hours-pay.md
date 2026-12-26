# Store hours by month, salary advances and hourly pay (owner, 2026-12-26)

**Decision.** The Hours tab of Shifts in the store app works as the Bakery app's Work hours page.

- One month at a time, back as far as needed. Each person's days, total and shifts that have not ended. Only finished shifts count, never the week plan.
- Admins log salary advances and cancel mistaken ones; a cancelled advance stays listed and no longer counts. Each asks first and is audited.
- Only the owner sees and sets hourly pay. It applies from now on; past days keep the pay they had.
- Managers and staff see their own hours and advances under My hours, and cannot change them.

**Why.** The owner wants the store's shift management "to work exactly as in producer organization's shift system". The approved plan gives salary advances to admins and hourly pay to the owner only.

**Where.** `apps/market-web/src/components/month-hours.tsx`; the endpoints are the Bakery's (`/work-hours`, `/salary-advances`, `/employees/:id/hourly-rate`). No new endpoint and no migration.
