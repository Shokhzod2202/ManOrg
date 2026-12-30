# A kiosk's sales file can be brought in without a connection (owner, 2026-12-30)

**Decision.** Sales reports has **Bring in a sales file** for a kiosk or POS that cannot connect.
The owner chooses the file their back office exports (.xlsx, CSV, or the "Excel" file that is really
a web page) or pastes its cells. The file is read on the phone or PC and never uploaded. The columns
are guessed from their headings (Korean, English, Russian, Uzbek) and can be changed.

- Each item is matched to a product by barcode, then product code, then the exact name. Two products
  with one name are never guessed; what is not found is listed with its money.
- The owner sees each day before anything is recorded. Today is left out until it is over. A day
  that has sales recorded another way starts unticked, because they may be the same sales. Sales
  made in HayPay are named apart: the till never saw them.
- A day is recorded under the key `pos-YYYY-MM-DD`, the same key an AI assistant uses, so it never
  counts twice. When a missing product or barcode is added later, choosing the same file again
  records only what was left out, under `pos-YYYY-MM-DD-2` and so on.
- The money is kept to the won: 10,000 won for 3 items is recorded as 3,333 twice and 3,334 once. A
  return comes off the same item's sales that day.

**Why.** Shops with a cloud kiosk provider cannot get their own sales data out
([roadmap](../roadmap.md), "Kiosk data without an API"), so profit, slow sellers and low-stock
notices miss what the kiosk sold.

**Limits of the base version.** Old Excel files (.xls) must be saved as .xlsx or CSV first. Stock
goes down when the sales are recorded, also for older days (as decided 2026-12-10), so the page asks
for one stock count afterwards. Nothing is fetched from a provider's website.

**Where.** `apps/market-web/src/app/app/reports/import/page.tsx`, `lib/pos-file.ts` and
`lib/pos-import.ts`; `apps/api/src/market/pos-import.service.ts` (`POST /market/sales/pos-check`,
which changes nothing); recording is the existing `POST /market/stock/out`. AI tool
`check_pos_sales`. No migration.
