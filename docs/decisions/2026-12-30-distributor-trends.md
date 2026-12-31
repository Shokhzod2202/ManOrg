# What a distributor delivered, by store and product (owner, 2026-12-30)

**Decision.** The "per-store and per-product trends" of Sales analytics on the roadmap.

- A distributor's Sales reports open on **Delivered to stores**: the money of the last 7, 30 or 90 days
  against the same number of days before, with bars per day (per week over 90 days).
- Under it are the stores and the products, each with its change. **Most sold** or **Fell most** puts
  them in order; fell most goes by money, so a big store that slipped comes before a small one that
  halved. A store that bought before and not now stays in the list with ₩0 and its last day.
- Tapping a store shows only its products; tapping a product shows only its stores.
- Money is what was really delivered, at the price of that delivery (F-001), never what was ordered.
- What was sold on the spot (recorded with Sold) is one tap away, as it was.
- Only the distributor's admins see it. The app learns which dates and order a person picks. The
  owner's assistant has `delivery_trends`; a Producer's assistant can use it too.

**Why.** The report counted only what was recorded as Sold, so a distributor, who sells by delivery, saw
an empty page.

**Where.** `apps/api/src/market/delivery-trends.service.ts`, `GET /market/delivery-trends`,
`apps/market-web/src/components/delivery-trends.tsx`, screenshots in `docs/delivery-trends/`.
