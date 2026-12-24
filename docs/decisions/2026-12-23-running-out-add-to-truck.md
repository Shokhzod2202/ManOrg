# Add to truck from Running out (owner, 2026-12-23)

**Decision.** On Stock, the Running out and Out of stock lists show **Add to truck** under each
item, for store admins. It opens the same Order sheet as Scan → Order:

- every connected supplier that sells the item (same barcode, or matched by hand), cheapest first;
- the amount starts at the item's reorder suggestion, rounded up to whole boxes, with the note
  "Suggested from your sales. Change it if you like.";
- **Add to truck** puts it on that supplier's truck, starting a truck list if there is none;
- **Add to the order for {date}** adds it to a placed order that is still due, as a change
  request.

Nothing is saved until a button is tapped.

**Why.** The owner asked for each running-out item to go into a placed order that is still due, or
onto a new order list for its supplier, so a manager can order it straight from the list. Reusing
the Scan sheet keeps one way of ordering an item, with the same server checks.

**Where.** `apps/market-web/src/app/app/inventory/page.tsx` (`StockList`, `StockItem`),
`apps/market-web/src/components/scan-order.tsx` (`suggest`), and
`apps/market-web/e2e/running-out-order.pw.ts`. There are no API changes.
