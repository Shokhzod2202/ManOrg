# Connecting a Manual supplier gives the real supplier access (owner, 2026-12-29)

**Decision.** On a Manual supplier's settings, "Give the supplier access" replaces "Joined Haydar
Store?". The store picks the supplier's Haydar account, sees what it will get, and confirms; the
supplier accepts or declines.

- The page stays the store's own. Items, prices, photos, categories, orders, payments, documents,
  tax invoices, reminders, the logo and the Telegram group are not moved, copied or archived.
- The supplier sees the items, their prices and the orders, and may change an item's name, prices,
  box or piece, and whether it is still sold. New, changed and cancelled orders are told in its
  Haydar app, beside the Telegram group.
- It never sees the store's private note, files, business details, payments, what is owed, tax
  invoices or reminders.
- A new price counts at once. The store is told the old and the new one; placed orders keep theirs.
- The store can take the access back, and the supplier can stop, at any time. The page stays with
  the store as it is that day.
- A supplier moved over the old way gets the same page back when its account is given access.
- Only store admins give or take back access. Managers see who looks after the page.
- One account at a time, and only one the store can already find: connected, or listed in the
  directory.

**Why.** "When converting Manual Suppliers into connected suppliers, no content should vanish nor be
deleted. Connecting the manual suppliers should be just giving access to the real supplier so that
the supplier will maintain them from that time on." (owner)

**Supersedes.** The move of 2026-12-13, which archived the Manual supplier. Its endpoint
(`POST /market/custom-suppliers/{id}/merge`) stays for older app versions; no screen uses it.

**Where.** `apps/api/src/market/supplier-access.*`, table `custom_supplier_access`,
`apps/market-web/src/components/supplier-access.tsx`, `components/shared-lists.tsx`,
`app/app/customers/shared/[id]/page.tsx`. Still to come, in their own changes: matching items to the
supplier's products by barcode, carrying over what is owed after both confirm it, and chat.
