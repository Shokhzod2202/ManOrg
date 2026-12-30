# A supplier opens on ordering, its settings behind a gear (owner, 2026-12-29)

**Decision.** Issue 167, first step. Tapping any supplier in the Suppliers list, Manual or connected,
opens its Order page. Both kinds have the same top: logo, name, a gear, and tabs. A Manual supplier
now has Order and Invoices; Invoices lists the orders not taken into stock first, then the others by
date (30 days, 3 months, a year). The gear opens the settings:

- **Manual:** the page that opened before, with everything it had (details, logo, items, prices,
  categories, sharing, Telegram group, archive, Joined Haydar Store?).
- **Connected:** links to its invoices, finance, documents and standing orders, then "Manage this
  supplier myself" and "Disconnect this supplier". Store admins and Managers only, as before.

What was picked stays while the Invoices tab is open, and goes on the truck when the page is left. An
archived Manual supplier opens on its settings from Find suppliers and takes no order. The first tab
of a connected supplier is named Order (it was Catalog), so both read the same.

**Why.** The owner asked: "when I click a supplier from suppliers tab, I want Order page to be opened
not current supplier setting page with Order button. There should be settings page for manual
suppliers that when I click, it should open product management and all management tools that I have."
The owner approved the plan with screens on 2026-12-29.

**Supersedes.** The place of Disconnect and "Manage this supplier myself" at the end of the supplier's
page (2026-12-22), and the tab name Catalog (2026-12-08). What they do is unchanged.

**Where.** `apps/market-web/src/components/supplier-page.tsx`, `own-supplier-orders.tsx`,
`app/app/suppliers/own/[id]/`, `app/app/distributors/[id]/` and its `settings/`,
`e2e/supplier-order-first.pw.ts`. No API change and no migration.
