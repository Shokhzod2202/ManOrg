# The store's own reminders about a supplier (owner, 2026-12-29)

**Decision.** In a supplier's settings, Manual or connected, a store admin can switch on three reminders. **To order:** on chosen weekdays, unless an order was already placed there that day; it opens the Order page with the usual amounts. **To pay:** on a day of the month, only when something is owed. **To ask for the tax invoice:** on a day of the month, only when goods came or money was paid last month and no tax invoice dated last month is filed. They share one time, go out at most once a day, and follow the organization's notification settings (app and Telegram). A day the month does not have means its last day. All start off, and nothing is ordered or paid by them. Admins set them, because two are about money; a Manager also gets the one to order. Switching the first one on starts from the weekday the store usually orders, which can be changed before saving.

**Why.** Issue 167: the owner approved the plan in which reminders work for both kinds of supplier, set by the store itself.

**Where.** `apps/api/src/market/supplier-reminders.*`, job `supplier-reminders`, migration `20270225350000_supplier_reminders`, `apps/market-web/src/components/supplier-reminders.tsx`.
