# Stock numbers agree and counts leave a clean shelf (owner, 2026-12-22)

**Decision.**

- **One Expiring number.** The Expiring tile counts items whose stock expires within the near-expiry window _or has already expired_. Those are the same items its filter lists, and the same items the Near expiry tab shows. The tab's number counts items, not batches. `summary.expired` stays the part already past its date.
- **A count without a date clears negative batches.** Every batch below zero goes back to 0 first. The shelf total then becomes the counted number: a reduction comes from the soonest expiry, and a surplus goes on the batch with no date.
- **One line per item in a count.** A count that lists the same item twice is refused (400) with "add the numbers together".
- **An adjustment's batch must be the item's own.** A `lotId` of another item is refused (400).

**Why.** The owner saw "Near expiry (4)" next to "0 Expiring".

- The tile left out expired stock, while the tab and the tile's own filter included it.
- Old short sales from before 2026-12-15 could leave a batch at −4 beside a dated batch at +4. The shelf showed 0, yet the dated batch stayed on the Near expiry list.
- Counts only filled negative batches when the count went up, so those pairs survived.
- Two lines for one item were both applied against the same starting number, which gave a wrong total.
- An adjustment could copy another item's batch date.

**Where.**

- `apps/api/src/market/stock-status.service.ts` (`summary.expiring`)
- `apps/api/src/market/inventory.service.ts` (`applyCount`, `adjust`)
- `apps/api/src/market/inventory.schemas.ts` (`countSchema`)
- `apps/market-web/src/app/app/inventory/page.tsx` (Near expiry tab count)
- `packages/contracts/openapi.yaml`
- Tests: `apps/api/test/api/market/stock-reliability.test.ts`
