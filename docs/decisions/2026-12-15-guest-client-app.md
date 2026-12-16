# Client app opens without an account (owner, 2026-12-15)

**Decision.** Signed-out people can open every tab of the client app (`/app`). Account-only parts (coupons, purchases, chats, basket, a store's chat, Pay) are greyed out, and tapping one opens a "Sign in to use this" sheet instead of leaving the screen. The front door and a store's join link or QR poster send a guest to Scan for that store; a guest scan shows the price (sales and app-only prices included) and reports unknown barcodes through the public guest endpoints from G1. The Stores tab shows only the last opened store, because there is no public list of stores yet; with none, it shows a welcome screen with a QR scanner. A guest who came in by a store's link signs up or signs in through that link, so the new account joins the store with one tap; the saved link is cleared once joined.

**Why.** The owner's guest-mode plan (G2): value first, no sign-up wall on arrival, and the account is asked for only when the person tries to buy.

**Where.** `apps/client-web/src/lib/guest.ts`, `apps/client-web/src/components/guest.tsx`, `apps/client-web/src/app/app/layout.tsx`, `apps/client-web/src/app/app/{scan,stores,settings}/`, `apps/client-web/src/app/join/[storeId]/[token]/page.tsx`, `apps/client-web/e2e/flow.cjs`
