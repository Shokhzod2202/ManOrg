# Coupon glance notice: admins hear about unusual coupon auto-confirms (owner, 2026-12-24)

**Decision.** When a bank SMS auto-confirms a coupon purchase and the match is not clean, the
store's admins get a notice, `checkout.coupon_glance`. It goes in the app and on Telegram,
following Settings → Who gets notifications.

- A match is unusual when:
  - the depositor name differs (Low level);
  - the name only partly matches;
  - or the deposit is not the exact price (Low and Normal allow 95%).
- A clean match (exact or cut-short name, exact amount, or a remembered bank name) tells nobody.
  The coupon still waits in To glance at, as before.
- The notice says the coupon's price and what came in, or that the name differs. It opens
  Handheld checkout → Payments → Coupons, where Looks right / Something's wrong already are.
- Admins only. Employees cannot be switched on for it, because coupons are money. For coupons it
  replaces the "transfer approved, name or amount differs" notice that went to all staff. That
  notice still covers purchases.
- No endpoint, table or migration changed. The coupon's own flags and audit row are unchanged.

**Why.** The owner's checkout plan, item 2: coupons should be confirmed by the bank SMS on their
own, but an admin should be told to glance at a coupon purchase when something looked off.
Staff cannot open Payments → Coupons, so the old all-staff notice for coupons only reached
people who could not act on it.

**Where.** `apps/api/src/checkout/bank-sms.service.ts` (approve),
`apps/api/src/notifications/catalog.ts`, `apps/api/src/telegram/telegram.text.ts`,
`apps/api/src/common/i18n.ts`, `apps/market-web/src/lib/notices.ts`, the notification settings
page, `apps/api/test/api/coupon-glance-notice.test.ts`, `e2e/coupon-glance-notice.pw.ts`.
