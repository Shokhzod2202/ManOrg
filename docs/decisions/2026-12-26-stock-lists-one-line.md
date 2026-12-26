# Stock lists made to be checked, with Add to truck on To order (owner, 2026-12-26)

**Decision.** Every stock list (all items, Running out, Out of stock, To order, …) uses one line per
item: the name, one short line under it, the number in its own column and, for store admins on the
lists of what to order, a round truck button at the end.

- The picture box is gone. A tap on the name opens the item; its own picture shows at the top when
  it has one, and nothing shows when it has none. A tap on the picture opens it full size.
- **To order** has the truck button too. It opens the same Order sheet as Running out and Scan →
  Order, starting at the suggested amount. After it is added, the truck turns into a tick until the
  page is left; it can still be tapped to add more.
- What the whole list has in common is not said on every line: Running out does not repeat
  "Running out", and the lists of what to order leave the expiry date to the opened item. "Needs
  count" is a word in the small line instead of a badge over the text.
- A heading over the number says what it is: On hand, or To order.

Nothing is ordered until a button in the sheet is tapped.

**Why.** The owner found the Running out list cluttered: badges covered the text and the Add to
truck button looked as if it belonged to the next item. To order had no way to order at all. The
list has to be precise and easy to check.

**Where.** `apps/market-web/src/components/stock-line.tsx`, `stock-status.tsx` (`ToOrder`),
`scan-order.tsx` (`onAdded`), `src/app/app/inventory/page.tsx`, and
`e2e/running-out-order.pw.ts`. There are no API changes. It replaces the button's place in
`2026-12-23-running-out-add-to-truck.md`; the rest of that decision stands.
