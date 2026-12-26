# Store shifts: calendar, corrections and punch editing (owner, 2026-12-26)

**Decision.** The store app's Shifts page works as the Bakery app's does.

- Calendar by day, week and month, with the plan behind the punches and each difference (late, early, no punch, away from the workplace) in red. Admins and Managers see everyone; staff see themselves.
- Staff and Managers ask for a correction with the real times and a reason. Only admins approve or reject, and waiting corrections show in their Actions on Today.
- Admins edit, add and delete punches from the calendar. Each change is recorded with the old and new time; only a punch an admin added can be deleted.
- Managers change the week plan, and cannot edit anyone's punches, their own included.
- The calendar opens on the view the person usually picks (`shifts.span`), a day on a phone until then.

**Why.** The owner wants "the shift management system to work exactly as in producer organization's shift system apart from being able to disable location based checks", with Managers having no shift approvals.

**Where.** `apps/market-web/src/app/app/shifts/page.tsx`, `components/shift-calendar.tsx`, `components/punch-corrections.tsx`, `lib/shift-days.ts`; `shifts.correction` in `apps/api/src/actions/actions.service.ts`; `shifts.span` in `apps/api/src/me/habits.ts`. No new endpoint and no migration.
