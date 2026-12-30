# Manual suppliers: usual amounts and starred items (owner, 2026-12-29)

**Decision.** A Manual supplier's Order page works like a connected one's in two more ways. Items can be starred: starred ones come first, and a chip shows only them. What the store usually orders shows as a grey number on each untouched item: ✓ adds it, ✕ skips it, typing replaces it, and "Add all usual" takes them all. A guess is never part of the order, or of the truck, until it is accepted. The rule is the one for connected suppliers (`usual-order.ts`), counted in pieces so that boxes and pieces of one item add up, and shown in the unit the item is ordered in now. Cancelled orders do not count. Admins and Managers both have it. On phones narrower than 390 px the star and the stepper sit closer together, so the last button stays inside the card (connected suppliers too).

**Why.** Issue 167: the owner approved giving Manual suppliers the features of connected ones.

**Where.** `apps/api/src/market/custom-suppliers.service.ts` (`usual`, `star`), migration `20270225340000_manual_supplier_stars`, `apps/market-web/src/app/app/suppliers/own/[id]/order/page.tsx`.
