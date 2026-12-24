# Handheld checkout: 4 tabs, a Today inbox, auto-confirm in Setup (owner, 2026-12-24)

**Decision.** Handheld checkout's 10 tabs become 4, each with sub-tabs:

- **Today** (opens here): the day's money, then **Needs you**, then the transfers to check.
  - The money is received by transfer, coupons sold (admins) and how many transfers were
    confirmed by bank SMS.
  - Needs you lists transfers to check, coupons to glance at, refund requests and unread
    messages. Each opens its place.
- **Payments**: Purchases · Coupons (coupon purchases, To glance at, history) · Bank SMS (the day's
  deposits, as in More → Transfer History).
- **Clients**: Clients · Messages · Refunds.
- **Setup**: Bank and auto-confirm · Coupon offers · Menu · App prices · Unknown barcodes.
  - Bank transfer auto-confirm moved here from More → Settings, below the bank account. It shows
    when the last SMS came in.
  - Settings keeps a card that links to it.

Other rules:

- Staff get Today, Payments → Purchases and Clients → Messages, as before. The server still
  checks every request.
- Old `?tab=` links (notifications, bookmarks) open the new place. For example,
  `?tab=messages` opens Clients → Messages and `?tab=coupons` opens Payments → Coupons.
- In Purchases, Paid is green and Cancelled is grey.
- Web only: no endpoint or migration changed.

**Why.** Admins found the page hard to use and to read, with coupons mixed in with transfers. They
also had to look in Settings for auto-confirm. This is PR 3 of the approved upgrade plan.

**Where.** `apps/market-web/src/app/app/checkout/page.tsx` (tabs, TodayTab),
`components/deposit-day.tsx` (shared with Transfer History), `components/bank-sms-settings.tsx`
(last SMS line), `app/app/settings/page.tsx` (link card); e2e `checkout-tabs.pw.ts`.

Not in this PR: a "Send a test SMS" button needs an endpoint. Admin notices for unusual coupon
auto-confirms come in PR 4.
