# Clients and messages in the HAYDAR SYSTEMS phone app (owner, 2026-12-30)

**Decision.** The app draws Handheld checkout's Clients and Messages.

- A client opens on a page of their own (the website opens them inside the list). It has Call, Message, points, the bank names we know, coupons and purchases.
- Who sees what is as on the website: clients and phone numbers for admins and a store's Manager, changes to points and coupons for admins only, messages also for staff who check transfers.
- Changing a client's coupon money asks for the face or finger first, like approving a transfer. Points do not ask.
- Conversations are drawn by one shared part in both apps. The writing box sits just above the keyboard; in HayPay on iPhone it left a gap there.
- The scanner's Light button said "Светлая" (a light colour) in Russian. It now says "Подсветка", on the websites too.

**Why.** The owner approved the native app plan: checkout inside the app, and face or fingerprint before approving money.

**Where.** `apps/systems/src/pages/client.tsx`, `apps/systems/src/parts/checkout/clients.tsx` and `chats.tsx`, `packages/app-native/src/chat.tsx`; the list's rules shared with the website in `apps/market-web/src/lib/checkout-clients.ts`.
