# Membership with member prices (owner, 2026-12-30)

**Decision.** A store can offer its HayPay clients a membership: they pay for it from their coupon
balance and get a percent off the store's shelf prices for some days.

- Off by default. An admin turns it on in Handheld checkout → Setup, with a price (5,000 won unless
  changed), the days (30) and the percent (5).
- It is per store. The client sees the price, the days and "never renewed" before paying. It ends by
  itself; bought again while it runs, the next one starts when this one ends, up to a year ahead.
- A client who saw an older offer is not charged: the app shows the new one first.
- Offers never add up. The lowest of the shelf, sale, app and member price is the one paid.
- An order for pickup is saved at the member prices the client saw, and paid at them too. Ask the
  store answers a member with their price.
- The price, days and percent are kept on each membership. A later change, or turning it off, never
  touches one that was bought.
- The nudge to join shows only what this client would really have saved here in the last 30 days, and
  nothing when that is zero.
- Admins can give one free, or end one early. Ending gives the money for the unused days back to the
  coupon balance, rounded in the client's favour. Both need a reason, are audited, and the client is
  told. Managers and staff only see who is a member.
- One notice goes out 3 days before the end, between 10:00 and 20:00.
- The coupon money is taken as spent, so it needs no transfer to check.

**Why.** The roadmap: "Shoppers are the hardest to charge, so the client app earns through payments
and membership." The numbers are defaults chosen here for the owner to change. Free delivery, also
named there, waits until HayPay has delivery. Whether HayPay earns a part is open.

**Where.** `apps/api/src/checkout/membership.ts`, `membership.service.ts`, `core.ts`
(`clientPrices`), `apps/api/src/client/client.service.ts`, migration `20270225480000_memberships`,
`apps/client-web/src/components/membership.tsx`, `apps/market-web/src/components/membership.tsx`,
`apps/market-web/src/app/app/checkout/page.tsx`. Screens in `docs/membership/`.
