# Who may start a shift anywhere (owner, 2026-12-26)

**Decision.** In a store, an admin chooses per person, under People, who may start a shift anywhere. It is on for Managers and off for staff until an admin changes it. A person who may start anywhere is not asked for a location, and their punches are not marked or announced as away from the store. "Start shift only at the store" in Organization management stays and applies to everyone else. A change of role goes back to the new role's own rule. Each change is audited.

**Why.** Store managers can start their work in several places, so one rule for the whole store does not fit them.

**Where.** `apps/api/src/members/`, `apps/api/src/shifts/shifts.service.ts`, `apps/api/src/common/memberships.ts` (`startsAnywhere`), migration `20270225140000_member_start_anywhere`, `apps/market-web/src/app/app/staff/page.tsx`.
