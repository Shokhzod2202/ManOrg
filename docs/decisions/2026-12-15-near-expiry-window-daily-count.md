# Near expiry window and one daily count (owner, 2026-12-15)

**Decision.** Stock page → Near expiry lists lots with quantity above 0 that expire within N days,
and lots already expired, soonest first. N is `organizations.near_expiry_days` (nullable; null means
7, applied in the app, no backfill). It is separate from `expiry_alert_days`, which still sends one
notice per lot per threshold. The list shows the product, the expiry date, the quantity and the days
left (negative, marked expired). Write off is prefilled with that lot's quantity, can be changed,
and asks once ("Write off: removes 3 → 27", naming the batch expiry) before `POST /market/stock/out`
with that `lotId`. Every deduction that does not name a lot already goes through `takeStock`
(soonest expiry, undated lots last): Scan Sold, POS and import-key sales, write-offs, negative
corrections, a count that lowers the whole shelf, handheld checkout approval, a completed delivery,
a delivery taken back out, and an Auto Stock In correction. A named lot is taken only from that lot.
Stop-at-0 and Needs count stay as they are. The existing hourly `stock-expiry` job also posts one
`stock.near_expiry` notice per organization per local day when the count is not zero (`dedupeKey`
`near-expiry:{org}:{date}`), to admins, and the store Telegram bot sends that one text starting with
`Grok Bot:` and a newline. Other Telegram texts are unchanged.

**Why.** One place to see what expires this week, write that batch off, and hear about it once a
day.

**Where.** `near-expiry.ts`, migration `20270208100000_near_expiry_days`, `telegram.text.ts`
