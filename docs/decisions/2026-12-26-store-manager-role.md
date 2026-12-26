# Stores have a Manager role (owner, 2026-12-26)

**Decision.** A store has three roles: Admin, Manager and Staff. A Manager runs the store (suppliers, orders, receiving, items, stock, tasks, week plan, the daily checkout work) and logs hours like staff. A Manager has no payments, expenses, sales reports, people, shift approvals or organization settings, and sees invoices without what is paid or owed. Approving a client's bank transfer is allowed; refunds, Transfer History, the bank account, auto-confirm, coupon offers and changes to a client's coupons or points stay with admins. Store admins log no hours, so "Admins who work shifts" is gone from the store app; the Bakery app keeps it.

Any admin makes staff a Manager or back. Making an admin, or taking the role away from another admin, stays with the owner. Nobody is switched automatically: an admin who works shifts is made a Manager under People, and the hours logged so far are kept.

**Why.** The owner wants the people who run the store day to day to log their hours, while admins do not, and to keep money, people and organization settings with admins.

**How.** The membership keeps the role `employee` with an additional `manager` mark, so older code that asks "is this an admin?" answers no. What a Manager may do is an allow-list (`MANAGER_GRANTS`); a permission added later is closed to Managers until it is named there.

**Where.** `apps/api/src/permissions/permissions.ts`, `apps/api/src/members/`, migration `20270225133000_store_manager_role`, `apps/market-web/src/lib/nav.ts`, `apps/market-web/src/lib/session.tsx`, `apps/market-web/src/app/app/staff/page.tsx`, spec section 2 (Store roles).
