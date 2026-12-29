# A Manual supplier has its own categories (owner, 2026-12-29)

**Decision.** Issue 166. A Manual supplier can have its own list of categories (a name and a place in
the list), and each item on its list can be in one. They belong to that supplier; the store's product
categories are not changed. Under "Items you buy here" the store adds, renames, moves up and removes
them, picks one for each item, and puts everything a search found in one category at once. The Order
page shows them as chips: All, each category that holds something, and Other for items in none. A new
search or a scan looks in every category again, and what was picked in one category stays in the order.
A supplier without categories looks as before. Removing a category deletes nothing: its items show
under Other, and adding the same name again brings the category back with them. Turning a connected
supplier into a Manual one, and adding a copy of a public one, takes the categories along. The store's
AI assistant can add categories and sort up to 1000 items per call, with a ready prompt on the page.

**Why.** The owner asked to divide Global Service into categories as in its system catalog, such as
drinks and bakaliya. Its list has 556 items.

**Where.** `custom_supplier_categories`, `custom_supplier_items.category_id`,
`custom-supplier-categories.service.ts`, `custom-suppliers.*`, `supplier-links.service.ts`,
`public-suppliers.service.ts`, `mcp/tools.ts`, `components/supplier-categories.tsx`,
`lib/supplier-categories.ts`, `suppliers/own/[id]/`.
