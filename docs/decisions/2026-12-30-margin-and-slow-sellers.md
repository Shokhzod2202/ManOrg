# Margin per product and slow sellers (owner, 2026-12-30)

**Decision.** The next part of "Profit reports" from the roadmap, in Sales reports → By product.

- Each product shows its margin: the profit (VAT and what was paid to the supplier taken off) as a
  percent of its sales, the same way the profit line on Today counts it. A product sold below what it
  cost is red. Without a bought price it says so instead of showing a profit of 0.
- Products can be put in order: most sales, most profit, lowest margin. The app learns which one a
  person usually picks (`reports.order`).
- **Slow sellers** lists what is on the shelf and lasts longer than 90 days at the pace of the last 90
  days, or sold nothing, with the most money first. Items first stocked less than 30 days ago, and
  items the store stopped selling, are left out. Nothing changes from this list.
- It is money, so only people who may see sales see it. The owner's assistant has `slow_sellers`, and
  `sales_report` by product gives the margin.

**Why.** The roadmap: "owners don't know which products make money".

**Where.** `apps/api/src/market/sales.service.ts` (`marginOf`), `slow-sellers.service.ts`,
`GET /market/sales/slow`, `apps/market-web/src/app/app/reports/page.tsx`, screenshots in
`docs/margin/`.
