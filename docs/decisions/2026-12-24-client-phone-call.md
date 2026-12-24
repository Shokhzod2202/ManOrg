# Admins can call any client from Handheld checkout (owner, 2026-12-24)

**Decision.** Admins see a client's phone number with a tap-to-call link wherever they handle
that client:

- the client's page (a full-width **Call 010-…** button above Message);
- the transfers to check, both purchases and coupons;
- transfer history and coupon purchases;
- refund requests;
- an opened purchase;
- a message thread.

Staff see no numbers. The numbers come from `GET /checkout/clients`, which only admins may read
(`checkout.clients.read`, checked on the server). The store app loads it once per page, and only
for admins. The database already lets a store read its own clients' profiles
(`client_profile_read`), and every client signs up with a phone. No endpoint or migration changed.

**Why.** The owner asked that admins can see every client's number and call them when needed, for
example about a transfer that did not arrive.

**Where.** `apps/market-web/src/components/client-phone.tsx` (ClientPhonesProvider, CallClient,
phoneText), `app/app/checkout/page.tsx`, `components/coupon-purchases.tsx`; e2e
`client-phone.pw.ts`.
