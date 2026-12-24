# Coupon purchases apart, with a glance list and history (owner, 2026-12-24)

**Decision.** Coupons clients buy by bank transfer get their own list on Handheld checkout →
Coupons, apart from purchase transfers.

- **To glance at:** each coupon a bank SMS approved on its own waits here until someone taps
  **Looks right** or **Something's wrong**. Something's wrong needs a note and puts the coupon
  **On hold**. Neither takes coupon money back or adds any: a wrong coupon is fixed with a coupon
  adjustment, so a client never loses money by mistake. Looks right ends a hold. Both are audited
  (`coupon_order.glance_ok`, `coupon_order.hold`). Coupon auto-confirm stays on (owner decision 3).
- **History** by day, week (Monday to Sunday) or month, Asia/Seoul, by when the transfer was sent:
  money received and coupon value given (approved coupons in the period), coupon money used (spent
  at this store in the period) and still unused (the store's coupon ledger now), with All /
  Approved / Rejected filters. The open lists (to glance at, on hold, waiting) ignore the period.
- Each row shows the bank SMS that confirmed it (name, amount, time) or the sender name.
- Paid and Cancelled get different colours in the transfer history (Cancelled is grey).
- "Looks right" reuses `transfer_checked_at`; the hold is three new nullable columns.
- Staff who may review transfers may glance; the Coupons tab itself stays admin-only until the
  new layout (PR 3). MCP tools `coupon_purchases` and `glance_coupon` (no delete).

**Why.** Coupons and transfers were mixed in one list, and a coupon approved by an SMS had no
easy check afterwards. The owner wants coupons confirmed automatically but glanced at by an admin.

**Where.** `apps/api/src/checkout/coupon-orders.service.ts`, `coupon-orders.schemas.ts`,
`GET /checkout/coupon-orders`, `POST /checkout/coupon-orders/{id}/glance`, migration
`20270224110000_coupon_order_hold`, `apps/market-web/src/components/coupon-purchases.tsx`,
`apps/api/src/mcp/tools.ts`.
