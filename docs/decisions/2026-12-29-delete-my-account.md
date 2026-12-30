# Delete my account (owner, 2026-12-29)

**Decision.** Everyone can delete their own account in Settings, in all three apps, with their password. The name, email, phone number, picture, sign-ins, phone notifications, Telegram links and AI connections are erased or ended at once, and it cannot be undone. An only owner hands the organization over or deletes it first. A payment, coupon order or refund that is not finished stops it, and coupons or points left at a store need a clear yes, so money is never lost without a word. Payment, purchase, order and shift records stay with the store or organization; for shift and pay records the organization keeps the name it knew. The phone number and email are free for a new account.

**Why.** The native apps plan the owner approved: "Apple requires it inside any app where people can sign up, and Google has a similar rule." and "An owner must hand over or close their organization first, and payment and invoice records are kept."

**Where.** `apps/api/src/me/account-deletion.service.ts`, `GET /me/deletion`, `POST /me/delete`, `components/delete-account.tsx` in `apps/client-web`, `apps/market-web` and `apps/web`.
