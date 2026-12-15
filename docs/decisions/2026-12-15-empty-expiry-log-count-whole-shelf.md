# An empty expiry on Log Count sets the whole shelf (owner, 2026-12-15)

**Decision.** This supersedes the empty-date sentence of "Scan counts one lot when an expiry is
given". On the Scan card, Log Count with the expiry left empty omits `expiresOn` and sets that
product's whole stock at the location to the counted number, across every batch. A lower count is
taken from the soonest-expiring lot first (lots with no date last; the same expiry breaks by the
lot's created time), and each lot stops at 0. A higher count fills any negative lots back to 0, then
adds what is left to the lot with no expiry date and no lot code. Lot rows are not deleted, and
every change is a stock movement, so earlier movements stay. A filled-in date still sets only that
lot (no lot code). `POST /market/stock/count` and `count_stock` do the same when the date is left
out. `expiresOn` / `expires_on` null still means only the lot with no expiry date. A logged count
still clears Needs count, and a whole-shelf count does not record a shortfall. Saving Stock in, Log
Count, Write off or Sold asks first, in a dialog above the tab bar, with the stock change in numbers
from the stock on screen. Confirm writes; Cancel and Escape return to the form with what was typed.

**Why.** An empty date was sent as null and only raised the undated lot, so 40 + 25 + 0 counted as 1
became 66.

**Where.** `inventory.service.ts` `applyCount`, Scan card confirm, `count_stock`
