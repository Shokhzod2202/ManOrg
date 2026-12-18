# Type the amount on Scan's Order sheet (owner, 2026-12-18)

**Decision.** On Scan → Order, the amount between − and + is a number field the store can type in, as well as step. It counts what the supplier sells by: boxes for a box product (a line under it shows "3 boxes · 36"), otherwise items. Only digits are kept, up to 100,000 items in all; while the field is empty, Add to truck and Add to the order stay off, and leaving it empty puts back 1. − and + keep stepping from what was typed.

**Why.** Ordering 23 of something meant 22 taps on +.

**Where.** `apps/market-web/src/components/scan-order.tsx` (`OfferCard`), `apps/market-web/src/app/globals.css` (`.scan-offer-input`), test in `apps/market-web/e2e/scan-order.pw.ts`.
