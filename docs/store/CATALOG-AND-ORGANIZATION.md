# Public catalog, promotions, Organization management and Settings cleanup

**Status:** owner request of 2026-12-10, written up for approval. Save as
`docs/store/CATALOG-AND-ORGANIZATION.md`. It adds to `docs/SPEC.md` and `docs/store/DESIGN.md` and
changes nothing already built except where a section says **Moves** or **Replaces**.

Items marked _default_ are proposals where the owner's notes do not decide. Record each one relied
on in `docs/DECISIONS.md` when it is built. Section 7 lists the questions still open.

The standing rules in `CLAUDE.md` apply to everything here: RLS on every table, server-side
permissions, server time, audit on every manual change, additive migrations only, OpenAPI and
tests with every endpoint, labels translated (ko, uz), an MCP tool for every repetitive job, and
`docs/design/UX-PRINCIPLES.md` on every screen.

IDs: `CAT-` public catalog, `PRM-` promotions, `ORG-` Organization management, `SET-` Settings,
`SDD-` Smart Default Data.

---

## 1. Public catalog link (owner item 1)

A distributor shares its catalog as a link. Anyone can open it in a browser without an account
and see the products. To order, the visitor signs in (or signs up) and orders as a store.

| ID     | Requirement                                                                         | Acceptance criteria                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CAT-1  | A distributor admin shares the catalog from Catalog → **Share catalog**.            | Shows the link, a **Copy** button, the phone's share sheet (KakaoTalk, Telegram and so on) and a printable QR code. Same pattern as the client join link (`client_join_links`): the admin can **Turn off** the link or make a **New link**; an old or turned-off link opens a page that says so. Audited.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| CAT-2  | The link opens a public page with no sign-in.                                       | Address `haydar.store/c/<token>` (_default_). Header: logo, name, about, address, phone (from Organization management, section 3). Body: a product grid with picture, name, product code, pack size, box size (`caseQuantity`), halal badge and availability. Search box and filter by category. Hidden products never show. Stock quantities, costs, other stores and tier names never show. Works on a phone first.                                                                                                                                                                                                                                                                                                                                                                                  |
| CAT-3  | Prices on the public page.                                                          | _Default:_ show the anchor price per item and per box (`caseQuantity × price`), with a running sale shown struck through (existing `product_sales`). A distributor setting **Show prices to the public** (_default_ on) hides prices when off and shows "Sign in to see your price". A signed-in store that is already linked sees its own tier price instead.                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| CAT-4  | A visitor can fill a basket before signing in.                                      | Quantities are in boxes when the product sells by box only (`sellUnit`). The basket is kept in the browser until sign-in, then moved to the server as a draft order. Nothing is ordered until the store confirms it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| CAT-5  | **Order** asks the visitor to sign in or create an account, then orders as a store. | Not signed in → "To order, sign in or create a store account" with both buttons; both return to this catalog with the basket kept (`next=` link). After sign-in: (a) the person belongs to one store, which is chosen; several stores, they pick one; no store, they create one (the existing store sign-up) and come back. (b) Store already linked and approved → the normal New order screen with the basket filled, at the store's tier price, for the store to check and send. (c) Not linked → a link request (pending `ContractorLink`, source `catalog_link`) is sent with the basket saved as a draft; the store sees "Waiting for <distributor> to accept you"; when the distributor approves and picks a tier, the draft is repriced at that tier and the store confirms before it is sent. |
| CAT-6  | Only store admins order.                                                            | A store employee who signs in sees the catalog but not Order (same permission as New order today). The server checks it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| CAT-7  | Link preview.                                                                       | The page sets Open Graph tags (name, logo, "Wholesale catalog") so KakaoTalk and Telegram show a card. _Default:_ `noindex` unless the distributor is listed in the directory (`directoryListed`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| CAT-8  | Safety.                                                                             | The public endpoint is read-only, rate-limited per network address, resolves the token on the server and returns only public fields. RLS stays on: the token is turned into the organization id on the server, never sent by the browser. Images use signed URLs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| CAT-9  | The distributor sees what the link brings.                                          | On Share catalog: views in the last 30 days, link requests and orders from the link (`source = catalog_link`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| CAT-10 | AI assistant.                                                                       | MCP tools `get_catalog_link` and `set_catalog_link` (on, off, new), same permission as the screen, audited.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

---

## 2. Promotions for chosen kinds of stores (owner item 2)

A distributor picks products to promote to chosen kinds of stores. When such a store opens that
distributor, the promoted products show at the top of the catalog.

**What "kind of store" means** (_default_, see question 7.2): the distributor puts its stores in
**store groups** it names itself, such as "Halal marts", "Restaurants", "Bakeries", "Convenience".
A promotion targets one or more store groups, one or more price tiers, all linked stores, and
(optionally) visitors of the public catalog. A store can be in several groups. Stores never see
the names of the groups they are in.

| ID    | Requirement                            | Acceptance criteria                                                                                                                                                                                                                                                                                              |
| ----- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PRM-1 | Store groups.                          | Distributor → Stores: create, rename and archive groups; add or remove stores from a group (several at once). Audited.                                                                                                                                                                                           |
| PRM-2 | Create a promotion.                    | Distributor → Catalog → **Promotions** → New: title (e.g. "New from Ergül"), products (one or more, in order), audience (store groups, tiers, all stores, public visitors), start and end date. Optional short note shown to the store. Edit, pause and end; nothing is deleted. Audited.                        |
| PRM-3 | Promoted products show first.          | In the store app, Suppliers → that distributor → Catalog opens with a **Promoted for you** row at the top (title, cards with picture, name, box price, Add). On the public page, promotions with "public visitors" show at the top the same way. A store in several matching promotions sees each, newest first. |
| PRM-4 | A promotion is placement, not a price. | _Default:_ it never changes the price. The store pays its tier price, or the running sale price if the distributor set one (existing `set_product_sale`). The card shows the sale strike-through when there is one.                                                                                              |
| PRM-5 | Promotions stay honest.                | Hidden or unavailable products drop out of the row by themselves. The row disappears at the end date (server time). No invented countdowns or "only 3 left" (UX-PRINCIPLES 5).                                                                                                                                   |
| PRM-6 | Results.                               | Per promotion: stores that saw it, items added to baskets and boxes ordered from it while it ran.                                                                                                                                                                                                                |
| PRM-7 | AI assistant.                          | MCP tools `list_promotions`, `create_promotion`, `update_promotion`, `end_promotion`, `set_store_groups`. No delete tools.                                                                                                                                                                                       |

---

## 3. Organization management (owner item 3)

A new page, **Organization management**, in the More page of **every** organization: bakery
(`apps/web`), store and distributor (`apps/market-web`), and the phone apps. Everything about the
organization lives here. Everything about the person lives in Settings (section 4). The two stay
separate.

| ID     | Requirement                  | Acceptance criteria                                                                                                                                                                                                                                                          |
| ------ | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ORG-1  | Where it is.                 | More → group **Organization** → **Organization management** (`/app/organization`), first item. Admins see it; employees do not (_default_). The server checks every call.                                                                                                    |
| ORG-2  | Name.                        | Owners and admins can change the organization's name. Trading partners see the new name at once. The page shows earlier names with date and who changed them. Audited.                                                                                                       |
| ORG-3  | Logo.                        | **Moves** from Settings: upload, change, remove. Shown on the public catalog, partners' screens and client screens.                                                                                                                                                          |
| ORG-4  | Business details.            | **Moves** from Settings → profile form: address, phone, contact email, business registration number, representative, email for tax invoices, about, and for distributors "List us in the distributor directory".                                                             |
| ORG-5  | Location.                    | **Moves** from Settings (`LocationSection`): the map pin and radius used by shifts.                                                                                                                                                                                          |
| ORG-6  | Documents.                   | The organization's documents shared with partners (`OrgDocument`), now also managed here: upload, replace, see who can see each. Partners keep seeing them in their Documents tab.                                                                                           |
| ORG-7  | Admins.                      | A list of admins and owners. Make a member an admin, remove admin (back to employee). The last admin cannot be removed. Uses the existing members service. Audited.                                                                                                          |
| ORG-8  | Ownership.                   | Owners only. **Make owner** (existing shared ownership with its 3-day undo) and **Transfer ownership**: make the other person an owner, then step down yourself, in one flow. There is always at least one owner. Both need the owner's password again and write audit rows. |
| ORG-9  | Store-only settings.         | **Moves** from Settings for stores: Employee access (`EmployeeAccessSection`) and Who works shifts (`WhoWorksShiftsSection`).                                                                                                                                                |
| ORG-10 | Other organization settings. | AI assistant keys stay in the Organization group next to it (unchanged). Price tiers, store groups and catalog link stay where the selling work is (Catalog, Stores).                                                                                                        |

---

## 4. Settings cleanup (owner: "clean up settings")

Settings becomes **personal only**: the signed-in person's account and preferences.

| ID    | Requirement                        | Acceptance criteria                                                                                                                                                                                                                                                |
| ----- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SET-1 | Settings icon.                     | A gear button at the top of the More page, directly under the notification bell, opens Settings. **Replaces** the Settings row in the More list for every organization type and role.                                                                              |
| SET-2 | What stays in Settings.            | Account (name, email, phone, password, language), Look (theme, dark mode), Notifications and Telegram, Smart defaults (section 5). Nothing about the organization.                                                                                                 |
| SET-3 | Organization items leave Settings. | Everything in section 3 is removed from Settings. A "Looking for the logo or address? They are in Organization management" line links there for admins (_default_, for the first 30 days).                                                                         |
| SET-4 | Sign out moves into Settings.      | **Removed** from the More page and from the computer sidebar menu (`app/app/layout.tsx`). It sits at the bottom of Settings → Account → **Sign-in and security**, next to "Sign out of all devices", with a confirm step. See section 6 for why it stays findable. |

---

## 5. Smart Default Data: delete is hard, pausing is easy

The owner wants deleting what the app has learned to need several steps and to be recoverable for
weeks, so it is never done by accident.

| ID    | Requirement                                             | Acceptance criteria                                                                                                                                                                                                                                                                                                           |
| ----- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SDD-1 | Pausing stays one switch.                               | The on/off switch (`preferences.smartDefaults`) stays at the top. Off stops learning and stops using what was learned, and deletes nothing.                                                                                                                                                                                   |
| SDD-2 | Forgetting one item stays small.                        | The existing per-item forget (`forgetHabits`) stays, so a wrong guess can be corrected. It goes to Recently deleted (SDD-5).                                                                                                                                                                                                  |
| SDD-3 | **Delete all learned data** is not on the first screen. | Settings → Smart defaults → **Manage learned data** → at the bottom, a small link **Delete learned data**. The plain **Clear** button is removed.                                                                                                                                                                             |
| SDD-4 | Deleting takes several steps.                           | (1) A screen says what will be lost, from real counts ("usual orders for 3 suppliers, 14 saved choices") and that turning the switch off is enough to stop it. (2) Choose what: one supplier, one kind of choice, or everything. (3) Type `DELETE`. (4) Enter your password. (5) Final confirm. Each step has a plain Cancel. |
| SDD-5 | Restore for 30 days.                                    | Deleted items get `deleted_at` (new nullable column on `user_habits`; additive) and stop being used at once. Settings → Smart defaults → **Recently deleted** lists them with **Restore** and the date they are removed for good.                                                                                             |
| SDD-6 | Removed for good after 30 days.                         | A daily job removes items deleted more than 30 days ago. This is personal data the person asked to remove; record the owner's approval in `docs/DECISIONS.md` (`CLAUDE.md` rule 10 covers migrations, not this).                                                                                                              |
| SDD-7 | Audit and API.                                          | Delete, restore and final removal write audit rows. Endpoints: delete with scope, list recently deleted, restore. The delete endpoint needs the password re-check on the server. No MCP delete tool.                                                                                                                          |

---

## 6. Owner request that was changed, and why

The request asked to put sign out "very deep" and to make "delete what was learned" very difficult
to find. This write-up keeps the friction but not the hiding:

- `docs/design/UX-PRINCIPLES.md` section 5 says "the way out stays visible and plain". Its
  honesty test (would the person agree, after the fact, that the screen helped them?) fails for a
  hidden sign-out or a hidden delete.
- A shared phone at a store counter must be easy to sign out of, or the next person acts in the
  first person's name.
- Under Korea's Personal Information Protection Act, a person can ask for their personal data to be
  deleted, and the way to do it should not be made harder than the way it was collected.

So sign out is moved off the More page into Settings → Account (one screen deeper, with a confirm),
and delete is behind several steps, a password and a 30-day restore (section 5). That stops
accidents without hiding anything. If the owner still wants them hidden further, decide it in
`docs/DECISIONS.md` before building.

---

## 7. Open questions (defaults used until answered)

1. **Public prices:** show the anchor price to anyone with the link? _Default:_ yes, with a
   switch to hide (CAT-3).
2. **Kind of store:** distributor-made store groups (_default_), or a fixed list of store types
   every store picks at sign-up (halal mart, restaurant, bakery, convenience, other)?
3. **Promotion price:** placement only (_default_), or also a promotion price per audience?
4. **Employees and Organization management:** hidden (_default_), or read-only basics?
5. **Name change:** owners and admins (_default_), or owners only?

---

## 8. Data model (additive only)

| Table                       | Holds                                                                                                   |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `catalog_links`             | org, token (random), show_prices, created_by, last_used_at, revoked_at                                  |
| `catalog_link_events`       | org, link, kind (`view`/`request`/`order`), at, store (nullable)                                        |
| `store_groups`              | org (distributor), name, archived_at                                                                    |
| `store_group_members`       | org, group, store org, added_by, added_at, removed_at                                                   |
| `promotions`                | org, title, note, starts_at, ends_at, audience (`all`/groups/tiers/public), status, created_by, version |
| `promotion_products`        | org, promotion, product, sort_order                                                                     |
| `promotion_events`          | org, promotion, store org, kind (`seen`/`added`/`ordered`), quantity, at                                |
| `organization_name_history` | org, old_name, new_name, changed_by, changed_at                                                         |
| `user_habits.deleted_at`    | new nullable column (SDD-5)                                                                             |
| `contractor_links.source`   | new nullable column: `directory`/`catalog_link`/`invite`                                                |

All tables have `organization_id` with RLS. The public catalog reads through a server-side token
lookup, never through a browser-supplied organization id.

## 9. Build order

1. SET-1 to SET-4 and ORG-1 to ORG-10 (mostly moving existing sections; no new data except name
   history).
2. SDD-1 to SDD-7.
3. CAT-1 to CAT-10.
4. PRM-1 to PRM-7.

Each step: OpenAPI, API tests (permissions, RLS isolation, validation), audit rows, empty, loading
and error states, ko and uz labels, and the UX-PRINCIPLES checklist, before moving on.
