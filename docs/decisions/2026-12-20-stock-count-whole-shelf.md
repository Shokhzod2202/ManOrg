# Log Count with an expiry date is the whole shelf; Count books what is missing (owner, 2026-12-20)

**Decision.**

- Log Count (Scan, Stock → Count and the count_stock assistant tool) always sets the real
  amount on hand. With an expiry date, all of the counted amount has that date: the product's
  total becomes the counted number on the lot with that expiry, and every other lot, negative
  ones included, goes to 0. Before, a dated count set only that one lot and left the others, so
  11 counted could show 7 on hand when an old lot was below zero.
- An employee's count still waits for an admin. On approval it applies counted minus what the
  app showed, so sales and deliveries since the count are kept. Counts saved before this date
  have no `whole` flag and still set only their one lot when approved.
- Stock → Count: each counted row takes an optional expiry date and shows the difference. When
  the count is lower than the app, the row offers **Write off** (the missing units are a loss)
  and **Sold** (income at the shelf price). The chosen ones are recorded first, then the count.
  Left alone, the count only corrects stock, as before.
- Scan's Log Count confirm now reads "sets total stock to {n} (now {m}), all expiring {date}.
  Other batches go to 0."

**Why.** Owner: Log Count must register how much is really in stock, with its expiry date, and
a shortfall should be booked as a loss or a sale rather than vanish.

**Where.** `apps/api/src/market/inventory.service.ts` (`count`, `applyDatedCount`),
`apps/api/src/mcp/tools.ts` (count_stock text), `packages/contracts/openapi.yaml` (countStock),
`apps/market-web/src/app/app/inventory/page.tsx` (Count), `apps/market-web/src/lib/scan-confirm.ts`,
tests in `apps/api/test/api/market/stock-count-expiry.test.ts` and
`apps/market-web/e2e/stock-count.pw.ts`. Screenshot `docs/stock-count/count-row.png`.
