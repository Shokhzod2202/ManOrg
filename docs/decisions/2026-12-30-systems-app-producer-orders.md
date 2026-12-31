# The phone app's Orders board for producers (owner, 2026-12-30)

**Decision.** The Haydar Systems app draws a producer's Orders page itself.

- It opens on **Due next**: orders are chosen by the delivery that comes next, so the list does not change at midnight. One delivery day can be chosen instead.
- The same three views as the website: Products (one big button each), List and Matrix. In the two tables the first column stays while the rest slides sideways. The chosen view is saved on the person's account and is the same on the website.
- A tap marks a product made, or undoes it, for everyone. In Matrix one store's part is ticked by itself.
- Admins correct a store's order with + and −, see what stores asked to change, and what the orders are worth. Employees see all products or only their own, and no money.

**Why.** The approved plan lists "orders due next" among the producer's pages, and says that "the tab bar, colours and button places match what your people use today".

**Where.** `apps/systems/src/pages/producer-orders.tsx`, `parts/making/`; the counting is shared with the website in `apps/web/src/lib/order-board.ts` and `product-order.ts`.
